import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * In development, Vite proxies /api/* and /:shortCode (redirect) requests
 * to the url-shortener backend running on port 4000.
 *
 * This means the frontend dev server and the backend can run side-by-side
 * without CORS issues, and you don't need VITE_API_URL set locally — just
 * make sure the backend is running on port 4000 (or update the target below).
 *
 * In production, set VITE_API_URL to your backend origin in .env and deploy
 * the built frontend to a static host. The proxy only runs in dev.
 */
export default defineConfig({
  plugins: [react()],
  base: "./",
  server: {
    proxy: {
      // All REST API calls: /api/urls, /api/users/:id/urls, /api/analytics/:code
      "/api": {
        target: "http://localhost:4000",
        changeOrigin: true,
        secure: false,
      },
      // GraphQL endpoint
      "/graphql": {
        target: "http://localhost:4000",
        changeOrigin: true,
        secure: false,
      },
      // Short-code redirects — any single path-segment request that isn't
      // a Vite asset goes to the backend to trigger the 302 redirect.
      // We match the same pattern the backend uses: /:shortCode
      // Only proxy if path looks like a short code (alphanumeric, 4–16 chars)
      "^/[A-Za-z0-9]{4,16}$": {
        target: "http://localhost:4000",
        changeOrigin: true,
        secure: false,
      },
    },
  },
});
