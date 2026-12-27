# Snip — URL shortener and click analytics

Create, share and manage short links from a browser workspace. Each link has an analytics view with hourly clicks and country, browser and device breakdowns. The React website and TypeScript API run on the same origin. PostgreSQL stores links and a Redis-backed worker records visits.

**Run locally** with `docker compose -f url-shortener/docker-compose.yml up --build`, then open http://localhost:4000.

Both a **REST API** and a **GraphQL API** are exposed side by side over the same service layer, so you can compare the two directly.

---

For a Vercel frontend and separately hosted API and worker, see the [Vercel deployment guide](snip-app/README.md#deploy-the-website-to-vercel).

## Follow a request

- [Creating a link](url-shortener/src/services/shortener.service.ts) accepts HTTP and HTTPS targets. A custom alias takes 4–16 letters or digits. Generated codes default to seven characters. The database enforces uniqueness. The service tries up to five generated candidates, while an occupied custom alias returns a conflict.
- [Redirects](url-shortener/src/rest/controllers/url.controller.ts) return a 302 for an active link. Expiring links skip cache writes. Deletion attempts to invalidate the cache. If invalidation fails, a cached destination can remain available until its TTL expires.
- [Click processing](url-shortener/README.md) runs asynchronously. Try visiting a link with the worker stopped, then restart the worker and watch for the update. Failed enqueues can leave gaps. New click events keep their capture timestamp when the worker catches up after a delay. Historical queued events without timestamps use PostgreSQL insertion time. Request metadata is bounded to the database schema, and aliases such as constructor and toString are counted correctly. Batch retries use the same durable receipt so committed events are not counted again.
- [Rate limiting](url-shortener/src/services/rateLimiter.service.ts) uses a token bucket on the request path. The alternative sliding window uses a Redis sorted set. Its Lua script removes expired entries, counts requests and reserves a slot in one operation.

## What to test

From `url-shortener/`, run `npm ci`, `npm run build` and `npm test`. See the [backend guide](url-shortener/README.md) for the optional Redis integration test.

| Question | Evidence |
| --- | --- |
| What if a code already exists? | [Collision and alias tests](url-shortener/tests/shortener.service.test.ts) |
| Can a retried batch count twice? | [Worker retry tests](url-shortener/tests/analyticsRetry.test.ts) and [real PostgreSQL/Redis tests](url-shortener/tests/analyticsStorage.integration.test.ts) |
| What happens to delayed clicks and oversized metadata? | [Metadata tests](url-shortener/tests/analyticsMetadata.test.ts) and [real worker tests](url-shortener/tests/analyticsStorage.integration.test.ts) |
| Can concurrent requests take the same last slot? | [Sliding window test](url-shortener/tests/slidingWindow.test.ts) |

## Limits

The browser remembers a workspace key locally. Clearing site data loses access to its library. There is no account recovery. The Compose configuration publishes a single API on port 4000. It does not establish a throughput or latency target.

## Getting started

### Option A — run the website

From the repository root:

```sh
docker compose -f url-shortener/docker-compose.yml up --build
```

Open **http://localhost:4000**. Compose starts the database and Redis, runs migrations, and starts the web server and analytics worker. Create a short link, open it, and select **Analytics** in the library to see the recorded visit. The browser remembers its workspace. To deploy on a public host, route HTTPS to the API and set `BASE_URL` to that public origin.

### Option B — Local Node.js (Postgres/Redis running separately)

From the repository root:

```bash
cd url-shortener
npm ci
cp .env.example .env   # point DATABASE_URL / REDIS_URL at your local instances

npm run migrate
npm run seed            # optional

npm run dev              # API server, with hot reload
npm run worker           # in a second terminal — the analytics worker
```

### Verify it's working

```bash
curl http://localhost:4000/health
# { "status": "ok", "database": "up", "redis": "up" }

curl -X POST http://localhost:4000/api/urls \
  -H "Content-Type: application/json" \
  -d '{"long_url": "https://example.org"}'
# { "short_code": "aZ3kP1x", "short_url": "http://localhost:4000/aZ3kP1x", ... }

curl -L http://localhost:4000/aZ3kP1x
# redirects to https://example.org
```

---

## API reference

### REST

| Method | Path                          | Description |
|--------|--------------------------------|--------------|
| `POST` | `/api/urls`                    | Create a short URL. Body: `{ long_url, user_id?, expires_at?, alias? }` |
| `GET`  | `/api/urls/:shortCode`         | Look up the long URL for a short code (JSON, no redirect) |
| `DELETE` | `/api/urls/:shortCode`       | Deactivate a short URL and invalidate its cache entry |
| `GET`  | `/api/users/:userId/urls`      | List a user's short URLs (paginated via `?limit=&offset=`) |
| `GET`  | `/api/analytics/:shortCode`    | Dashboard data: clicks by country/browser/device + over time. `?days=30` |
| `GET`  | `/:shortCode`                  | **The redirect itself.** 302 to the long URL, or 404 if not found/expired |
| `GET`  | `/health`                      | Liveness check — reports Postgres and Redis connectivity |

### GraphQL

Available at `POST /graphql`. Schema in [`src/graphql/schema.ts`](url-shortener/src/graphql/schema.ts).

```graphql
mutation {
  createUrl(longUrl: "https://example.org") {
    shortCode
    shortUrl
  }
}

query {
  analytics(shortCode: "aZ3kP1x", days: 7) {
    byCountry { value count }
    byBrowser { value count }
    overTime { bucket count }
  }
}
```

GraphQL lets the client select response fields. This alone does not establish how much work the database performs.

---

## Environment variables

See [`.env.example`](url-shortener/.env.example) for the full list with defaults. Key ones:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `REDIS_URL` | Redis connection string |
| `CACHE_TTL_SECONDS` | How long a redirect stays cached before falling back to the DB on next read |
| `RATE_LIMIT_CAPACITY` / `RATE_LIMIT_REFILL_PER_SEC` | Token bucket parameters |
| `SHORT_CODE_LENGTH` | Generated code length, 1–16 (default 7) |

---

## License

[MIT](LICENSE)
