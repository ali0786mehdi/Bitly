import * as codes from '../src/utils/base62';
import * as UrlModel from '../src/models/url.model';
import * as Cache from '../src/services/cache.service';

jest.mock('../src/config/redis', () => ({ redis: {} }));
jest.mock('../src/models/url.model');
jest.mock('../src/services/cache.service');

import { deleteShortUrl, createShortUrl, resolveShortCode, AliasTakenError, ShortCodeCollisionError, InvalidUrlError } from '../src/services/shortener.service';

const mockedUrlModel = UrlModel as jest.Mocked<typeof UrlModel>;
const mockedCache = Cache as jest.Mocked<typeof Cache>;

describe('shortener.service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('createShortUrl', () => {
    it('skips generated codes that would shadow an application route', async () => {
      const generate = jest.spyOn(codes, 'generateShortCode').mockReturnValue('GraphQL');
      try {
        await expect(createShortUrl('https://example.org')).rejects.toThrow(ShortCodeCollisionError);
        expect(generate).toHaveBeenCalledTimes(5);
        expect(mockedUrlModel.insertUrl).not.toHaveBeenCalled();
      } finally {
        generate.mockRestore();
      }
    });

    it('rejects a malformed long URL before touching the database', async () => {
      await expect(createShortUrl('not-a-url')).rejects.toThrow(InvalidUrlError);
      expect(mockedUrlModel.insertUrl).not.toHaveBeenCalled();
    });

    it('inserts the URL and writes through to cache on success', async () => {
      mockedUrlModel.insertUrl.mockResolvedValueOnce({
        short_code: 'abc1234',
        long_url: 'https://example.com',
        user_id: null,
        created_at: new Date(),
        expires_at: null,
        is_active: true,
        click_count: '0',
      });

      const record = await createShortUrl('https://example.com');

      expect(record.short_code).toBe('abc1234');
      expect(mockedCache.writeThrough).toHaveBeenCalledWith('abc1234', 'https://example.com');
    });

    it.each(['assets', 'HEALTH', 'too-long-for-this-alias', 'a-b!', 'ab'])(
      'rejects invalid or reserved aliases (%s)',
      async (alias) => {
        await expect(createShortUrl('https://example.com', null, null, alias)).rejects.toThrow(InvalidUrlError);
        expect(mockedUrlModel.insertUrl).not.toHaveBeenCalled();
      }
    );

    it('uses the requested alias and reports a conflict without generating a replacement', async () => {
      mockedUrlModel.insertUrl.mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: '23505' }));
      await expect(createShortUrl('https://example.com', null, null, 'Portfolio2026')).rejects.toThrow(AliasTakenError);
      expect(mockedUrlModel.insertUrl).toHaveBeenCalledTimes(1);
      expect(mockedUrlModel.insertUrl).toHaveBeenCalledWith('Portfolio2026', 'https://example.com', null, null);
    });

    it('stops after five collisions and never caches a failed insert', async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        mockedUrlModel.insertUrl.mockRejectedValueOnce({ code: '23505' });
      }
      await expect(createShortUrl('https://example.com')).rejects.toBeInstanceOf(ShortCodeCollisionError);
      expect(mockedUrlModel.insertUrl).toHaveBeenCalledTimes(5);
      expect(mockedCache.writeThrough).not.toHaveBeenCalled();
    });

    it('retries on a primary-key collision (Postgres error code 23505)', async () => {
      const collisionError = Object.assign(new Error('duplicate key'), { code: '23505' });
      mockedUrlModel.insertUrl
        .mockRejectedValueOnce(collisionError)
        .mockResolvedValueOnce({
          short_code: 'retry01',
          long_url: 'https://example.com',
          user_id: null,
          created_at: new Date(),
          expires_at: null,
          is_active: true,
          click_count: '0',
        });

      const record = await createShortUrl('https://example.com');

      expect(mockedUrlModel.insertUrl).toHaveBeenCalledTimes(2);
      expect(record.short_code).toBe('retry01');
    });
  });

  describe('resolveShortCode', () => {
    const link = {
      short_code: 'burst01', long_url: 'https://example.com', user_id: null,
      created_at: new Date(), expires_at: null, is_active: true, click_count: '0',
    };

    it('shares a cold lookup across 100 simultaneous requests and isolates other codes', async () => {
      mockedCache.get.mockResolvedValue(null);
      mockedUrlModel.findUrlByShortCode.mockResolvedValueOnce(link).mockResolvedValueOnce(null);
      const burst = Array.from({ length: 100 }, () => resolveShortCode(link.short_code));
      expect(await Promise.all([...burst, resolveShortCode('other01')]))
        .toEqual([...Array(100).fill(link.long_url), null]);
      expect(mockedUrlModel.findUrlByShortCode).toHaveBeenCalledTimes(2);
      expect(mockedCache.set).toHaveBeenCalledTimes(1);
    });

    it('retries after an error or miss and never caches expiring links', async () => {
      mockedCache.get.mockResolvedValue(null);
      mockedUrlModel.findUrlByShortCode.mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ ...link, expires_at: new Date(Date.now() + 60000) });
      await expect(resolveShortCode(link.short_code)).rejects.toThrow('offline');
      expect(await resolveShortCode(link.short_code)).toBeNull();
      expect(await resolveShortCode(link.short_code)).toBe(link.long_url);
      expect(mockedCache.set).not.toHaveBeenCalled();
    });

    it('does not refill Redis from a read overtaken by local deletion', async () => {
      mockedCache.get.mockResolvedValue(null);
      let finish!: (record: UrlModel.UrlRecord) => void;
      mockedUrlModel.findUrlByShortCode.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
      mockedUrlModel.deactivateUrl.mockResolvedValueOnce(true);
      const reading = resolveShortCode(link.short_code);
      await deleteShortUrl(link.short_code);
      finish(link);
      expect(await reading).toBeNull();
      expect(mockedCache.set).not.toHaveBeenCalled();
    });

    it('returns the cached value without hitting the database on a cache hit', async () => {
      mockedCache.get.mockResolvedValueOnce('https://cached-example.com');

      const result = await resolveShortCode('abc1234');

      expect(result).toBe('https://cached-example.com');
      expect(mockedUrlModel.findUrlByShortCode).not.toHaveBeenCalled();
    });

    it('falls through to the database on a cache miss and populates the cache', async () => {
      mockedCache.get.mockResolvedValueOnce(null);
      mockedUrlModel.findUrlByShortCode.mockResolvedValueOnce({
        short_code: 'abc1234',
        long_url: 'https://db-example.com',
        user_id: null,
        created_at: new Date(),
        expires_at: null,
        is_active: true,
        click_count: '0',
      });

      const result = await resolveShortCode('abc1234');

      expect(result).toBe('https://db-example.com');
      expect(mockedCache.set).toHaveBeenCalledWith('abc1234', 'https://db-example.com');
    });

    it('returns null for an invalid short code without querying anything', async () => {
      const result = await resolveShortCode('has spaces');
      expect(result).toBeNull();
      expect(mockedCache.get).not.toHaveBeenCalled();
    });

    it('returns null for an expired link even if cached elsewhere', async () => {
      mockedCache.get.mockResolvedValueOnce(null);
      mockedUrlModel.findUrlByShortCode.mockResolvedValueOnce({
        short_code: 'expired1',
        long_url: 'https://expired-example.com',
        user_id: null,
        created_at: new Date(),
        expires_at: new Date(Date.now() - 1000 * 60), // 1 minute ago
        is_active: true,
        click_count: '0',
      });

      const result = await resolveShortCode('expired1');
      expect(result).toBeNull();
    });
  });
});
