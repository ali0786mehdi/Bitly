import { UAParser } from 'ua-parser-js';
import crypto from 'crypto';
import { redis } from '../config/redis';
import * as ClickModel from '../models/click.model';
import { logger } from '../utils/logger';

const CLICK_QUEUE_KEY = 'analytics:click_queue';

export interface RawClickInput {
  shortCode: string;
  userAgent: string | undefined;
  ip: string | undefined;
  referrer: string | undefined;
  country: string | null; // resolved upstream (CDN geo header) or null
}

// Request metadata is not trusted. Bound fields to the existing SQL schema
// so one oversized header cannot block the entire durable retry queue.
function boundedText(value: unknown, max: number): string | null {
  return typeof value === 'string' ? Array.from(value.replace(/\0/g, '')).slice(0, max).join('') : null;
}

export function normalizeClickEvent(event: ClickModel.ClickEvent): ClickModel.ClickEvent {
  const country = typeof event.country === 'string' && /^[A-Za-z]{2}$/.test(event.country)
    ? event.country.toUpperCase() : null;
  const parsedTime = typeof event.clicked_at === 'string' ? Date.parse(event.clicked_at) : NaN;
  return {
    short_code: event.short_code,
    // Legacy queued events lack event time; retain the database's prior
    // processing-time fallback for those events, rather than inventing it.
    clicked_at: Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : undefined,
    country,
    city: boundedText(event.city, 128),
    browser: boundedText(event.browser, 64),
    device_type: boundedText(event.device_type, 32),
    os: boundedText(event.os, 64),
    referrer: boundedText(event.referrer, 2048),
    ip_hash: boundedText(event.ip_hash, 64),
  };
}

/**
 * Enqueues a click event and returns immediately. This is the key design
 * decision that keeps the redirect path fast: analytics logging never
 * blocks the 302 response. A background worker (analyticsAggregator.worker.ts)
 * drains this queue and writes to Postgres in batches.
 */
export async function recordClickAsync(input: RawClickInput): Promise<void> {
  const parser = new UAParser(input.userAgent ?? '');
  const uaResult = parser.getResult();

  const event = normalizeClickEvent({
    short_code: input.shortCode,
    clicked_at: new Date().toISOString(),
    country: input.country,
    city: null, // would come from a GeoIP DB (e.g. MaxMind) in production
    browser: uaResult.browser.name ?? 'Unknown',
    device_type: uaResult.device.type ?? 'desktop',
    os: uaResult.os.name ?? 'Unknown',
    referrer: input.referrer ?? null,
    // Hash the IP rather than storing it raw — enough for rough uniqueness
    // analysis without retaining PII long-term.
    ip_hash: input.ip ? crypto.createHash('sha256').update(input.ip).digest('hex').slice(0, 32) : null,
  });

  try {
    await redis.lpush(CLICK_QUEUE_KEY, JSON.stringify(event));
  } catch (err) {
    // If Redis itself is down, we lose this one click event rather than
    // blocking or failing the redirect. Acceptable trade-off for an
    // analytics-only write; never acceptable for the redirect itself.
    logger.error({ err }, 'Failed to enqueue click event');
  }
}

const BATCHES = 'analytics:pending_batches';
const LEASES = 'analytics:batch_leases';

// Reserve a fresh FIFO batch or reclaim one whose worker stopped responding.
// The payload and lease survive worker restarts in the same Redis as the queue.
const reserveScript = `
  local now = tonumber(redis.call('TIME')[1])
  local expired = redis.call('ZRANGEBYSCORE', KEYS[3], '-inf', now, 'LIMIT', 0, 1)
  local id = expired[1] or ARGV[1]
  local payload
  if expired[1] then
    payload = redis.call('HGET', KEYS[2], id)
  else
    local items = redis.call('LRANGE', KEYS[1], -tonumber(ARGV[2]), -1)
    if #items == 0 then return nil end
    payload = cjson.encode(items)
    redis.call('HSET', KEYS[2], id, payload)
    redis.call('LTRIM', KEYS[1], 0, -(#items + 1))
  end
  redis.call('ZADD', KEYS[3], now + 30, id)
  return {id, payload}
`;

export async function reserveClickBatch(batchSize: number) {
  const result = await redis.eval(reserveScript, 3, CLICK_QUEUE_KEY, BATCHES, LEASES,
    crypto.randomUUID(), batchSize) as [string, string] | null;
  if (!result) return null;
  const [id, payload] = result;
  const items: string[] = JSON.parse(payload);
  return { id, events: items.reverse().map(item => normalizeClickEvent(JSON.parse(item) as ClickModel.ClickEvent)) };
}

export async function acknowledgeClickBatch(id: string): Promise<void> {
  await redis.eval(`
    redis.call('HDEL', KEYS[1], ARGV[1])
    return redis.call('ZREM', KEYS[2], ARGV[1])
  `, 2, BATCHES, LEASES, id);
}

export async function getDashboardData(shortCode: string, days: number) {
  const [byCountry, byBrowser, byDevice, overTime] = await Promise.all([
    ClickModel.getClicksByCountry(shortCode, days),
    ClickModel.getClicksByBrowser(shortCode, days),
    ClickModel.getClicksByDevice(shortCode, days),
    ClickModel.getClicksOverTime(shortCode, days),
  ]);

  return { shortCode, days, byCountry, byBrowser, byDevice, overTime };
}
