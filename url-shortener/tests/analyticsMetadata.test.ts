import { normalizeClickEvent, recordClickAsync } from '../src/services/analytics.service';
import { redis } from '../src/config/redis';

jest.mock('../src/config/redis', () => ({ redis: { lpush: jest.fn() } }));
jest.mock('../src/models/click.model');

const event = { short_code: 'constructor', country: 'in', city: null,
  browser: null, device_type: null, os: null, referrer: null, ip_hash: null };

test('normalizes untrusted header metadata to database column bounds', () => {
  const result = normalizeClickEvent({ ...event, country: 'INVALID', browser: 'x'.repeat(200),
    os: 'y'.repeat(100), city: 'z'.repeat(200), device_type: 'd'.repeat(40),
    referrer: 'a\0' + 'b'.repeat(2500), ip_hash: 'i'.repeat(80) });
  expect(result).toMatchObject({
    country: null, browser: 'x'.repeat(64), os: 'y'.repeat(64), city: 'z'.repeat(128),
    device_type: 'd'.repeat(32), referrer: 'a' + 'b'.repeat(2047), ip_hash: 'i'.repeat(64),
  });
  expect(normalizeClickEvent(event).country).toBe('IN');
});

test('new redirects enqueue original click time and normalized country', async () => {
  const before = Date.now();
  await recordClickAsync({ shortCode: 'constructor', country: 'in', userAgent: undefined, ip: undefined, referrer: undefined });
  const payload = JSON.parse((redis.lpush as jest.Mock).mock.calls[0][1]);
  expect(payload.country).toBe('IN');
  expect(Date.parse(payload.clicked_at)).toBeGreaterThanOrEqual(before);
  expect(Date.parse(payload.clicked_at)).toBeLessThanOrEqual(Date.now());
});

test('legacy events and invalid timestamps keep the processing-time fallback', () => {
  expect(normalizeClickEvent(event).clicked_at).toBeUndefined();
  expect(normalizeClickEvent({ ...event, clicked_at: 'invalid' }).clicked_at).toBeUndefined();
  expect(normalizeClickEvent({ ...event, clicked_at: '2026-01-01T10:00:00Z' }).clicked_at)
    .toBe('2026-01-01T10:00:00.000Z');
});
