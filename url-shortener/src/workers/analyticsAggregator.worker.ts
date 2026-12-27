import type { PoolClient } from 'pg';
import type { ClickEvent } from '../models/click.model';
import { pool } from '../config/database';
import { reserveClickBatch, acknowledgeClickBatch } from '../services/analytics.service';
import * as UrlModel from '../models/url.model';
import { logger } from '../utils/logger';

const BATCH_SIZE = 500;
const POLL_INTERVAL_MS = 1000;

/**
 * Runs as a separate process from the API server (see docker-compose.yml,
 * service `worker`). This decoupling is the point: the redirect path only
 * ever does a Redis LPUSH (microseconds); all the relatively expensive
 * work — parsing user agents, writing to Postgres, updating counters —
 * happens here, off the request path, and can be scaled independently
 * (e.g. run 3 worker replicas if the queue backs up under load).
 */
async function processBatch(): Promise<number> {
  const batch = await reserveClickBatch(BATCH_SIZE);
  if (!batch) return 0;
  const { id, events } = batch;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const receipt = await client.query(
      'INSERT INTO analytics_batches (id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id',
      [id]
    );
    if (receipt.rowCount) {
      await writeEvents(client, events);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await acknowledgeClickBatch(id);
  return events.length;
}

async function writeEvents(client: PoolClient, events: ClickEvent[]) {
  for (const event of events) {
    await client.query(
      `INSERT INTO clicks (short_code, country, city, browser, device_type, os, referrer, ip_hash, clicked_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, now()))`,
      [
        event.short_code,
        event.country,
        event.city,
        event.browser,
        event.device_type,
        event.os,
        event.referrer,
        event.ip_hash,
        event.clicked_at ?? null,
      ]
    );
  }

  // Batch-increment click_count per short_code rather than one UPDATE
  // per event, so a burst of clicks on the same link doesn't serialize
  // on row locks.
  // Map has no inherited object properties (valid aliases include
  // constructor and toString). Sort only the unique codes so concurrent
  // workers acquire URL row locks in a consistent order.
  const counts = new Map<string, number>();
  for (const event of events) {
    counts.set(event.short_code, (counts.get(event.short_code) ?? 0) + 1);
  }
  for (const shortCode of [...counts.keys()].sort()) {
    const count = counts.get(shortCode)!;
    await client.query(
      `UPDATE urls SET click_count = click_count + $2 WHERE short_code = $1`,
      [shortCode, count]
    );
  }
}

async function run(): Promise<void> {
  logger.info('Analytics aggregator worker started');
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      const processed = await processBatch();
      if (processed > 0) {
        logger.info({ processed }, 'Flushed click events to Postgres');
      }
    } catch (err) {
      logger.error({ err }, 'Worker loop error');
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

if (require.main === module) {
  run();
}

export { processBatch, UrlModel };
