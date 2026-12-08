import React, { useEffect, useState } from "react";
import { getAnalytics } from "./api";

export default function Analytics({ code }) {
  const [days, period] = useState(7);
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState({});
  useEffect(() => {
    let active = true;
    setResult({});
    getAnalytics(code, days).then(data => active && setResult({ data }))
      .catch(err => active && setResult({ error: err.message }));
    return () => { active = false; };
  }, [code, days, revision]);
  const data = result.data;
  const points = data?.overTime || [];
  const max = Math.max(1, ...points.map(p => Number(p.click_count)));
  return <section className="details" aria-label={'Analytics for ' + code}>
    <div className="detailHead"><h3>Traffic for /{code}</h3>
      <select aria-label="Analytics period" value={days} onChange={e => period(+e.target.value)}>
        {[7,30,90].map(d => <option key={d} value={d}>Last {d} days</option>)}
      </select><button onClick={() => refresh(r => r + 1)}>Refresh</button></div>
    {result.error ? <p role="alert">{result.error}</p> : !data ? <p role="status">Loading analytics…</p> : !points.length ? <p>No clicks recorded in this period. Traffic appears after the analytics worker processes a visit.</p> :
      <><h4>Hourly clicks</h4><div className="series">{points.map(p => <div className="barRow" key={p.bucket}>
        <span>{new Date(p.bucket).toLocaleString(undefined, {month:"short", day:"numeric", hour:"numeric"})}</span><meter value={Number(p.click_count)} min={0} max={max}/><strong>{p.click_count}</strong></div>)}</div>
      <div className="breakdown">{[["Countries",data.byCountry],["Browsers",data.byBrowser],["Devices",data.byDevice]].map(([title,rows]) =>
        <div key={title}><h4>{title}</h4>{!rows.length && <p>No data</p>}{rows.map(r => <p key={r.dimension_value}><span>{r.dimension_value || "Unknown"}</span><b>{r.click_count}</b></p>)}</div>)}</div></>}
  </section>;
}
