# Snip web client

From the repository root, run `docker compose -f url-shortener/docker-compose.yml up --build` and open http://localhost:4000. The API serves this website, the redirect handler and the analytics endpoints on the same origin.

For frontend development, keep the stack running and run `npm ci` and `npm run dev` in this directory. Vite proxies API requests and short links to port 4000.

The workspace identifier is saved in this browser's local storage. Clearing site data loses access to its library. Redirects continue working until they expire or are deactivated. Treat workspace identifiers as secrets. This app does not provide account recovery or shared accounts. Country data requires a trusted hosting proxy to supply geolocation headers.
