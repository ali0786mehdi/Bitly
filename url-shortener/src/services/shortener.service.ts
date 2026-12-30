import { createHash } from 'node:crypto';
import { env } from '../config/env';
import { generateShortCode, isValidShortCode } from '../utils/base62';
import * as UrlModel from '../models/url.model';
import * as Cache from './cache.service';
import { logger } from '../utils/logger';

export class InvalidUrlError extends Error {}
export class AliasTakenError extends Error {}

const reservedAliases = new Set(["api", "assets", "favicon", "graphql", "health", "robots"]);
export class ShortCodeCollisionError extends Error {}

export class MissingLinkError extends Error {}
export function workspaceId(key: string): string {
  if (!/^ws:[0-9a-f]{48}$/.test(key)) throw new InvalidUrlError('Invalid workspace key');
  return 'ws:' + createHash('sha256').update(key).digest('hex').slice(0, 48);
}

const MAX_GENERATION_ATTEMPTS = 5;

function assertValidLongUrl(longUrl: string): void {
  try {
    const target = new URL(longUrl);
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) throw new Error();
  } catch {
    throw new InvalidUrlError('long_url must be a valid http(s) URL');
  }
}

/**
 * The primary key decides uniqueness. Retry generated codes on a duplicate
 * insert, but report a conflict for an alias the user explicitly requested.
 */
export async function createShortUrl(
  longUrl: string,
  userId: string | null = null,
  expiresAt: Date | null = null,
  alias?: string
): Promise<UrlModel.UrlRecord> {
  assertValidLongUrl(longUrl);
  if (expiresAt && !(expiresAt.getTime() > Date.now())) throw new InvalidUrlError('Expiration must be in the future');

  if (alias !== undefined && (
    typeof alias !== 'string' || !/^[A-Za-z0-9]{4,16}$/.test(alias) || reservedAliases.has(alias.toLowerCase())
  )) throw new InvalidUrlError('Use 4–16 letters or numbers and avoid reserved names');

  for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt++) {
    const shortCode = alias ?? generateShortCode(env.shortCodeLength);
    if (reservedAliases.has(shortCode.toLowerCase())) continue;
    try {
      const record = await UrlModel.insertUrl(shortCode, longUrl, userId, expiresAt);
      pending.delete(record.short_code);
      // Write-through: populate the cache immediately so the first
      // redirect is a hit, not a guaranteed miss. Use record.short_code
      // (not the local `shortCode` var) so the cache key always matches
      // what was actually persisted, even if a DB trigger or default were
      // ever to change it.
      if (!record.expires_at) await Cache.writeThrough(record.short_code, record.long_url);
      return record;
    } catch (err: any) {
      if (err.code === '23505') {
        if (alias) throw new AliasTakenError('This alias is already taken. Choose another.');
        // Postgres unique_violation on the primary key — collision, retry.
        logger.warn({ shortCode }, 'Short code collision, regenerating');
        continue;
      }
      throw err;
    }
  }

  throw new ShortCodeCollisionError(
    `Failed to generate a unique short code after ${MAX_GENERATION_ATTEMPTS} attempts`
  );
}

// Only share pending work within this process. Never retain misses or errors.
const pending = new Map<string, Promise<string | null>>();

export async function resolveShortCode(shortCode: string): Promise<string | null> {
  if (!isValidShortCode(shortCode)) return null;

  const cached = await Cache.get(shortCode);
  if (cached !== null) return cached;

  const existing = pending.get(shortCode);
  if (existing) return existing;

  const lookup: Promise<string | null> = UrlModel.findUrlByShortCode(shortCode).then(async record => {
    // A local deletion may have invalidated this read while Postgres was busy.
    if (!record || pending.get(shortCode) !== lookup) return null;
    if (record.expires_at) return record.expires_at.getTime() > Date.now() ? record.long_url : null;

    await Cache.set(shortCode, record.long_url);
    return record.long_url;
  });
  pending.set(shortCode, lookup);
  try {
    return await lookup;
  } finally {
    if (pending.get(shortCode) === lookup) pending.delete(shortCode);
  }
}

export async function deleteShortUrl(shortCode: string, workspaceKey?: string): Promise<void> {
  if (!await UrlModel.deactivateUrl(shortCode, workspaceKey ? workspaceId(workspaceKey) : undefined)) throw new MissingLinkError('Link unavailable in this workspace');
  pending.delete(shortCode);
  await Cache.invalidate(shortCode);
}
