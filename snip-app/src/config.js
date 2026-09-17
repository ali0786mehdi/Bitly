// API base URL — in dev, Vite proxies /api/* to the backend (see vite.config.js).
// In production, set VITE_API_URL to your deployed backend origin, e.g. https://api.yourdomain.com
export const API_BASE = import.meta.env.VITE_API_URL ?? "";

// Backend base URL for building full short links shown in the UI
export const SHORT_BASE = import.meta.env.VITE_SHORT_BASE ?? "http://localhost:4000";

// Default user ID — in a real app this would come from your auth system.
// Set this to any string; the backend stores it with each URL so you can
// list/manage your own links via GET /api/users/:userId/urls
export const DEFAULT_USER_ID = import.meta.env.VITE_USER_ID ?? "demo-user";