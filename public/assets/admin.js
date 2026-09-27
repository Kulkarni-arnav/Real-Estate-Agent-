/* ---------------------------------------------------------------------------
   admin.js — the operator console. Token gated, polls /admin/api and renders
   traffic, cache, request log and the runtime settings form.
--------------------------------------------------------------------------- */

const TOKEN_KEY = "rems.admin.token"

const admin = {
  token: null,
  tab: "overview",
  data: null,
  cache: null,
  log: null,
  logFilter: { status: "all", q: "" },
  cacheFilter: "",
  poller: null,
  busy: false
}

const readToken = () => { try { return sessionStorage.getItem(TOKEN_KEY) } catch { return null } }
const writeToken = value => { try { value ? sessionStorage.setItem(TOKEN_KEY, value) : sessionStorage.removeItem(TOKEN_KEY) } catch { /* private mode */ } }

async function adminApi(path, options = {}) {
  try {
    return await api(`/admin/api${path}`, {
      ...options,
      headers: { "x-admin-token": admin.token, ...(options.headers || {}) }
    })
  } catch (error) {
    if (error.status === 401) {
      signOut()
      toast("Session rejected — sign in again", "error")
    }
    throw error
  }
}

/* ---------- gate ---------- */

function showGate() {
  $("#gate").classList.remove("hidden")
  $("#console").classList.add("hidden")
  $("#logout-btn").classList.add("hidden")
  stopPolling()
}

function showConsole() {
  $("#gate").classList.add("hidden")
  $("#console").classList.remove("hidden")
  $("#logout-btn").classList.remove("hidden")
  refreshAll()
  startPolling()
}

function signOut() {
  admin.token = null
  writeToken(null)
  showGate()
}

/* ---------- polling ---------- */

function startPolling() {
  stopPolling()
  admin.poller = setInterval(() => {
    if (!$("#auto-refresh").checked || document.hidden) return
    refreshAll({ quiet: true })
  }, 10000)
}

function stopPolling() {
  if (admin.poller) clearInterval(admin.poller)
  admin.poller = null
}

function setLive(active, text) {
  const pill = $("#live-pill")
  pill.querySelector(".live-dot").classList.toggle("on", active)
  pill.querySelector("span:last-child").textContent = text
}

/* ---------- data loading ---------- */

async function refreshAll({ quiet = false } = {}) {
  if (admin.busy) return
  admin.busy = true
  if (!quiet) setLive(true, "loading…")

  try {
    const [overview, cache, log] = await Promise.all([
      adminApi("/overview"),
      adminApi("/cache"),
      adminApi(`/log?limit=200&status=${admin.logFilter.status}&q=${encodeURIComponent(admin.logFilter.q)}`)
    ])
    admin.data = overview
    admin.cache = cache
    admin.log = log.rows

    $("#cache-count").textContent = cache.entries.length
    $("#log-count").textContent = overview.stats.logSize
    setLive(true, `live · ${fmtTime(Date.now())}`)
    renderTab()
  } catch (error) {
    setLive(false, "error")
    if (!quiet) toast(error.message, "error")
  } finally {
    admin.busy = false
  }
}

/* ---------- tabs ---------- */

function renderTab() {
  const renderers = { overview: renderOverview, cache: renderCache, requests: renderRequests, settings: renderSettings }
  $$("[data-tab]").forEach(button => button.classList.toggle("active", button.dataset.tab === admin.tab))
  $$("[id^=tab-]").forEach(section => section.classList.toggle("hidden", section.id !== `tab-${admin.tab}`))
  renderers[admin.tab]?.()
}

/* ---------- overview ---------- */

const TRAFFIC_SERIES = [
  { key: "cached", label: "Cache hits", color: "var(--series-3)" },
  { key: "live", label: "Model calls", color: "var(--series-1)" },
  { key: "errors", label: "Errors", color: "var(--critical)" }
]

function renderOverview() {
  const { stats, cache, env, timeseries, topLocations } = admin.data
  const totalTraffic = timeseries.reduce((sum, b) => sum + b.live + b.cached + b.errors, 0)

  $("#tab-overview").innerHTML = `
    <div class="section-head">
      <div>
        <h2>Overview</h2>
        <p>Everything the agent has done since ${escapeHtml(fmtDateTime(stats.startedAt))}.</p>
      </div>
      <div class="tools">
        <span class="badge">${icon("clock", 12)} up ${escapeHtml(fmtDuration(stats.uptimeMs))}</span>
        <span class="badge">${icon("database", 12)} ${escapeHtml(fmtBytes(cache.bytes))} cached</span>
      </div>
    </div>

    <div class="stat-strip">
      <div class="cell accent">
        <div class="k">Requests</div>
        <div class="v">${fmtInt(stats.totals.requests)}</div>
        <div class="sub">${fmtInt(stats.totals.requests - stats.totals.cacheHits)} reached the model</div>
      </div>
      <div class="cell">
        <div class="k">Cache hit rate</div>
        <div class="v">${fmtPct(stats.cacheHitRate, 0)}</div>
        <div class="sub">${fmtInt(stats.totals.cacheHits)} served from memory</div>
      </div>
      <div class="cell">
        <div class="k">Avg latency</div>
        <div class="v">${escapeHtml(fmtDuration(stats.avgLatency))}</div>
        <div class="sub">model calls only</div>
      </div>
      <div class="cell">
        <div class="k">p95 latency</div>
        <div class="v">${escapeHtml(fmtDuration(stats.p95Latency))}</div>
        <div class="sub">slowest 1 in 20</div>
      </div>
      <div class="cell">
        <div class="k">Error rate</div>
        <div class="v" style="color:${stats.totals.errors ? "var(--critical)" : "inherit"}">${fmtPct(stats.errorRate, 0)}</div>
        <div class="sub">${fmtInt(stats.totals.errors)} failed</div>
      </div>
      <div class="cell">
        <div class="k">Tokens used</div>
        <div class="v">${fmtInt(stats.totals.tokens)}</div>
        <div class="sub">reported by Gemini</div>
      </div>
    </div>

    <div class="panel-row">
      <article class="card">
        <div class="card-head">
          <div><h3>Traffic, last 24 hours</h3><div class="sub">Hourly, split by where the answer came from</div></div>
          <span class="badge">${fmtInt(totalTraffic)} in window</span>
        </div>
        <div class="card-body">
          <div id="traffic-chart"></div>
          ${legend(TRAFFIC_SERIES)}
        </div>
      </article>

      <article class="card">
        <div class="card-head"><div><h3>Most requested</h3><div class="sub">All time</div></div></div>
        <div class="card-body">
          ${topLocations.length ? '<div id="top-chart"></div>' : '<div class="empty">No requests logged yet.</div>'}
        </div>
      </article>
    </div>

    <article class="card" style="margin-top:14px">
      <div class="card-head"><div><h3>Runtime</h3><div class="sub">Environment as the server sees it</div></div></div>
      <div class="card-body">
        <div class="env-list">
          <div class="row"><span class="k">Gemini API key</span><span class="v">${env.apiKeyConfigured ? '<span class="badge badge-good">configured</span>' : '<span class="badge badge-bad">missing</span>'}</span></div>
          <div class="row"><span class="k">Google geocoding key</span><span class="v">${env.geocodingConfigured ? '<span class="badge badge-good">configured</span>' : '<span class="badge">not set — coordinates passed through raw</span>'}</span></div>
          <div class="row"><span class="k">Admin token</span><span class="v">${env.adminTokenIsDefault ? '<span class="badge badge-warn">using default</span>' : '<span class="badge badge-good">custom</span>'}</span></div>
          <div class="row"><span class="k">Active model</span><span class="v mono">${escapeHtml(admin.data.config.model)}</span></div>
          <div class="row"><span class="k">Node</span><span class="v mono">${escapeHtml(env.node)}</span></div>
          <div class="row"><span class="k">Memory (RSS)</span><span class="v">${env.memoryMb} MB</span></div>
        </div>
      </div>
    </article>`

  stackedBars($("#traffic-chart"), {
    data: timeseries,
    series: TRAFFIC_SERIES,
    formatLabel: at => fmtTime(at)
  })

  if (topLocations.length) {
    hBarChart($("#top-chart"), {
      data: topLocations.map(l => ({ label: l.place, value: l.count, display: String(l.count) })),
      rowHeight: 30
    })
  }
}

/* ---------- cache ---------- */

function renderCache() {
  const { entries, summary } = admin.cache
  const filter = admin.cacheFilter.toLowerCase()
  const rows = filter ? entries.filter(e => e.key.includes(filter) || e.place.toLowerCase().includes(filter)) : entries
  const ttlMs = summary.ttlMinutes * 60 * 1000

  $("#tab-cache").innerHTML = `
    <div class="section-head">
      <div>
        <h2>Cache</h2>
        <p>In-memory, ${summary.ttlMinutes} minute TTL. Clearing an entry forces the next request to hit the model.</p>
      </div>
      <div class="tools">
        <button class="btn btn-sm" data-cache="prune">${icon("refresh")} Prune expired</button>
        <button class="btn btn-sm btn-danger" data-cache="clear">${icon("trash")} Clear all</button>
      </div>
    </div>

    <div class="stat-strip">
      <div class="cell"><div class="k">Entries</div><div class="v">${entries.length}</div></div>
      <div class="cell"><div class="k">Size</div><div class="v">${escapeHtml(fmtBytes(summary.bytes))}</div></div>
      <div class="cell"><div class="k">Total hits</div><div class="v">${fmtInt(entries.reduce((s, e) => s + e.hits, 0))}</div></div>
      <div class="cell"><div class="k">TTL</div><div class="v">${summary.ttlMinutes}m</div><div class="sub">change under Settings</div></div>
    </div>

    <article class="card">
      <div class="filters">
        <input class="field grow" id="cache-search" placeholder="Filter by location…" value="${escapeHtml(admin.cacheFilter)}">
        <span class="dim" style="font-size:12.5px">${rows.length} of ${entries.length}</span>
      </div>
      ${rows.length ? `
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Location</th><th>Age</th><th style="min-width:140px">Expires in</th>
                <th class="num">Hits</th><th class="num">Size</th><th></th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(e => `
                <tr>
                  <td><div style="font-weight:550">${escapeHtml(e.place)}</div><div class="dim mono" style="font-size:11.5px">${escapeHtml(e.key)}</div></td>
                  <td class="tnum">${escapeHtml(fmtDuration(e.ageMs))}</td>
                  <td>
                    <span class="ttl-bar"><i style="width:${ttlMs ? Math.round((e.expiresInMs / ttlMs) * 100) : 0}%"></i></span>
                    <span class="tnum dim" style="font-size:12px;margin-left:7px">${escapeHtml(fmtDuration(e.expiresInMs))}</span>
                  </td>
                  <td class="num">${e.hits}</td>
                  <td class="num">${escapeHtml(fmtBytes(e.bytes))}</td>
                  <td class="num"><button class="btn btn-sm btn-ghost" data-invalidate="${escapeHtml(e.key)}" title="Invalidate">${icon("trash")}</button></td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>` : `<div class="empty">${entries.length ? "Nothing matches that filter." : "The cache is empty."}</div>`}
    </article>`

  const search = $("#cache-search")
  search.addEventListener("input", debounce(() => {
    admin.cacheFilter = search.value
    renderCache()
    $("#cache-search").focus()
  }, 200))

  $$("[data-invalidate]").forEach(button => button.addEventListener("click", async () => {
    await adminApi(`/cache?key=${encodeURIComponent(button.dataset.invalidate)}`, { method: "DELETE" })
    toast("Entry invalidated", "ok")
    refreshAll({ quiet: true })
  }))

  $$("[data-cache]").forEach(button => button.addEventListener("click", async () => {
    const action = button.dataset.cache
    if (action === "clear" && !confirm("Clear every cached report?")) return
    const result = await adminApi(action === "clear" ? "/cache" : "/cache/prune", {
      method: action === "clear" ? "DELETE" : "POST"
    })
    toast(`${result.removed} ${result.removed === 1 ? "entry" : "entries"} removed`, "ok")
    refreshAll({ quiet: true })
  }))
}

/* ---------- requests ---------- */

function renderRequests() {
  const rows = admin.log

  $("#tab-requests").innerHTML = `
    <div class="section-head">
      <div>
        <h2>Requests</h2>
        <p>Newest first, capped at the last 2000 requests.</p>
      </div>
      <div class="tools">
        <button class="btn btn-sm btn-danger" id="log-clear">${icon("trash")} Clear history</button>
      </div>
    </div>

    <article class="card">
      <div class="filters">
        <select class="field" id="log-status" style="max-width:150px">
          <option value="all">All statuses</option>
          <option value="ok">Successful</option>
          <option value="error">Errors</option>
        </select>
        <input class="field grow" id="log-search" placeholder="Filter by location…" value="${escapeHtml(admin.logFilter.q)}">
        <span class="dim" style="font-size:12.5px">${rows.length} shown</span>
      </div>
      ${rows.length ? `
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>When</th><th>Location</th><th>Status</th><th>Source</th>
                <th class="num">Latency</th><th class="num">Tokens</th><th>Detail</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(r => `
                <tr>
                  <td class="tnum dim" title="${escapeHtml(new Date(r.at).toISOString())}">${escapeHtml(fmtTime(r.at))}</td>
                  <td><div style="font-weight:550">${escapeHtml(r.place || r.location)}</div>${r.place && r.place !== r.location ? `<div class="dim" style="font-size:11.5px">${escapeHtml(r.location)}</div>` : ""}</td>
                  <td><span class="log-status ${r.status}"><i class="dot" style="background:currentColor"></i>${r.status === "ok" ? "ok" : "error"}</span></td>
                  <td>${r.cached ? '<span class="badge">cache</span>' : '<span class="badge badge-accent">model</span>'}</td>
                  <td class="num">${escapeHtml(fmtDuration(r.durationMs))}</td>
                  <td class="num">${r.tokens ? fmtInt(r.tokens) : "—"}</td>
                  <td class="muted" style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(r.error || r.model || "")}">${escapeHtml(r.error || r.model || "—")}</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>` : '<div class="empty">No requests match.</div>'}
    </article>`

  const statusSelect = $("#log-status")
  statusSelect.value = admin.logFilter.status
  statusSelect.addEventListener("change", () => {
    admin.logFilter.status = statusSelect.value
    refreshAll({ quiet: true })
  })

  const search = $("#log-search")
  search.addEventListener("input", debounce(() => {
    admin.logFilter.q = search.value
    refreshAll({ quiet: true })
  }, 300))

  $("#log-clear").addEventListener("click", async () => {
    if (!confirm("Delete the whole request history and reset the counters?")) return
    await adminApi("/log", { method: "DELETE" })
    toast("History cleared", "ok")
    refreshAll({ quiet: true })
  })
}

/* ---------- settings ---------- */

const SETTING_FIELDS = [
  { key: "model", label: "Model", help: "Flash is fastest and cheapest. Pro is slower but reasons better." },
  { key: "temperature", label: "Temperature", help: "Low keeps the JSON consistent. Above ~0.8 it gets creative.", step: 0.1 },
  { key: "maxOutputTokens", label: "Max output tokens", help: "Cap on the model's reply. Too low truncates the JSON." },
  { key: "cacheTtlMinutes", label: "Cache TTL (minutes)", help: "How long a report stays fresh. 0 disables caching entirely." },
  { key: "rateLimitPerMinute", label: "Rate limit (req/min/IP)", help: "Applied to report, compare and stream endpoints." },
  { key: "historyLimit", label: "History size", help: "How many recent searches the sidebar can show." }
]

function renderSettings() {
  const config = admin.data.config
  const env = admin.data.env

  const control = field => {
    const value = config[field.key]
    if (field.key === "model") {
      const options = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-pro", "gemini-2.0-flash"]
      return `<select class="field" name="${field.key}">
        ${options.map(o => `<option value="${o}" ${o === value ? "selected" : ""}>${o}</option>`).join("")}
      </select>`
    }
    if (field.key === "temperature") {
      return `<div class="range-row">
        <input type="range" name="${field.key}" min="0" max="2" step="0.1" value="${value}"
               oninput="this.nextElementSibling.value = (+this.value).toFixed(1)">
        <output>${Number(value).toFixed(1)}</output>
      </div>`
    }
    return `<input class="field" type="number" name="${field.key}" value="${value}" step="1">`
  }

  $("#tab-settings").innerHTML = `
    <div class="section-head">
      <div>
        <h2>Settings</h2>
        <p>Applied immediately and saved to <span class="mono">data/config.json</span>, so they survive a restart.</p>
      </div>
    </div>

    ${env.adminTokenIsDefault ? `
      <div class="warn-strip">${icon("alert")}
        <span>This console is using the default admin token. Set <span class="mono">ADMIN_TOKEN</span> in <span class="mono">.env</span> before exposing the server.</span>
      </div>` : ""}
    ${env.apiKeyConfigured ? "" : `
      <div class="warn-strip">${icon("alert")}
        <span>No <span class="mono">AI_API_KEY</span> is configured — every report will fail until you add one.</span>
      </div>`}

    <article class="card">
      <div class="card-head"><div><h3>Agent configuration</h3><div class="sub">Live values on the running server</div></div></div>
      <form id="settings-form">
        <div class="card-body">
          <div class="settings-grid">
            ${SETTING_FIELDS.map(field => `
              <div>
                <label class="field-label" for="${field.key}">${escapeHtml(field.label)}</label>
                ${control(field)}
                <div class="help">${escapeHtml(field.help)}</div>
              </div>`).join("")}
          </div>
        </div>
        <div class="form-foot">
          <button class="btn btn-primary btn-sm" type="submit">Save changes</button>
          <button class="btn btn-sm" type="button" id="settings-reset">Reset to defaults</button>
          <span class="spacer"></span>
          <span class="dim" style="font-size:12.5px">Changing the TTL does not clear what is already cached.</span>
        </div>
      </form>
    </article>

    <article class="card" style="margin-top:14px">
      <div class="card-head">
        <div><h3>Cache warmer</h3><div class="sub">Pre-generate reports so the first visitor gets an instant answer</div></div>
      </div>
      <div class="card-body">
        <label class="field-label" for="warm-list">One location per line, up to 10</label>
        <textarea class="field" id="warm-list" placeholder="Mumbai&#10;Bengaluru&#10;Gurugram"></textarea>
        <div style="display:flex;gap:8px;align-items:center;margin-top:12px">
          <button class="btn btn-primary btn-sm" id="warm-run">${icon("zap")} Warm cache</button>
          <span class="dim" style="font-size:12.5px">Runs one at a time — each miss costs a model call.</span>
        </div>
        <div class="warm-out" id="warm-out"></div>
      </div>
    </article>`

  $("#settings-form").addEventListener("submit", async event => {
    event.preventDefault()
    const patch = {}
    new FormData(event.target).forEach((value, key) => { patch[key] = value })

    try {
      const result = await adminApi("/config", { method: "PATCH", body: patch })
      admin.data.config = result.config
      toast("Settings saved", "ok")
      refreshAll({ quiet: true })
    } catch (error) {
      toast(error.message, "error", 5000)
    }
  })

  $("#settings-reset").addEventListener("click", async () => {
    if (!confirm("Restore every setting to its default?")) return
    const result = await adminApi("/config/reset", { method: "POST" })
    admin.data.config = result.config
    toast("Defaults restored", "ok")
    renderSettings()
  })

  $("#warm-run").addEventListener("click", async () => {
    const locations = $("#warm-list").value.split("\n").map(l => l.trim()).filter(Boolean).slice(0, 10)
    if (!locations.length) return toast("Add at least one location", "warn")

    const button = $("#warm-run")
    button.disabled = true
    button.innerHTML = '<span class="spinner"></span> Warming…'
    $("#warm-out").innerHTML = locations.map(l => `
      <div class="warm-row"><span class="spinner"></span> ${escapeHtml(l)}<span class="meta">queued</span></div>`).join("")

    try {
      const result = await adminApi("/warm", { method: "POST", body: { locations } })
      $("#warm-out").innerHTML = result.results.map(r => `
        <div class="warm-row ${r.success ? "ok" : "bad"}">
          ${icon(r.success ? "check" : "x")} ${escapeHtml(r.location)}
          <span class="meta">${r.success ? `${r.cached ? "already cached" : "generated"} · ${fmtDuration(r.durationMs)}` : escapeHtml(r.error)}</span>
        </div>`).join("")
      toast(`Warmed ${result.results.filter(r => r.success).length} of ${result.results.length}`, "ok")
      refreshAll({ quiet: true })
    } catch (error) {
      $("#warm-out").innerHTML = `<div class="warm-row bad">${icon("x")} ${escapeHtml(error.message)}</div>`
    } finally {
      button.disabled = false
      button.innerHTML = `${icon("zap")} Warm cache`
    }
  })
}

/* ---------- boot ---------- */

function boot() {
  $(".brand-mark").innerHTML = icon("activity")
  $("#gate-icon").innerHTML = icon("lock")
  $("#refresh-now").firstElementChild.innerHTML = icon("refresh")

  const tabIcons = { overview: "activity", cache: "database", requests: "layers", settings: "sliders" }
  $$("[data-tab]").forEach(button => { button.firstElementChild.innerHTML = icon(tabIcons[button.dataset.tab]) })

  initTheme($("#theme-btn"))

  $("#gate-form").addEventListener("submit", async event => {
    event.preventDefault()
    const token = $("#gate-token").value
    const button = $("#gate-submit")
    button.disabled = true
    button.innerHTML = '<span class="spinner"></span> Checking…'

    try {
      await api("/admin/api/login", { method: "POST", body: { token } })
      admin.token = token
      writeToken(token)
      showConsole()
    } catch (error) {
      toast(error.message, "error")
      $("#gate-token").select()
    } finally {
      button.disabled = false
      button.textContent = "Unlock"
    }
  })

  $$("[data-tab]").forEach(button => button.addEventListener("click", () => {
    admin.tab = button.dataset.tab
    renderTab()
  }))

  $("#refresh-now").addEventListener("click", () => refreshAll())
  $("#logout-btn").addEventListener("click", signOut)
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && admin.token) refreshAll({ quiet: true })
  })

  const saved = readToken()
  if (saved) {
    admin.token = saved
    showConsole()
  } else {
    showGate()
  }
}

boot()
