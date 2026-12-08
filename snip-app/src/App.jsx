import React, { useEffect, useState } from "react";
import { ArrowDownRight, ArrowRight, BarChart2, Check, Copy, ExternalLink, Link2, Search, Trash2 } from "lucide-react";
import { createUrl, deleteUrl, listUserUrls } from "./api";
import { SHORT_BASE } from "./config";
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
      const record = await createUrl(target.href, expiration);
      setCreated(record.short_code); setUrl(""); setQuery(""); reload(r => r + 1);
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
  const results = links.filter(l => (l.short_code + " " + l.long_url).toLowerCase().includes(query.toLowerCase()));
  return <><header><div className="shell mast"><a href="#" className="brand"><span><Link2/></span>snip<span className="brandDot">.</span></a>
    <nav aria-label="Workspace navigation"><a href="#create">Create</a><a href="#library">Link library</a></nav></div></header>
    <main className="shell"><section className="hero" id="create"><div className="intro"><h1>Shorten<br/>a link<span>.</span></h1>
      <p>Create a shareable URL and see where its clicks come from.</p></div>
      <form onSubmit={submit}><label htmlFor="url">Destination URL</label><input id="url" type="url" placeholder="https://example.com/your-long-link" required value={url} onChange={e => setUrl(e.target.value)}/>
        <label htmlFor="expiry">Expires after</label><select id="expiry" value={expiry} onChange={e => setExpiry(e.target.value)}>
          <option value="0">Never</option><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option></select>
        <button className="primary" disabled={busy}>{busy ? "Creating…" : "Create short link"} <ArrowRight size={18}/></button>
        {error && <p role="alert">{error}</p>}{created && <div className="success" role="status"><Check size={17}/> <a href={short(created)} target="_blank" rel="noreferrer">{short(created)}</a><button type="button" onClick={() => copy(created)}>{copied === created ? "Copied" : "Copy"}</button></div>}</form></section>
    <section id="library"><div className="libraryHead"><div><h2>Link library <ArrowDownRight/></h2><p>Links created in this browser workspace.</p></div>
      <label className="search"><Search size={18}/><input aria-label="Search links" type="search" placeholder="Search links" value={query} onChange={e => setQuery(e.target.value)}/></label></div>
      {actionError && <p role="alert">{actionError}</p>}
      {loadError ? <p role="alert">{loadError} <button onClick={() => reload(r => r + 1)}>Retry</button></p> :
        loading ? <p role="status">Loading links…</p> : !results.length ? <div className="empty"><Link2/><h3>{query ? "No matching links" : "Your first link goes here"}</h3><p>{query ? "Try a destination or short code." : "Paste a destination above to get started."}</p></div> :
        results.map(l => { const code = l.short_code; return <article key={code}><div className="row"><div className="destination">
          <a className="short" href={short(code)} target="_blank" rel="noreferrer">/{code} <ExternalLink size={14}/></a><p title={l.long_url}>{l.long_url}</p>
          <small>{l.expires_at ? (new Date(l.expires_at) <= new Date() ? "Expired " : "Expires ") + new Date(l.expires_at).toLocaleDateString() : "No expiry"} · {Number(l.click_count).toLocaleString()} clicks</small></div>
          <div className="actions"><button aria-label={'Copy ' + code} onClick={() => copy(code)}>{copied === code ? <Check/> : <Copy/>}</button>
          <button aria-expanded={expanded === code} onClick={() => expand(expanded === code ? "" : code)}><BarChart2/> Analytics</button>
          <button aria-label={'Deactivate ' + code} onClick={() => setConfirm(code)}><Trash2/></button></div></div>
          {confirm === code && <div className="confirm">Deactivate this redirect? <button disabled={removing} onClick={() => remove(code)}>Deactivate</button><button disabled={removing} onClick={() => setConfirm("")}>Cancel</button></div>}
          {expanded === code && <Analytics code={code}/>}</article>; })}
    </section></main><footer className="shell">Snip / Link workspace</footer></>;
}
