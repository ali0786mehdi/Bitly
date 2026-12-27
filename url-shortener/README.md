# Snip API and analytics worker

See the [project guide](../README.md) for the complete stack. Run Docker Compose from the repository root so the build can include the [React client](../snip-app/README.md).

## Test without starting the full application

From this directory run `npm ci`, `npm run build` and `npm test`. The unit tests mock storage. To also check the sliding window against a dedicated local Redis instance, set `REDIS_URL` to its connection URL and run `npm test -- slidingWindow`.

## Follow a redirect

1. The [shortener](src/services/shortener.service.ts) checks the code, looks in Redis and queries PostgreSQL on a miss. Expiring links bypass cache writes.
2. The [controller](src/rest/controllers/url.controller.ts) returns a 302 and starts an asynchronous click enqueue.
3. The [analytics service](src/services/analytics.service.ts) leases a batch to the [worker](src/workers/analyticsAggregator.worker.ts). A database receipt prevents a committed batch being counted again on retry.

No throughput benchmark is published here. A redirect can succeed while an enqueue fails, so the analytics dashboard can undercount visits.


## Real analytics storage regression tests

GitHub Actions creates disposable PostgreSQL and Redis services and runs the existing migrations, then tests the actual worker, including expired-lease reclaim, repeated receipt processing, valid aliases that match JavaScript object properties, and delayed click timestamps.

For an isolated local test setup with PostgreSQL database `snip_analytics_test` and a disposable Redis instance using DB 15:

```sh
export NODE_ENV=test
export DATABASE_URL=postgres://test:test@127.0.0.1:5432/snip_analytics_test
export REDIS_URL=redis://127.0.0.1:6379/15
npm run migrate
RUN_ANALYTICS_INTEGRATION=1 npm test -- --runTestsByPath tests/analyticsStorage.integration.test.ts
```

Never run these tests against a shared queue. The suite rejects nonlocal endpoints and refuses an existing queue or pre-existing test aliases. No schema change is required for timestamp preservation.
