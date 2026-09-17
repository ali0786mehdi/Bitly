/**
 * api.js — all calls to the url-shortener backend REST API.
 *
 * REST surface used:
 *   POST   /api/urls                          — create a short URL
 *   GET    /api/users/:userId/urls            — list URLs for a user
 *   DELETE /api/urls/:shortCode               — soft-delete a URL
 *   GET    /api/analytics/:shortCode?days=30  — click analytics dashboard
 *
 * In dev, Vite proxies /api/* to http://localhost:4000 (see vite.config.js).
 * In production, set VITE_API_URL in your .env file.
 */

import { API_BASE } from "./config.js";

/**
 * Internal fetch wrapper. Throws a descriptive Error on non-2xx responses.
 * @param {string} path
 * @param {RequestInit} [options]
 * @returns {Promise<any>} parsed JSON (or null for 204 No Content)
 */
async function apiFetch(path, options = {}) {
  const url = `${API_BASE}${path}`;
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
    ...options,
  });

  if (res.status === 204) return null; // No Content (delete success)

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const msg =
      data?.message ?? data?.error ?? `HTTP ${res.status}: ${res.statusText}`;
    throw new Error(msg);
  }

  return data;
}

// ---------------------------------------------------------------------------
// URL operations
// ---------------------------------------------------------------------------

/**
 * Shorten a URL.
 * @param {string} longUrl
 * @param {string} userId
 * @param {string|null} [expiresAt] ISO-8601 string or null
 * @returns {Promise<{short_code: string, short_url: string, long_url: string, created_at: string, expires_at: string|null}>}
 */
export async function createUrl(longUrl, userId, expiresAt = null) {
  return apiFetch("/api/urls", {
    method: "POST",
    body: JSON.stringify({
      long_url: longUrl,
      user_id: userId,
      expires_at: expiresAt,
    }),
  });
}

/**
 * Fetch all URLs created by a user (newest first).
 * @param {string} userId
 * @param {number} [limit]
 * @param {number} [offset]
 * @returns {Promise<{urls: Array}>}
 */
export async function listUserUrls(userId, limit = 50, offset = 0) {
  return apiFetch(
    `/api/users/${encodeURIComponent(userId)}/urls?limit=${limit}&offset=${offset}`
  );
}

/**
 * Soft-delete a short URL.
 * @param {string} shortCode
 * @returns {Promise<null>}
 */
export async function deleteUrl(shortCode) {
  return apiFetch(`/api/urls/${encodeURIComponent(shortCode)}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

/**
 * Fetch the click analytics dashboard for a short code.
 * @param {string} shortCode
 * @param {number} [days] defaults to 30
 * @returns {Promise<{
 *   shortCode: string,
 *   days: number,
 *   byCountry: Array<{dimension_value: string, click_count: string}>,
 *   byBrowser: Array<{dimension_value: string, click_count: string}>,
 *   byDevice:  Array<{dimension_value: string, click_count: string}>,
 *   overTime:  Array<{bucket: string, click_count: string}>
 * }>}
 */
export async function getAnalytics(shortCode, days = 30) {
  return apiFetch(
    `/api/analytics/${encodeURIComponent(shortCode)}?days=${days}`
  );
}