import React, { useEffect, useState } from "react";
import { ArrowDownRight, ArrowRight, BarChart2, Check, Copy, ExternalLink, Link2, Search, Trash2, QrCode, Download, RefreshCw } from "lucide-react";
import { createUrl, deleteUrl, listUserUrls } from "./api";
import { SHORT_BASE } from "./config";
import LinkQR from "./LinkQR";
import Analytics from "./Analytics";
import "./styles.css";

const short = code => SHORT_BASE + "/" + code;
const pageSize = 100;
export default function App() {
  const [links, setLinks] = useState([]);
  const [revision, reload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [url, setUrl] = useState("");
  const [alias, setAlias] = useState("");
  const [sort, setSort] = useState("new");
  const [filter, setFilter] = useState("all");
  const [qr, showQR] = useState("");
  const [expiry, setExpiry] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState("");
  const [copied, setCopied] = useState("");
  const [query, setQuery] = useState("");
  const [expanded, expand] = useState("");
  const [confirm, setConfirm] = useState("");
  const [actionError, setActionError] = useState("");
  const [removing, setRemoving] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setLoadError("");
      const rows = [];
      try {
        while (active) {
          const { urls } = await listUserUrls(pageSize, rows.length);
          rows.push(...urls);
          if (urls.length < pageSize) break;
        }
        if (active) setLinks(rows);
      } catch (err) { if (active) setLoadError(err.message); }
      finally { if (active) setLoading(false); }
    }
    load();
    return () => { active = false; };
  }, [revision]);
  async function submit(e) {
    e.preventDefault();
    setError(""); setBusy(true); setCreated("");
    try {
      const target = new URL(url.trim());
      if (!["https:", "http:"].includes(target.protocol) || target.username || target.password)
        throw new Error("Enter an http or https address without credentials.");
      const expiration = Number(expiry) ? new Date(Date.now() + Number(expiry)*86400000).toISOString() : null;
      const record = await createUrl(target.href, expiration, alias.trim() || undefined);
      setCreated(record.short_code); setUrl(""); setAlias(""); setQuery(""); setFilter("all"); reload(r => r + 1);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function copy(code) {
    try {
      await navigator.clipboard.writeText(short(code));
      setCopied(code); setActionError("");
    } catch { setActionError("Select the short link and copy its address using your browser."); }
  }
  async function remove(code) {
    setRemoving(true); setActionError("");
    try {
      await deleteUrl(code);
      setLinks(rows => rows.filter(row => row.short_code !== code));
      if (created === code) setCreated("");
      setConfirm(""); reload(r => r + 1);
    } catch (err) { setActionError(err.message); }
    finally { setRemoving(false); }
  }
  const expired = l => l.expires_at && Date.parse(l.expires_at) <= Date.now();
  const active = links.filter(l => !expired(l)).length;
  const clicks = links.reduce((total, l) => total + Number(l.click_count), 0);
  const results = links.filter(l =>
    (filter === "all" || (filter === "expired") === Boolean(expired(l))) &&
    (l.short_code + " " + l.long_url).toLowerCase().includes(query.trim().toLowerCase())
  );
  if (sort === "clicks") results.sort((a, b) => Number(b.click_count) - Number(a.click_count));

  function exportLinks() {
    const rows = [["Short link", "Destination", "Created", "Expires", "Clicks"], ...results.map(l =>
      [short(l.short_code), l.long_url, l.created_at, l.expires_at, l.click_count])];
    const csv = rows.map(row => row.map(value => '"' + String(value ?? "").replaceAll('"', '""') + '"').join(",")).join("\r\n");
    const objectUrl = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = "snip-links.csv";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
  return <><header><div className="shell mast"><a href="#" className="brand"><span><Link2/></span>snip<span className="brandDot">.</span></a>
    <nav aria-label="Workspace navigation"><a href="#create">Create</a><a href="#library">Link library</a></nav></div></header>
    <main className="shell"><section className="hero" id="create"><div className="intro"><h1>Short links.<br/><span>Clear insights.</span></h1>
      <p>Give long URLs a shorter address. Share by link or QR code and follow the clicks.</p></div>
      <form onSubmit={submit}><label htmlFor="url">Destination URL</label><input id="url" type="url" placeholder="https://example.com/your-long-link" required value={url} onChange={e => setUrl(e.target.value)}/>
        <div className="formOptions"><label htmlFor="alias">Custom alias <small>Optional</small><input id="alias" value={alias} onChange={e => setAlias(e.target.value)} maxLength={16} pattern="[A-Za-z0-9]{4,16}" title="4–16 letters or numbers" placeholder="e.g. portfolio" /></label>
        <label htmlFor="expiry">Expires after<select id="expiry" value={expiry} onChange={e => setExpiry(e.target.value)}>
          <option value="0">Never</option><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option></select></label></div>
        <button className="primary" disabled={busy}>{busy ? "Creating…" : "Create short link"} <ArrowRight size={18}/></button>
        {error && <p role="alert">{error}</p>}{created && <div className="success" role="status"><Check size={17}/> <a href={short(created)} target="_blank" rel="noreferrer">{short(created)}</a><button type="button" onClick={() => copy(created)}>{copied === created ? "Copied" : "Copy"}</button></div>}</form></section>
    {!loadError && <section className="metrics" aria-label="Workspace totals">
      {[["Saved links", links.length], ["Active links", active], ["Recorded clicks", clicks]].map(([label, value]) =>
        <div key={label}><span>{label}</span><strong>{loading ? "…" : value.toLocaleString()}</strong></div>)}
    </section>}
    <section id="library"><div className="libraryHead"><div><h2>Link library <ArrowDownRight/></h2><p>Links created in this browser workspace.</p></div>
      <button onClick={() => reload(r => r + 1)} disabled={loading} aria-label="Refresh link library"><RefreshCw size={16}/> Refresh</button></div>
      <div className="toolbar">
        <label className="search"><Search size={18}/><input aria-label="Search links" type="search" placeholder="Search links" value={query} onChange={e => setQuery(e.target.value)}/></label>
        <select aria-label="Link status" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">All links</option><option value="active">Active</option><option value="expired">Expired</option></select>
        <select aria-label="Sort links" value={sort} onChange={e => setSort(e.target.value)}><option value="new">Newest first</option><option value="clicks">Most clicks</option></select>
        <button disabled={loading || !results.length || Boolean(loadError)} onClick={exportLinks}><Download size={16}/> Export CSV</button>
      </div>
      {actionError && <p role="alert">{actionError}</p>}
      {loadError ? <p role="alert">{loadError} <button onClick={() => reload(r => r + 1)}>Retry</button></p> :
        loading ? <p role="status">Loading links…</p> : !results.length ? <div className="empty"><Link2/><h3>{query || filter !== "all" ? "No matching links" : "Your first link goes here"}</h3><p>{query || filter !== "all" ? "Try another search or status filter." : "Paste a destination above to get started."}</p></div> :
        results.map(l => { const code = l.short_code; return <article key={code}><div className="row"><div className="destination">
          <a className="short" href={short(code)} target="_blank" rel="noreferrer">/{code} <ExternalLink size={14}/></a><p title={l.long_url}>{l.long_url}</p>
          <small>{l.expires_at ? (new Date(l.expires_at) <= new Date() ? "Expired " : "Expires ") + new Date(l.expires_at).toLocaleDateString() : "No expiry"} · {Number(l.click_count).toLocaleString()} clicks</small></div>
          <div className="actions"><button aria-label={'Copy ' + code} onClick={() => copy(code)}>{copied === code ? <Check/> : <Copy/>}</button>
          <button aria-label={`QR code for ${code}`} aria-expanded={qr === code} onClick={() => showQR(qr === code ? "" : code)}><QrCode/> QR</button>
          <button aria-expanded={expanded === code} onClick={() => expand(expanded === code ? "" : code)}><BarChart2/> Analytics</button>
          <button aria-label={'Deactivate ' + code} onClick={() => setConfirm(code)}><Trash2/></button></div></div>
          {confirm === code && <div className="confirm">Deactivate this redirect? <button disabled={removing} onClick={() => remove(code)}>Deactivate</button><button disabled={removing} onClick={() => setConfirm("")}>Cancel</button></div>}
          {qr === code && <LinkQR key={code} url={short(code)} code={code}/>}
          {expanded === code && <Analytics code={code}/>}</article>; })}
    </section></main><footer className="shell">Snip / Link workspace</footer></>;
}
