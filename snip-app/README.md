# Snip web client

From the repository root, run `docker compose -f url-shortener/docker-compose.yml up --build` and open http://localhost:4000. The API serves this website, the redirect handler and the analytics endpoints on the same origin.

For frontend development, keep the stack running and run `npm ci` and `npm run dev` in this directory. Vite proxies API requests and short links to port 4000.

The workspace identifier is saved in this browser's local storage. Clearing site data loses access to its library. Redirects continue working until they expire or are deactivated. Treat workspace identifiers as secrets. This app does not provide account recovery or shared accounts. Country data requires a trusted hosting proxy to supply geolocation headers.

## Deploy the website to Vercel

1. Deploy the Express API and analytics worker on a container host with
   PostgreSQL and Redis. The repository's [Compose stack](../url-shortener/docker-compose.yml)
   is one starting point. Give the API a public HTTPS URL, set its
   `BASE_URL` to that URL, and check that its `/health` endpoint reports
   both dependencies up. Keep the worker running to populate click analytics.
2. Import this GitHub repository into Vercel and set the **Root Directory**
   to `snip-app`. The included `vercel.json` sets the Vite build and output.
3. Set `VITE_API_URL` to the HTTPS API origin before the frontend build.
   Short links use that origin by default. Set `VITE_SHORT_BASE` only if
   you have another public origin that actually serves redirects.
4. After deploying, create a short link, scan or open it, and refresh its
   analytics. Short links should redirect on the backend host. The Vercel
   site is the interface and does not run the always-on worker.
