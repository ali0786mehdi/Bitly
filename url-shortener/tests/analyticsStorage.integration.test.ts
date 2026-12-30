import { randomUUID } from 'node:crypto';

// Dedicated CI services only. The worker's Redis queue uses fixed keys, so
// never run this suite on a shared or production queue.
const suite = process.env.RUN_ANALYTICS_INTEGRATION === '1' ? describe : describe.skip;

suite('analytics worker against PostgreSQL and Redis', () => {
  jest.setTimeout(15000);
  let pool: typeof import('../src/config/database').pool;
  let redis: typeof import('../src/config/redis').redis;
  let service: typeof import('../src/services/analytics.service');
  let processBatch: typeof import('../src/workers/analyticsAggregator.worker').processBatch;
  const queue = 'analytics:click_queue';
  const batches = 'analytics:pending_batches';
  const leases = 'analytics:batch_leases';
  const aliases = ['constructor', 'toString', 'batch' + randomUUID().slice(0, 8)];
  const receiptIds: string[] = [];
  let safe = false;

  beforeAll(async () => {
    const db = new URL(process.env.DATABASE_URL || 'postgres://invalid/invalid');
    const cache = new URL(process.env.REDIS_URL || 'redis://invalid/0');
    if (db.pathname !== '/snip_analytics_test' || cache.pathname !== '/15' ||
        !['127.0.0.1', 'localhost'].includes(db.hostname) ||
        !['127.0.0.1', 'localhost'].includes(cache.hostname) ||
        process.env.NODE_ENV !== 'test') {
      throw new Error('Requires disposable local snip_analytics_test PostgreSQL and dedicated Redis DB 15');
    }
    ({ pool } = await import('../src/config/database'));
    ({ redis } = await import('../src/config/redis'));
    service = await import('../src/services/analytics.service');
    ({ processBatch } = await import('../src/workers/analyticsAggregator.worker'));
    // Refuse a nonempty worker queue; don't delete existing work.
    expect(await redis.exists(queue, batches, leases)).toBe(0);
    const existing = await pool.query('SELECT short_code FROM urls WHERE short_code = ANY($1)', [aliases]);
    expect(existing.rowCount).toBe(0);
    safe = true;
    for (const alias of aliases) await pool.query('INSERT INTO urls (short_code, long_url) VALUES ($1, $2)', [alias, 'https://example.test']);
  });

  afterAll(async () => {
    try {
      if (safe) {
        await pool.query('DELETE FROM clicks WHERE short_code = ANY($1)', [aliases]);
        await pool.query('DELETE FROM urls WHERE short_code = ANY($1)', [aliases]);
        if (receiptIds.length) await pool.query('DELETE FROM analytics_batches WHERE id = ANY($1::uuid[])', [receiptIds]);
        await redis.del(queue, batches, leases);
      }
    } finally {
      if (pool) await pool.end();
      if (redis) redis.disconnect();
    }
  });

  test('real counter updates accept prototype-named aliases and bounded legacy metadata', async () => {
    const stamp = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const base = { country: 'TOO-LONG', city: 'x'.repeat(150), browser: 'b'.repeat(80),
      device_type: 'desktop', os: 'o'.repeat(80), referrer: 'r'.repeat(2500), ip_hash: 'x'.repeat(80),
      clicked_at: stamp };
    // Simulate queued events created while the worker was offline.
    for (const short_code of ['constructor', 'toString', 'constructor']) {
      await redis.lpush(queue, JSON.stringify({ ...base, short_code }));
    }
    const reservation = await service.reserveClickBatch(500);
    expect(reservation).not.toBeNull();
    receiptIds.push(reservation!.id);
    // Simulate worker crash before processing: allow the reserved batch to be reclaimed.
    await redis.zadd(leases, 0, reservation!.id);
    expect(await processBatch()).toBe(3);
    const counts = await pool.query('SELECT short_code, click_count FROM urls WHERE short_code = ANY($1) ORDER BY short_code', [aliases.slice(0, 2)]);
    expect(Object.fromEntries(counts.rows.map(row => [row.short_code, Number(row.click_count)])))
      .toEqual({ constructor: 2, toString: 1 });
    const rows = await pool.query('SELECT * FROM clicks WHERE short_code = ANY($1)', [aliases.slice(0, 2)]);
    expect(rows.rowCount).toBe(3);
    for (const row of rows.rows) {
      expect(row.clicked_at.toISOString()).toBe(stamp);
      expect(row.country).toBeNull();
      expect(row.city).toHaveLength(128);
      expect(row.browser).toHaveLength(64);
      expect(row.os).toHaveLength(64);
      expect(row.referrer).toHaveLength(2048);
      expect(row.ip_hash).toHaveLength(64);
    }
    expect(await redis.exists(queue, batches, leases)).toBe(0);

    // Simulate commit succeeded but Redis acknowledgement was lost.
    // Recreate the same durable reservation and verify its receipt suppresses duplicate writes.
    await redis.hset(batches, reservation!.id, JSON.stringify(reservation!.events.map(e => JSON.stringify(e))));
    await redis.zadd(leases, 0, reservation!.id);
    expect(await processBatch()).toBe(3);
    const repeated = await pool.query('SELECT COUNT(*)::int AS n FROM clicks WHERE short_code = ANY($1)', [aliases.slice(0, 2)]);
    expect(repeated.rows[0].n).toBe(3);
    const after = await pool.query('SELECT SUM(click_count)::int AS n FROM urls WHERE short_code = ANY($1)', [aliases.slice(0, 2)]);
    expect(after.rows[0].n).toBe(3);
    expect(await redis.exists(queue, batches, leases)).toBe(0);
  });

  test('legacy rows without click time use database time; new rows retain capture time', async () => {
    const code = aliases[2];
    const before = Date.now();
    await service.recordClickAsync({ shortCode: code, country: 'in', userAgent: undefined, ip: undefined, referrer: undefined });
    const raw = JSON.parse((await redis.lindex(queue, 0))!);
    expect(Date.parse(raw.clicked_at)).toBeGreaterThanOrEqual(before);
    await redis.lpush(queue, JSON.stringify({ short_code: code, country: 'US' }));
    const reservation = await service.reserveClickBatch(500);
    expect(reservation).not.toBeNull();
    receiptIds.push(reservation!.id);
    await redis.zadd(leases, 0, reservation!.id);
    expect(await processBatch()).toBe(2);
    const result = await pool.query('SELECT country, clicked_at FROM clicks WHERE short_code = $1', [code]);
    const byCountry = Object.fromEntries(result.rows.map(row => [row.country, row.clicked_at.toISOString()]));
    expect(byCountry.IN).toBe(raw.clicked_at);
    expect(Date.parse(byCountry.US)).toBeGreaterThanOrEqual(before - 1000);
  });

  test('dashboard ranks counts numerically and includes anonymous clicks in hourly totals', async () => {
    const code = 'stats' + randomUUID().slice(0, 8);
    aliases.push(code);
    await pool.query(
      `INSERT INTO clicks (short_code, country, browser, device_type, clicked_at)
       SELECT $1, CASE WHEN i <= 10 THEN 'IN' WHEN i <= 19 THEN 'US' END,
              'Firefox', 'mobile', now() - CASE WHEN i <= 10 THEN interval '3 hours' ELSE interval '1 hour' END
       FROM generate_series(1, 20) AS i`, [code]);
    const data = await service.getDashboardData(code, 1);
    expect(data.byCountry).toEqual([
      { dimension_value: 'IN', click_count: '10' },
      { dimension_value: 'US', click_count: '9' },
    ]);
    expect(data.byBrowser).toEqual([{ dimension_value: 'Firefox', click_count: '20' }]);
    expect(data.byDevice).toEqual([{ dimension_value: 'mobile', click_count: '20' }]);
    expect(data.overTime.map(row => row.click_count)).toEqual(['10', '10']);
    expect(data.overTime[0].bucket.getTime()).toBeLessThan(data.overTime[1].bucket.getTime());
  });
});
