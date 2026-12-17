import { randomUUID } from 'node:crypto';

// Use a unique key and the window's own expiry. Never clear the database.
const integration = process.env.REDIS_URL ? it : it.skip;

integration('allows only five concurrent requests in a sliding window', async () => {
  const { checkSlidingWindowLog } = await import('../src/services/rateLimiter.service');
  const { redis } = await import('../src/config/redis');
  const id = randomUUID();
  try {
    const results = await Promise.all(
      Array.from({ length: 20 }, () => checkSlidingWindowLog(id, 5, 60))
    );
    const accepted = results.filter(result => result.allowed);
    expect(accepted.map(result => result.remainingTokens).sort()).toEqual([0, 1, 2, 3, 4]);
  } finally {
    redis.disconnect();
  }
}, 10000);
