/**
 * App.jsx — snip frontend
 *
 * Connects to the real url-shortener backend.
 * All data comes from the REST API (api.js). Nothing is stored in localStorage.
 *
 * API surface used:
 *   POST   /api/urls                       — create a short URL
 *   GET    /api/users/:userId/urls         — list the user's URLs
 *   DELETE /api/urls/:shortCode            — delete a URL
 *   GET    /api/analytics/:shortCode       — click analytics
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
} from "recharts";
import {
  Link2,
  Plus,
  ExternalLink,
  Trash2,
  RotateCcw,
  MousePointerClick,
  Clock,
  X,
  RefreshCw,
  AlertCircle,
  Loader2,
} from "lucide-react";

import * as api from "./api.js";
import { DEFAULT_USER_ID, SHORT_BASE } from "./config.js";

// ---------------------------------------------------------------------------
// Design tokens
// ---------------------------------------------------------------------------
const COLORS = {
  bg: "#0E1015",
  panel: "#161920",
  panelAlt: "#1C2029",
  border: "#2A2F3A",
  borderStrong: "#3A4150",
  text: "#E7E9ED",
  textDim: "#9AA3B2",
  textFaint: "#5C6473",
  accent: "#E3A23C",
  accentDim: "#7A5A26",
  accentText: "#F4C878",
  danger: "#D9695F",
  ok: "#4FB587",
};

const mono = "'IBM Plex Mono', monospace";
const sans = "'IBM Plex Sans', sans-serif";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function normalizeUrl(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Enter a URL to shorten." };
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) candidate = "https://" + candidate;
  try {
    const u = new URL(candidate);
    if (!u.hostname.includes("."))
      return { ok: false, error: "That doesn't look like a valid URL." };
    return { ok: true, value: candidate };
  } catch {
    return { ok: false, error: "That doesn't look like a valid URL." };
  }
}

function formatTime(iso) {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function timeAgo(iso) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

/** Map backend analytics shape to chart-ready arrays */
function adaptAnalytics(data) {
  if (!data) return null;

  const overTime = (data.overTime ?? []).map((r) => ({
    label: new Date(r.bucket).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    }),
    clicks: parseInt(r.click_count, 10) || 0,
  }));

  const byBrowser = (data.byBrowser ?? []).map((r) => ({
    name: r.dimension_value,
    count: parseInt(r.click_count, 10) || 0,
  }));

  const byDevice = (data.byDevice ?? []).map((r) => ({
    name: r.dimension_value,
    count: parseInt(r.click_count, 10) || 0,
  }));

  const byCountry = (data.byCountry ?? [])
    .map((r) => ({
      name: r.dimension_value,
      count: parseInt(r.click_count, 10) || 0,
    }))
    .slice(0, 6);

  return { overTime, byBrowser, byDevice, byCountry };
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function Spinner({ size = 14 }) {
  return (
    <Loader2
      size={size}
      color={COLORS.accentText}
      style={{ animation: "spin 1s linear infinite" }}
    />
  );
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div
      style={{
        background: COLORS.panelAlt,
        border: `1px solid ${COLORS.border}`,
        borderRadius: 4,
        padding: "6px 10px",
        fontFamily: mono,
        fontSize: 12,
        color: COLORS.text,
      }}
    >
      <div style={{ color: COLORS.textDim, marginBottom: 2 }}>{label}</div>
      <div>{payload[0].value} clicks</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main App
// ---------------------------------------------------------------------------

export default function App() {
  const [links, setLinks] = useState([]);
  const [loadingLinks, setLoadingLinks] = useState(true);
  const [linksError, setLinksError] = useState("");

  const [urlInput, setUrlInput] = useState("");
  const [formError, setFormError] = useState("");
  const [creating, setCreating] = useState(false);

  const [selected, setSelected] = useState(null);

  const [analytics, setAnalytics] = useState(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [analyticsError, setAnalyticsError] = useState("");

  const [copiedCode, setCopiedCode] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [isNarrow, setIsNarrow] = useState(
    typeof window !== "undefined" ? window.innerWidth < 760 : false
  );

  const userId = DEFAULT_USER_ID;
  const analyticsAbortRef = useRef(null);

  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth < 760);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const fetchLinks = useCallback(async () => {
    setLoadingLinks(true);
    setLinksError("");
    try {
      const data = await api.listUserUrls(userId);
      const sorted = (data.urls ?? []).sort(
        (a, b) => new Date(b.created_at) - new Date(a.created_at)
      );
      setLinks(sorted);
      if (sorted.length > 0) {
        setSelected((prev) => prev ?? sorted[0].short_code);
      }
    } catch (err) {
      setLinksError(err.message);
    } finally {
      setLoadingLinks(false);
    }
  }, [userId]);

  useEffect(() => {
    fetchLinks();
  }, [fetchLinks]);

  useEffect(() => {
    if (!selected) {
      setAnalytics(null);
      return;
    }

    const token = {};
    analyticsAbortRef.current = token;

    setLoadingAnalytics(true);
    setAnalyticsError("");

    api
      .getAnalytics(selected, 30)
      .then((data) => {
        if (analyticsAbortRef.current !== token) return;
        setAnalytics(adaptAnalytics(data));
      })
      .catch((err) => {
        if (analyticsAbortRef.current !== token) return;
        setAnalyticsError(err.message);
        setAnalytics(null);
      })
      .finally(() => {
        if (analyticsAbortRef.current === token) setLoadingAnalytics(false);
      });
  }, [selected]);

  const handleCreate = async (e) => {
    e.preventDefault();
    const result = normalizeUrl(urlInput);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    setCreating(true);
    setFormError("");
    try {
      const record = await api.createUrl(result.value, userId);
      setLinks((prev) => [record, ...prev]);
      setSelected(record.short_code);
      setUrlInput("");
    } catch (err) {
      setFormError(err.message);
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (shortCode) => {
    setDeleting(true);
    try {
      await api.deleteUrl(shortCode);
      setLinks((prev) => prev.filter((l) => l.short_code !== shortCode));
      if (selected === shortCode) {
        const remaining = links.filter((l) => l.short_code !== shortCode);
        setSelected(remaining.length ? remaining[0].short_code : null);
      }
    } catch (err) {
      setLinksError(err.message);
    } finally {
      setDeleting(false);
      setConfirmingDelete(null);
    }
  };

  const copyUrl = (shortCode) => {
    const url = `${SHORT_BASE}/${shortCode}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    setCopiedCode(shortCode);
    setTimeout(() => setCopiedCode(""), 1400);
  };

  const activeLink = useMemo(
    () => links.find((l) => l.short_code === selected) ?? null,
    [links, selected]
  );

  const totalClicks = activeLink
    ? parseInt(activeLink.click_count ?? "0", 10)
    : 0;
  const last30Clicks = analytics
    ? analytics.overTime.reduce((s, d) => s + d.clicks, 0)
    : 0;

  return (
    <div style={styles.page}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap');
        * { box-sizing: border-box; }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .snip-scroll::-webkit-scrollbar { width: 8px; height: 8px; }
        .snip-scroll::-webkit-scrollbar-thumb { background: ${COLORS.border}; border-radius: 4px; }
        .snip-row:hover { background: ${COLORS.panelAlt}; }
        .snip-btn { cursor: pointer; }
        .snip-btn:active { transform: scale(0.98); }
        input:focus, textarea:focus { outline: none; }
      `}</style>

      <header style={styles.header}>
        <div style={styles.headerInner}>
          <div style={styles.logoRow}>
            <div style={styles.logoMark}>
              <Link2 size={16} color={COLORS.bg} strokeWidth={2.5} />
            </div>
            <div>
              <div style={styles.wordmark}>snip</div>
              <div style={styles.tagline}>shorten links, watch every click</div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 11, color: COLORS.textFaint, fontFamily: mono }}>
              user: {userId}
            </span>
            <button
              className="snip-btn"
              onClick={fetchLinks}
              style={styles.ghostSmallBtn}
              disabled={loadingLinks}
              title="Refresh links"
            >
              <RefreshCw
                size={13}
                style={loadingLinks ? { animation: "spin 1s linear infinite" } : {}}
              />
              refresh
            </button>
          </div>
        </div>
      </header>

      {linksError && (
        <div style={styles.errorBar}>
          <AlertCircle size={13} style={{ flexShrink: 0 }} />
          {linksError}
          <button
            className="snip-btn"
            onClick={() => setLinksError("")}
            style={{ ...styles.iconBtn, marginLeft: "auto" }}
          >
            <X size={13} />
          </button>
        </div>
      )}

      <main
        style={{
          ...styles.main,
          gridTemplateColumns: isNarrow ? "1fr" : "minmax(0, 360px) minmax(0, 1fr)",
        }}
      >
        <section style={styles.leftCol}>
          <form onSubmit={handleCreate} style={styles.form}>
            <label style={styles.label}>Paste a long URL</label>
            <div style={styles.inputRow}>
              <input
                type="text"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (formError) setFormError("");
                }}
                placeholder="example.com/a/very/long/path"
                style={styles.input}
                disabled={creating}
              />
              <button
                type="submit"
                style={{ ...styles.primaryBtn, opacity: creating ? 0.7 : 1 }}
                className="snip-btn"
                disabled={creating}
              >
                {creating ? <Spinner size={14} /> : <Plus size={15} />}
                shorten
              </button>
            </div>
            {formError && <div style={styles.fieldError}>{formError}</div>}
          </form>

          <div style={styles.listHeader}>
            <span>your links</span>
            <span style={styles.dimText}>{links.length}</span>
          </div>

          {loadingLinks ? (
            <div style={styles.emptyState}>
              <Spinner size={20} />
              <div style={{ marginTop: 10, color: COLORS.textFaint, fontSize: 13 }}>
                Loading links...
              </div>
            </div>
          ) : links.length === 0 ? (
            <div style={styles.emptyState}>
              <Link2 size={22} color={COLORS.textFaint} />
              <div style={{ marginTop: 10, fontWeight: 500 }}>No links yet</div>
              <div style={styles.dimText}>
                Paste a URL above to create your first short link.
              </div>
            </div>
          ) : (
            <div className="snip-scroll" style={styles.list}>
              {links.map((link) => {
                const isSelected = selected === link.short_code;
                const clicks = parseInt(link.click_count ?? "0", 10);
                return (
                  <div
                    key={link.short_code}
                    className="snip-row"
                    onClick={() => setSelected(link.short_code)}
                    style={{
                      ...styles.listRow,
                      background: isSelected ? COLORS.panelAlt : "transparent",
                      borderLeft: isSelected
                        ? `2px solid ${COLORS.accent}`
                        : "2px solid transparent",
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={styles.codeRow}>
                        <span style={styles.codeChip}>/{link.short_code}</span>
                        {clicks > 0 && (
                          <span style={styles.clickBadge}>
                            <MousePointerClick size={11} />
                            {clicks}
                          </span>
                        )}
                      </div>
                      <div style={styles.longUrlText}>{link.long_url}</div>
                    </div>
                    <div style={styles.rowActions}>
                      <button
                        className="snip-btn"
                        title="Open short link"
                        onClick={(e) => {
                          e.stopPropagation();
                          window.open(
                            `${SHORT_BASE}/${link.short_code}`,
                            "_blank",
                            "noopener,noreferrer"
                          );
                        }}
                        style={styles.iconBtn}
                      >
                        <ExternalLink size={14} />
                      </button>
                      <button
                        className="snip-btn"
                        title="Delete link"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmingDelete(link.short_code);
                        }}
                        style={styles.iconBtn}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section style={styles.rightCol}>
          {!activeLink ? (
            <div style={{ ...styles.emptyState, marginTop: 60 }}>
              <div style={styles.dimText}>
                {loadingLinks ? "Loading..." : "Select a link to see its analytics."}
              </div>
            </div>
          ) : (
            <>
              <div style={styles.detailHeader}>
                <div style={{ minWidth: 0 }}>
                  <div style={styles.codeRow}>
                    <span style={{ ...styles.codeChip, fontSize: 15 }}>
                      /{activeLink.short_code}
                    </span>
                    <button
                      className="snip-btn"
                      onClick={() => copyUrl(activeLink.short_code)}
                      style={styles.copyBtn}
                    >
                      {copiedCode === activeLink.short_code ? "copied!" : "copy link"}
                    </button>
                  </div>
                  <div style={styles.longUrlTextFull}>{activeLink.long_url}</div>
                  <div style={styles.metaRow}>
                    <Clock size={12} />
                    created {formatTime(activeLink.created_at)}
                  </div>
                  <div style={{ ...styles.metaRow, marginTop: 3 }}>
                    <span style={{ fontFamily: mono, fontSize: 11, color: COLORS.textFaint }}>
                      {SHORT_BASE}/{activeLink.short_code}
                    </span>
                  </div>
                </div>
                <div style={styles.detailActions}>
                  <button
                    className="snip-btn"
                    onClick={() =>
                      window.open(
                        `${SHORT_BASE}/${activeLink.short_code}`,
                        "_blank",
                        "noopener,noreferrer"
                      )
                    }
                    style={styles.primaryBtnSmall}
                  >
                    <ExternalLink size={13} />
                    open
                  </button>
                  <button
                    className="snip-btn"
                    onClick={() => {
                      setAnalytics(null);
                      setSelected(null);
                      setTimeout(() => setSelected(activeLink.short_code), 0);
                    }}
                    style={styles.ghostSmallBtn}
                    disabled={loadingAnalytics}
                  >
                    <RotateCcw size={13} />
                    refresh stats
                  </button>
                </div>
              </div>

              {loadingAnalytics && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16, color: COLORS.textFaint, fontSize: 12 }}>
                  <Spinner size={13} /> Loading analytics...
                </div>
              )}
              {analyticsError && (
                <div style={{ ...styles.errorBar, margin: "0 0 16px" }}>
                  <AlertCircle size={13} />
                  {analyticsError}
                </div>
              )}

              <div
                style={{
                  ...styles.statRow,
                  gridTemplateColumns: isNarrow
                    ? "repeat(2, minmax(0, 1fr))"
                    : "repeat(4, minmax(0, 1fr))",
                }}
              >
                <div style={styles.statCard}>
                  <div style={styles.statLabel}>total clicks</div>
                  <div style={styles.statValue}>{totalClicks}</div>
                </div>
                <div style={styles.statCard}>
                  <div style={styles.statLabel}>last 30 days</div>
                  <div style={styles.statValue}>{last30Clicks}</div>
                </div>
                <div style={styles.statCard}>
                  <div style={styles.statLabel}>top browser</div>
                  <div style={styles.statValue}>
                    {analytics?.byBrowser?.[0]?.name ?? "-"}
                  </div>
                </div>
                <div style={styles.statCard}>
                  <div style={styles.statLabel}>top device</div>
                  <div style={styles.statValue}>
                    {analytics?.byDevice?.[0]?.name ?? "-"}
                  </div>
                </div>
              </div>

              {analytics && analytics.overTime.length > 0 && (
                <div style={styles.panelBlock}>
                  <div style={styles.panelTitle}>clicks over time (last 30 days)</div>
                  <div style={{ height: 160 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={analytics.overTime}
                        margin={{ top: 6, right: 6, left: -20, bottom: 0 }}
                      >
                        <CartesianGrid stroke={COLORS.border} vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: COLORS.textFaint, fontSize: 10, fontFamily: mono }}
                          axisLine={{ stroke: COLORS.border }}
                          tickLine={false}
                          interval="preserveStartEnd"
                        />
                        <YAxis
                          allowDecimals={false}
                          tick={{ fill: COLORS.textFaint, fontSize: 10, fontFamily: mono }}
                          axisLine={false}
                          tickLine={false}
                          width={28}
                        />
                        <Tooltip content={<ChartTooltip />} />
                        <Area
                          type="monotone"
                          dataKey="clicks"
                          stroke={COLORS.accent}
                          fill={COLORS.accentDim}
                          strokeWidth={1.5}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {analytics && (
                <div
                  style={{
                    ...styles.twoCol,
                    gridTemplateColumns: isNarrow ? "1fr" : "1fr 1fr",
                  }}
                >
                  <div style={styles.panelBlock}>
                    <div style={styles.panelTitle}>by browser</div>
                    {analytics.byBrowser.length === 0 ? (
                      <div style={styles.dimTextSmall}>No data yet.</div>
                    ) : (
                      <div style={{ height: 130 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={analytics.byBrowser}
                            layout="vertical"
                            margin={{ top: 0, right: 12, left: 0, bottom: 0 }}
                          >
                            <XAxis type="number" hide allowDecimals={false} />
                            <YAxis
                              type="category"
                              dataKey="name"
                              tick={{ fill: COLORS.textDim, fontSize: 11, fontFamily: mono }}
                              axisLine={false}
                              tickLine={false}
                              width={56}
                            />
                            <Tooltip content={<ChartTooltip />} cursor={false} />
                            <Bar dataKey="count" fill={COLORS.accent} radius={[0, 2, 2, 0]} barSize={12} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>

                  <div style={styles.panelBlock}>
                    <div style={styles.panelTitle}>by device</div>
                    {analytics.byDevice.length === 0 ? (
                      <div style={styles.dimTextSmall}>No data yet.</div>
                    ) : (
                      <div style={{ height: 130 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={analytics.byDevice}
                            layout="vertical"
                            margin={{ top: 0, right: 12, left: 0, bottom: 0 }}
                          >
                            <XAxis type="number" hide allowDecimals={false} />
                            <YAxis
                              type="category"
                              dataKey="name"
                              tick={{ fill: COLORS.textDim, fontSize: 11, fontFamily: mono }}
                              axisLine={false}
                              tickLine={false}
                              width={56}
                            />
                            <Tooltip content={<ChartTooltip />} cursor={false} />
                            <Bar dataKey="count" fill={COLORS.ok} radius={[0, 2, 2, 0]} barSize={12} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {analytics && analytics.byCountry.length > 0 && (
                <div style={styles.panelBlock}>
                  <div style={styles.panelTitle}>top countries</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                    {analytics.byCountry.map((c) => (
                      <div
                        key={c.name}
                        style={{
                          background: COLORS.panelAlt,
                          borderRadius: 6,
                          padding: "8px 10px",
                          fontFamily: mono,
                        }}
                      >
                        <div style={{ fontSize: 11, color: COLORS.textFaint }}>{c.name}</div>
                        <div style={{ fontSize: 16, fontWeight: 500 }}>{c.count}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {!loadingAnalytics && !analyticsError && analytics &&
                analytics.overTime.length === 0 &&
                analytics.byBrowser.length === 0 && (
                  <div style={{ ...styles.emptyState, marginTop: 20 }}>
                    <MousePointerClick size={22} color={COLORS.textFaint} />
                    <div style={{ marginTop: 10, fontWeight: 500 }}>No clicks recorded yet</div>
                    <div style={styles.dimText}>
                      Open the short link to register your first click. Analytics
                      are processed by a background worker and may take a few seconds.
                    </div>
                  </div>
                )}
            </>
          )}
        </section>
      </main>

      {confirmingDelete && (
        <div style={styles.modalOverlay}>
          <div style={styles.modal}>
            <div style={styles.modalHeaderRow}>
              <div style={styles.modalTitle}>Delete link</div>
              <button
                className="snip-btn"
                onClick={() => setConfirmingDelete(null)}
                style={styles.iconBtn}
              >
                <X size={14} />
              </button>
            </div>
            <div style={styles.modalBody}>
              This deactivates{" "}
              <span style={{ fontFamily: mono, color: COLORS.accentText }}>
                /{confirmingDelete}
              </span>
              . Anyone visiting that short link will get a 404. This cannot be undone.
            </div>
            <div style={styles.modalActions}>
              <button
                className="snip-btn"
                onClick={() => setConfirmingDelete(null)}
                style={styles.ghostSmallBtn}
                disabled={deleting}
              >
                cancel
              </button>
              <button
                className="snip-btn"
                onClick={() => handleDelete(confirmingDelete)}
                style={styles.dangerBtn}
                disabled={deleting}
              >
                {deleting ? <Spinner size={13} /> : null}
                delete link
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
const styles = {
  page: {
    fontFamily: sans,
    background: COLORS.bg,
    color: COLORS.text,
    minHeight: "100vh",
    width: "100%",
  },
  header: {
    borderBottom: `1px solid ${COLORS.border}`,
    padding: "16px 20px",
  },
  headerInner: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    maxWidth: 1040,
    margin: "0 auto",
  },
  logoRow: { display: "flex", alignItems: "center", gap: 10 },
  logoMark: {
    width: 26,
    height: 26,
    borderRadius: 6,
    background: COLORS.accent,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  wordmark: {
    fontFamily: mono,
    fontWeight: 500,
    fontSize: 16,
    letterSpacing: "-0.02em",
    lineHeight: 1.1,
  },
  tagline: { fontSize: 11, color: COLORS.textFaint, marginTop: 1 },
  errorBar: {
    maxWidth: 1040,
    margin: "10px auto 0",
    padding: "8px 14px",
    background: "#2A1917",
    border: `1px solid ${COLORS.danger}`,
    borderRadius: 6,
    fontSize: 12.5,
    color: "#F0A79E",
    display: "flex",
    alignItems: "center",
    gap: 8,
  },
  main: {
    maxWidth: 1040,
    margin: "0 auto",
    padding: "20px",
    display: "grid",
    gap: 20,
  },
  leftCol: { display: "flex", flexDirection: "column", minWidth: 0 },
  rightCol: {
    minWidth: 0,
    background: COLORS.panel,
    border: `1px solid ${COLORS.border}`,
    borderRadius: 8,
    padding: 18,
  },
  form: {
    background: COLORS.panel,
    border: `1px solid ${COLORS.border}`,
    borderRadius: 8,
    padding: 14,
    marginBottom: 16,
  },
  label: {
    fontSize: 11,
    color: COLORS.textFaint,
    display: "block",
    marginBottom: 6,
  },
  inputRow: { display: "flex", gap: 8 },
  input: {
    flex: 1,
    minWidth: 0,
    background: COLORS.panelAlt,
    border: `1px solid ${COLORS.border}`,
    borderRadius: 6,
    padding: "9px 10px",
    color: COLORS.text,
    fontSize: 13,
    fontFamily: mono,
  },
  fieldError: { fontSize: 12, color: COLORS.danger, marginTop: 8 },
  primaryBtn: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    background: COLORS.accent,
    color: "#241a08",
    border: "none",
    borderRadius: 6,
    padding: "0 14px",
    fontSize: 13,
    fontWeight: 500,
    fontFamily: sans,
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  primaryBtnSmall: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    background: COLORS.accent,
    color: "#241a08",
    border: "none",
    borderRadius: 6,
    padding: "6px 12px",
    fontSize: 12,
    fontWeight: 500,
    fontFamily: sans,
    whiteSpace: "nowrap",
    cursor: "pointer",
  },
  ghostSmallBtn: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    background: "transparent",
    color: COLORS.textDim,
    border: `1px solid ${COLORS.border}`,
    borderRadius: 6,
    padding: "6px 12px",
    fontSize: 12,
    fontFamily: sans,
    whiteSpace: "nowrap",
    cursor: "pointer",
  },
  dangerBtn: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    background: COLORS.danger,
    color: "#2A0F0C",
    border: "none",
    borderRadius: 6,
    padding: "7px 14px",
    fontSize: 12.5,
    fontWeight: 500,
    fontFamily: sans,
    cursor: "pointer",
  },
  listHeader: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: 11,
    color: COLORS.textFaint,
    padding: "0 2px 8px",
    letterSpacing: "0.02em",
  },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    maxHeight: 560,
    overflowY: "auto",
  },
  listRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "10px 10px",
    borderRadius: 4,
    cursor: "pointer",
  },
  codeRow: { display: "flex", alignItems: "center", gap: 8 },
  codeChip: {
    fontFamily: mono,
    fontSize: 13,
    color: COLORS.accentText,
    fontWeight: 500,
  },
  clickBadge: {
    display: "flex",
    alignItems: "center",
    gap: 3,
    fontSize: 10.5,
    color: COLORS.textFaint,
    fontFamily: mono,
  },
  longUrlText: {
    fontSize: 12,
    color: COLORS.textDim,
    marginTop: 3,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  longUrlTextFull: {
    fontSize: 12.5,
    color: COLORS.textDim,
    marginTop: 4,
    wordBreak: "break-all",
  },
  rowActions: { display: "flex", gap: 2, flexShrink: 0 },
  iconBtn: {
    background: "transparent",
    border: "none",
    color: COLORS.textFaint,
    padding: 5,
    borderRadius: 4,
    display: "flex",
    cursor: "pointer",
  },
  copyBtn: {
    background: "transparent",
    border: `1px solid ${COLORS.border}`,
    color: COLORS.textDim,
    fontSize: 10.5,
    fontFamily: mono,
    padding: "3px 8px",
    borderRadius: 4,
    cursor: "pointer",
  },
  emptyState: {
    border: `1px dashed ${COLORS.border}`,
    borderRadius: 8,
    padding: "28px 16px",
    textAlign: "center",
    color: COLORS.textDim,
    fontSize: 13,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 4,
  },
  dimText: { color: COLORS.textFaint, fontSize: 12 },
  dimTextSmall: { color: COLORS.textFaint, fontSize: 12, padding: "8px 0" },
  detailHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
    paddingBottom: 16,
    borderBottom: `1px solid ${COLORS.border}`,
    marginBottom: 16,
    flexWrap: "wrap",
  },
  metaRow: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    fontSize: 11,
    color: COLORS.textFaint,
    marginTop: 6,
  },
  detailActions: { display: "flex", gap: 8, flexShrink: 0 },
  statRow: {
    display: "grid",
    gap: 10,
    marginBottom: 18,
  },
  statCard: {
    background: COLORS.panelAlt,
    borderRadius: 6,
    padding: "10px 12px",
  },
  statLabel: { fontSize: 10.5, color: COLORS.textFaint, marginBottom: 4 },
  statValue: {
    fontSize: 18,
    fontFamily: mono,
    fontWeight: 500,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  panelBlock: { marginBottom: 18 },
  panelTitle: {
    fontSize: 11,
    color: COLORS.textFaint,
    marginBottom: 10,
    letterSpacing: "0.02em",
  },
  twoCol: {
    display: "grid",
    gap: 16,
    marginBottom: 18,
  },
  modalOverlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.55)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 50,
  },
  modal: {
    background: COLORS.panel,
    border: `1px solid ${COLORS.border}`,
    borderRadius: 8,
    padding: 18,
    width: 360,
    maxWidth: "90vw",
  },
  modalHeaderRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  modalTitle: { fontSize: 14, fontWeight: 500 },
  modalBody: {
    fontSize: 13,
    color: COLORS.textDim,
    lineHeight: 1.6,
    marginBottom: 16,
  },
  modalActions: { display: "flex", justifyContent: "flex-end", gap: 8 },
};
