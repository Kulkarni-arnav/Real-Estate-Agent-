/* ---------------------------------------------------------------------------
   util.js — dom helpers, formatters, the string→number parsers the charts need,
   inline icon set, toasts and theme handling. Loaded by both pages.
--------------------------------------------------------------------------- */

const $ = (selector, root = document) => root.querySelector(selector)
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue
    if (key === "class") node.className = value
    else if (key === "html") node.innerHTML = value
    else if (key === "text") node.textContent = value
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value)
    else node.setAttribute(key, value)
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false) continue
    node.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
  return node
}

const escapeHtml = text => String(text ?? "").replace(/[&<>"']/g, c => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
))

/* ---------- icons (24x24 stroke, currentColor) ---------- */

const ICON_PATHS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  pin: '<path d="M12 21s-7-5.5-7-11a7 7 0 1114 0c0 5.5-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  crosshair: '<circle cx="12" cy="12" r="8"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  building: '<path d="M4 21V6a1 1 0 011-1h7a1 1 0 011 1v15"/><path d="M13 10h6a1 1 0 011 1v10"/><path d="M7 9h3M7 13h3M7 17h3M16 14h1M16 18h1"/><path d="M2 21h20"/>',
  up: '<path d="M12 19V5"/><path d="M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14"/><path d="M6 13l6 6 6-6"/>',
  flat: '<path d="M5 12h14"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  download: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1"/>',
  printer: '<path d="M6 9V3h12v6"/><rect x="6" y="14" width="12" height="7"/><path d="M6 18H4a2 2 0 01-2-2v-3a2 2 0 012-2h16a2 2 0 012 2v3a2 2 0 01-2 2h-2"/>',
  refresh: '<path d="M21 12a9 9 0 11-3-6.7"/><path d="M21 3v6h-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  history: '<path d="M3 12a9 9 0 109-9 9 9 0 00-7.6 4.2"/><path d="M3 4v4h4"/><path d="M12 8v4l3 2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A8.5 8.5 0 1111.2 3a6.5 6.5 0 009.8 9.8z"/>',
  gauge: '<path d="M12 14l4-4"/><path d="M3.5 18a9 9 0 1117 0"/>',
  trend: '<path d="M22 7l-8.5 8.5-4-4L2 19"/><path d="M16 7h6v6"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  layers: '<path d="M12 2l9 5-9 5-9-5 9-5z"/><path d="M3 12l9 5 9-5"/><path d="M3 17l9 5 9-5"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  sliders: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="7" cy="18" r="2"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M5 6l1 14a2 2 0 002 2h8a2 2 0 002-2l1-14"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  activity: '<path d="M22 12h-4l-3 8-4-16-3 8H2"/>',
  zap: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
  scale: '<path d="M12 3v18"/><path d="M5 7h14"/><path d="M5 7l-3 7h6L5 7z"/><path d="M19 7l-3 7h6l-3-7z"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
  logout: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
  flame: '<path d="M12 22c4 0 6-2.7 6-6 0-4.5-4-6-4-10 0 0-4 1.5-4 6 0 1.5-1 2-1.5 2.5C7 15.5 6 16.5 6 16c0 3.3 2 6 6 6z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>'
}

function icon(name, size) {
  const paths = ICON_PATHS[name] || ICON_PATHS.info
  const dims = size ? ` width="${size}" height="${size}"` : ""
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"${dims} aria-hidden="true">${paths}</svg>`
}

/* ---------- formatters ---------- */

const nf = new Intl.NumberFormat("en-IN")

const fmtInt = value => nf.format(Math.round(value || 0))

function fmtPct(fraction, digits = 1) {
  if (!Number.isFinite(fraction)) return "—"
  return `${(fraction * 100).toFixed(digits)}%`
}

function fmtBytes(bytes) {
  if (!bytes) return "0 B"
  const units = ["B", "KB", "MB", "GB"]
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`
}

function fmtDuration(ms) {
  if (!Number.isFinite(ms)) return "—"
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`
  const mins = Math.floor(ms / 60000)
  if (mins < 60) return `${mins}m ${Math.round((ms % 60000) / 1000)}s`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ${mins % 60}m`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

function timeAgo(timestamp) {
  const diff = Date.now() - timestamp
  if (diff < 45000) return "just now"
  if (diff < 3600000) return `${Math.round(diff / 60000)}m ago`
  if (diff < 86400000) return `${Math.round(diff / 3600000)}h ago`
  return `${Math.round(diff / 86400000)}d ago`
}

const fmtTime = timestamp => new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
const fmtDateTime = timestamp => new Date(timestamp).toLocaleString([], {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"
})

/* ---------- parsers ----------
   the model returns human strings like "₹18,500", "8–12%", "12.5% YoY".
   these pull numbers back out so the values can be charted, and they return
   null when there is nothing usable — the caller then falls back to text.
*/

function parseFirstNumber(text) {
  if (typeof text === "number") return Number.isFinite(text) ? text : null
  if (typeof text !== "string") return null

  // strip thousands separators, keep decimal points
  const cleaned = text.replace(/(\d),(?=\d{2,3}\b)/g, "$1")
  const match = cleaned.match(/-?\d+(?:\.\d+)?/)
  if (!match) return null

  let value = parseFloat(match[0])
  if (!Number.isFinite(value)) return null

  // expand shorthand magnitudes so "1.2 Cr" and "85 lakh" stay comparable
  const tail = cleaned.slice(match.index + match[0].length, match.index + match[0].length + 14).toLowerCase()
  if (/^\s*(cr|crore)/.test(tail)) value *= 10000000
  else if (/^\s*(lakh|lac|lakhs)/.test(tail)) value *= 100000
  else if (/^\s*k\b/.test(tail)) value *= 1000
  else if (/^\s*(mn|million|m\b)/.test(tail)) value *= 1000000

  return value
}

// "₹12,000 – ₹18,000" → { low, high }; a single number gives low === high
function parseRange(text) {
  if (typeof text !== "string") return null
  const cleaned = text.replace(/(\d),(?=\d{2,3}\b)/g, "$1")
  const parts = cleaned.split(/\s*(?:–|—|-|to|between)\s*/i).filter(Boolean)
  const numbers = parts.map(parseFirstNumber).filter(n => n !== null)

  if (!numbers.length) return null
  const low = Math.min(...numbers)
  const high = Math.max(...numbers)
  return { low, high, mid: (low + high) / 2 }
}

// percentage strings → a fraction (0.085 for "8.5%"); handles ranges by taking the midpoint
function parsePercent(text) {
  const range = parseRange(String(text ?? ""))
  if (!range) return null
  const value = range.low === range.high ? range.low : range.mid
  const negative = /^\s*[-−]|\bfall|\bdecline|\bdown\b/i.test(String(text))
  return (negative && value > 0 ? -value : value) / 100
}

// pull the currency symbol / unit out so charts can label their axis
function detectUnit(text) {
  const match = String(text ?? "").match(/(₹|Rs\.?|\$|€|£|AED|SGD|USD|INR)/i)
  if (!match) return ""
  const symbol = match[1].toUpperCase()
  if (symbol.startsWith("RS") || symbol === "INR") return "₹"
  if (symbol === "USD") return "$"
  return match[1]
}

// compact axis labels: 18500 → 18.5k, 12000000 → 1.2Cr
function compactNumber(value, unit = "") {
  const abs = Math.abs(value)
  let out
  if (abs >= 10000000) out = `${(value / 10000000).toFixed(abs >= 100000000 ? 0 : 1)}Cr`
  else if (abs >= 100000) out = `${(value / 100000).toFixed(abs >= 1000000 ? 0 : 1)}L`
  else if (abs >= 1000) out = `${(value / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`
  else out = String(Math.round(value * 100) / 100)
  return unit + out
}

/* ---------- toasts ---------- */

function toast(message, kind = "info", ms = 3600) {
  let host = $(".toasts")
  if (!host) {
    host = el("div", { class: "toasts", role: "status", "aria-live": "polite" })
    document.body.append(host)
  }

  const node = el("div", { class: `toast ${kind}` }, [
    el("i", { class: "bar" }),
    el("span", { text: message })
  ])
  host.append(node)

  setTimeout(() => {
    node.classList.add("leaving")
    setTimeout(() => node.remove(), 220)
  }, ms)
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // clipboard api needs a secure context — fall back to a hidden textarea
    const area = el("textarea", { style: "position:fixed;opacity:0" })
    area.value = text
    document.body.append(area)
    area.select()
    const ok = document.execCommand?.("copy")
    area.remove()
    return !!ok
  }
}

/* ---------- theme ---------- */

const THEME_KEY = "rems.theme"

function applyTheme(mode) {
  if (mode === "system") document.documentElement.removeAttribute("data-theme")
  else document.documentElement.setAttribute("data-theme", mode)
  try { localStorage.setItem(THEME_KEY, mode) } catch { /* private mode */ }
  document.dispatchEvent(new CustomEvent("themechange", { detail: { mode } }))
}

function currentTheme() {
  try { return localStorage.getItem(THEME_KEY) || "system" } catch { return "system" }
}

function resolvedTheme() {
  const mode = currentTheme()
  if (mode !== "system") return mode
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

function initTheme(button) {
  applyTheme(currentTheme())
  if (!button) return

  const paint = () => {
    const dark = resolvedTheme() === "dark"
    button.innerHTML = icon(dark ? "sun" : "moon")
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme")
    button.title = dark ? "Light theme" : "Dark theme"
  }

  button.addEventListener("click", () => {
    applyTheme(resolvedTheme() === "dark" ? "light" : "dark")
    paint()
  })
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", paint)
  paint()
}

/* ---------- fetch wrapper ---------- */

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined
  })

  let payload = null
  try { payload = await response.json() } catch { /* non json body */ }

  if (!response.ok) {
    const error = new Error(payload?.error || (payload?.errors || []).join(", ") || `request failed (${response.status})`)
    error.status = response.status
    throw error
  }
  return payload
}

const debounce = (fn, wait = 200) => {
  let timer
  return (...args) => {
    clearTimeout(timer)
    timer = setTimeout(() => fn(...args), wait)
  }
}
