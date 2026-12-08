export const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
export const SHORT_BASE = (import.meta.env.VITE_SHORT_BASE || API_BASE || window.location.origin).replace(/\/$/, "");

function loadWorkspace() {
  const makeKey = () => "ws:" + Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, "0")).join("");
  try {
    const saved = localStorage.getItem("snip.workspace");
    if (/^ws:[a-f0-9]{48}$/.test(saved)) return saved;
    const key = makeKey();
    localStorage.setItem("snip.workspace", key);
    return key;
  } catch {
    return makeKey();
  }
}
export const workspace = loadWorkspace();
