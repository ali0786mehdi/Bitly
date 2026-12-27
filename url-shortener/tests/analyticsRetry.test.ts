import { processBatch } from '../src/workers/analyticsAggregator.worker';
import { pool } from '../src/config/database';
import { acknowledgeClickBatch, reserveClickBatch } from '../src/services/analytics.service';

jest.mock('../src/config/database', () => ({ pool: { connect: jest.fn() } }));
jest.mock('../src/services/analytics.service', () => ({
  reserveClickBatch: jest.fn(), acknowledgeClickBatch: jest.fn(),
}));

const query = jest.fn();
const release = jest.fn();

beforeEach(() => {
  jest.resetAllMocks();
  (pool.connect as jest.Mock).mockResolvedValue({ query, release });
  (reserveClickBatch as jest.Mock).mockResolvedValue({ id: 'batch', events: [{ short_code: 'abc' }] });
});

test('failed database writes leave the reservation available for retry', async () => {
  query.mockResolvedValueOnce({}).mockResolvedValueOnce({ rowCount: 1 })
    .mockRejectedValueOnce(new Error('write failed')).mockResolvedValueOnce({});
  await expect(processBatch()).rejects.toThrow('write failed');
  expect(query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(acknowledgeClickBatch).not.toHaveBeenCalled();
  expect(release).toHaveBeenCalled();
});

test('a previously committed batch is acknowledged without repeating its writes', async () => {
  query.mockResolvedValueOnce({}).mockResolvedValueOnce({ rowCount: 0 }).mockResolvedValueOnce({});
  await processBatch();
  expect(query).toHaveBeenCalledTimes(3);
  expect(query).toHaveBeenLastCalledWith('COMMIT');
  expect(acknowledgeClickBatch).toHaveBeenCalledWith('batch');
});

test('valid prototype-named aliases aggregate numerically and lock in sorted order', async () => {
  (reserveClickBatch as jest.Mock).mockResolvedValue({ id: 'batch', events: [
    { short_code: 'toString' }, { short_code: 'constructor' }, { short_code: 'constructor' },
  ] });
  query.mockResolvedValue({ rowCount: 1 });
  await processBatch();
  const updates = query.mock.calls.filter(([sql]) => sql.includes('UPDATE urls'));
  expect(updates.map(([, params]) => params)).toEqual([['constructor', 2], ['toString', 1]]);
});

test('worker preserves queued event time in the SQL insert', async () => {
  const clicked_at = '2026-01-01T10:00:00.000Z';
  (reserveClickBatch as jest.Mock).mockResolvedValue({ id: 'batch', events: [{ short_code: 'abc', clicked_at }] });
  query.mockResolvedValue({ rowCount: 1 });
  await processBatch();
  const insert = query.mock.calls.find(([sql]) => sql.includes('INSERT INTO clicks'));
  expect(insert[1][8]).toBe(clicked_at);
});
