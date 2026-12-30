import { pool } from '../config/database';

export interface ClickEvent {
  short_code: string;
  /** ISO event time; optional for legacy queued events. */
  clicked_at?: string;
  country: string | null;
  city: string | null;
  browser: string | null;
  device_type: string | null;
  os: string | null;
  referrer: string | null;
  ip_hash: string | null;
}

export async function insertClick(event: ClickEvent): Promise<void> {
  await pool.query(
    `INSERT INTO clicks (short_code, country, city, browser, device_type, os, referrer, ip_hash, clicked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, now()))`,
    [
      event.short_code,
      event.country,
      event.city,
      event.browser,
      event.device_type,
      event.os,
      event.referrer,
      event.ip_hash,
      event.clicked_at ?? null,
    ]
  );
}

export interface ClicksByDimensionRow {
  dimension_value: string;
  click_count: string;
}

export interface ClicksOverTimeRow {
  bucket: Date;
  click_count: string;
}

interface AggregateRow {
  country: string | null;
  browser: string | null;
  device_type: string | null;
  bucket: Date | null;
  click_count: string;
}

export async function getClickStats(shortCode: string, days: number) {
  // One snapshot and one pool client for all four breakdowns. Each grouping
  // set supplies one column. Null metadata still contributes to hourly totals.
  const { rows } = await pool.query<AggregateRow>(
    `SELECT country, browser, device_type, date_trunc('hour', clicked_at) AS bucket,
            count(*)::text AS click_count
     FROM clicks
     WHERE short_code = $1 AND clicked_at >= now() - ($2 || ' days')::interval
     GROUP BY GROUPING SETS ((country), (browser), (device_type), (date_trunc('hour', clicked_at)))
     ORDER BY bucket ASC, count(*) DESC, country, browser, device_type`,
    [shortCode, days]
  );

  const byCountry: ClicksByDimensionRow[] = [];
  const byBrowser: ClicksByDimensionRow[] = [];
  const byDevice: ClicksByDimensionRow[] = [];
  const overTime: ClicksOverTimeRow[] = [];
  for (const { country, browser, device_type, bucket, click_count } of rows) {
    if (bucket !== null) overTime.push({ bucket, click_count });
    else if (country !== null) byCountry.push({ dimension_value: country, click_count });
    else if (browser !== null) byBrowser.push({ dimension_value: browser, click_count });
    else if (device_type !== null) byDevice.push({ dimension_value: device_type, click_count });
  }
  return { byCountry, byBrowser, byDevice, overTime };
}
