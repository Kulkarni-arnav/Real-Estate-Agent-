/* ---------------------------------------------------------------------------
   app.js — the report page. Talks to /api, streams pipeline progress over SSE
   and renders the report grid.
--------------------------------------------------------------------------- */

const state = {
  view: "search",
  report: null,
  meta: null,
  lastLocation: "",
  localityView: "chart",
  localitySort: { key: "price", dir: "desc" },
  trendView: "chart",
  stream: null,
  timer: null
}

const STAGE_LABELS = {
  cache: "Check cache",
  resolve: "Resolve location",
  prompt: "Build prompt",
  model: "Query model",
  done: "Assemble report"
}

/* ---------- view switching ---------- */

const VIEWS = ["hero", "loading", "error", "report", "compare"]

function setView(view) {
  state.view = view
  const showCompact = view === "report" || (view === "loading" && !!state.report)

  VIEWS.forEach(name => $(`#${name}`).classList.toggle("hidden", name !== view))
  $("#compact-bar").classList.toggle("hidden", !(showCompact || view === "compare"))
  $$("[data-view-tab]").forEach(tab => {
    const isCompare = tab.dataset.viewTab === "compare"
    tab.classList.toggle("active", isCompare ? view === "compare" : view !== "compare")
  })

  if (view !== "loading") stopTimer()
  window.scrollTo({ top: 0, behavior: view === "hero" ? "auto" : "smooth" })
}

/* ---------- elapsed timer on the progress panel ---------- */

function startTimer() {
  const startedAt = Date.now()
  stopTimer()
  state.timer = setInterval(() => {
    $("#elapsed").textContent = `${((Date.now() - startedAt) / 1000).toFixed(1)}s`
  }, 100)
}

function stopTimer() {
  if (state.timer) clearInterval(state.timer)
  state.timer = null
}

/* ---------- pipeline stages ---------- */

function renderStages(active = {}) {
  $("#stages").innerHTML = Object.entries(STAGE_LABELS).map(([key, label]) => {
    const status = active[key] || ""
    return `
      <div class="stage ${status}" data-stage="${key}">
        <span class="marker">${icon(status === "error" ? "x" : "check")}</span>
        <span>${label}</span>
        <span class="detail">${escapeHtml(active[`${key}:detail`] || "")}</span>
      </div>`
  }).join("")
}

/* ---------- running a report ---------- */

function runReport(location, { fresh = false } = {}) {
  const query = location.trim()
  if (!query) return

  state.lastLocation = query
  $("#search-input").value = query
  $("#compact-input").value = query

  const url = new URL(window.location)
  url.searchParams.set("location", query)
  history.replaceState({}, "", url)

  const stageState = {}
  renderStages(stageState)
  $("#loading-title").textContent = `Researching ${query}…`
  setView("loading")
  startTimer()

  if (state.stream) state.stream.close()

  const params = new URLSearchParams({ location: query })
  if (fresh) params.set("fresh", "1")
  const stream = new EventSource(`/api/report/stream?${params}`)
  state.stream = stream
  let settled = false

  stream.addEventListener("stage", event => {
    const { stage, status, detail } = JSON.parse(event.data)

    // a cache hit or miss both close out the cache stage
    if (stage === "cache" && (status === "hit" || status === "miss")) stageState.cache = "done"
    else if (status === "active") stageState[stage] = "active"
    else if (status === "done") stageState[stage] = "done"
    else if (status === "error") stageState[stage === "error" ? "model" : stage] = "error"

    if (detail) stageState[`${stage}:detail`] = detail
    renderStages(stageState)
  })

  stream.addEventListener("report", event => {
    settled = true
    stream.close()
    const payload = JSON.parse(event.data)
    state.report = payload.report
    state.meta = payload.meta
    renderReport()
    setView("report")
    loadHistory()
    toast(payload.meta.cached
      ? "Served from cache"
      : `Report ready in ${fmtDuration(payload.meta.durationMs)}`, "ok")
  })

  stream.addEventListener("failed", event => {
    settled = true
    stream.close()
    showError(JSON.parse(event.data).error)
  })

  stream.addEventListener("error", () => {
    if (settled) return
    stream.close()
    showError("The connection to the server dropped before the report finished. If you have been running a lot of lookups you may have hit the rate limit.")
  })
}

function showError(message) {
  const text = String(message || "something went wrong")
  $("#error-msg").textContent = text

  // point at the likely cause instead of just dumping the raw error
  let hint = "The agent reached the model but could not finish. Trying again usually works."
  if (/API_KEY|api key/i.test(text)) hint = "The Gemini API key is missing or rejected. Check AI_API_KEY in your .env and restart the server."
  else if (/quota|rate limit|429/i.test(text)) hint = "You have hit the model's rate limit. Wait a moment and try again."
  else if (/valid JSON/i.test(text)) hint = "The model replied with something that was not valid JSON. A retry normally fixes it."
  else if (/connection|network|ENOTFOUND|ECONNREFUSED/i.test(text)) hint = "The server could not reach the model API. Check your internet connection."
  $("#error-hint").textContent = hint

  setView("error")
}

/* ---------- report rendering ---------- */

function directionBadge(direction) {
  const map = {
    rising: ["badge-good", "up", "Rising"],
    falling: ["badge-bad", "down", "Falling"],
    stable: ["badge", "flat", "Stable"]
  }
  const [cls, ic, label] = map[direction] || map.stable
  return `<span class="badge ${cls}">${icon(ic, 12)} ${label}</span>`
}

function marketBadge(type) {
  const cls = type === "buyer" ? "badge-good" : type === "seller" ? "badge-warn" : "badge-accent"
  const label = type === "balanced" ? "Balanced market" : `${type[0].toUpperCase()}${type.slice(1)}'s market`
  return `<span class="badge ${cls}">${escapeHtml(label)}</span>`
}

function statTile({ k, v, sub, delta, extra }) {
  return `
    <article class="card stat span-3">
      <div class="k">${escapeHtml(k)}</div>
      <div>
        <div class="v">${delta || escapeHtml(v)}</div>
        ${sub ? `<div class="sub">${sub}</div>` : ""}
        ${extra || ""}
      </div>
    </article>`
}

function deltaMarkup(fraction, fallbackText) {
  if (fraction === null) return escapeHtml(fallbackText || "—")
  const dir = fraction > 0.002 ? "up" : fraction < -0.002 ? "down" : "flat"
  const sign = fraction > 0 ? "+" : ""
  return `<span class="delta ${dir}">${icon(dir, 18)} ${sign}${(fraction * 100).toFixed(1)}%</span>`
}

// index the trend to 100 at the earliest point we can derive
function trendSeries(trends) {
  const oneYear = parsePercent(trends["1_year"])
  const threeYear = parsePercent(trends["3_year"])
  const points = []

  if (threeYear !== null) {
    const now = 100 * (1 + threeYear)
    points.push({ label: "3Y ago", value: 100 })
    if (oneYear !== null && 1 + oneYear !== 0) {
      points.push({ label: "1Y ago", value: now / (1 + oneYear) })
    }
    points.push({ label: "Now", value: now })
  } else if (oneYear !== null) {
    points.push({ label: "1Y ago", value: 100 })
    points.push({ label: "Now", value: 100 * (1 + oneYear) })
  }

  return points.length >= 2 ? points : null
}

function localityRows(report) {
  return report.popular_localities.map(l => ({
    ...l,
    value: parseFirstNumber(l.avg_price_per_sqft)
  }))
}

function renderReport() {
  const report = state.report
  const meta = state.meta
  const buy = report.property_prices.buy
  const rent = report.property_prices.rent
  const unit = detectUnit(buy.average_per_sqft) || detectUnit(rent["2bhk"])

  const oneYear = parsePercent(report.price_trends["1_year"])
  const rows = localityRows(report)
  const priced = rows.filter(r => r.value !== null)

  $("#report").innerHTML = `
    <header class="report-head">
      <span class="eyebrow">Market report</span>
      <h1 class="place display">${escapeHtml(meta.place || meta.location)}</h1>
      <div class="meta-row">
        ${marketBadge(report.overview.market_type)}
        ${directionBadge(report.price_trends.direction)}
        <span class="badge">${meta.cached ? icon("database", 12) : icon("zap", 12)} ${meta.cached ? "Cached" : "Fresh"}</span>
        <span class="badge">${icon("clock", 12)} ${meta.cached ? "instant" : escapeHtml(fmtDuration(meta.durationMs))}</span>
        ${meta.model ? `<span class="badge mono">${escapeHtml(meta.model)}</span>` : ""}
        <span class="badge" title="When the model produced this report">${escapeHtml(fmtDateTime(meta.generatedAt || meta.servedAt || Date.now()))}</span>
      </div>

      <div class="report-actions">
        <button class="btn btn-sm" data-act="copy">${icon("copy")} Copy</button>
        <button class="btn btn-sm" data-act="md">${icon("download")} Markdown</button>
        <button class="btn btn-sm" data-act="csv">${icon("download")} CSV</button>
        <button class="btn btn-sm" data-act="json">${icon("download")} JSON</button>
        <button class="btn btn-sm" data-act="print">${icon("printer")} Print</button>
        <span class="spacer"></span>
        <button class="btn btn-sm" data-act="compare">${icon("scale")} Compare</button>
        <button class="btn btn-sm" data-act="refresh">${icon("refresh")} Regenerate</button>
      </div>
    </header>

    <div class="grid">
      ${statTile({
        k: "Average price / sqft",
        v: buy.average_per_sqft,
        sub: `Range ${escapeHtml(buy.range.low)} – ${escapeHtml(buy.range.high)}`
      })}
      ${statTile({
        k: "1-year price change",
        delta: deltaMarkup(oneYear, report.price_trends["1_year"]),
        sub: `3-year ${escapeHtml(report.price_trends["3_year"])}`
      })}
      ${statTile({
        k: "Gross rental yield",
        v: report.investment_insights.rental_yield,
        sub: "Annual, before costs"
      })}
      ${statTile({
        k: "ROI potential",
        v: report.investment_insights.roi_potential.replace(/^./, c => c.toUpperCase()),
        extra: `<div class="meter" role="img" aria-label="ROI potential: ${escapeHtml(report.investment_insights.roi_potential)}">
          <span class="on"></span>
          <span class="${["medium", "high"].includes(report.investment_insights.roi_potential) ? "on" : ""}"></span>
          <span class="${report.investment_insights.roi_potential === "high" ? "on" : ""}"></span>
        </div>`
      })}

      <article class="card span-8">
        <div class="card-head"><div><h3>Market overview</h3><div class="sub">What is moving this market right now</div></div></div>
        <div class="card-body">
          <p class="prose">${escapeHtml(report.overview.summary)}</p>
          ${report.overview.key_drivers.length ? `
            <div style="margin-top:16px">
              <div class="eyebrow" style="margin-bottom:9px">Key drivers</div>
              <div class="chip-row">${report.overview.key_drivers.map(d => `<span class="chip">${icon("chevron", 12)}${escapeHtml(d)}</span>`).join("")}</div>
            </div>` : ""}
        </div>
      </article>

      <article class="card span-4">
        <div class="card-head"><div><h3>Buy price band</h3><div class="sub">Per sqft</div></div></div>
        <div class="card-body" id="band-host"></div>
      </article>

      <article class="card span-5">
        <div class="card-head"><div><h3>Monthly rent</h3><div class="sub">Typical asking range, midpoint shown</div></div></div>
        <div class="card-body"><div id="rent-chart"></div></div>
      </article>

      <article class="card span-7">
        <div class="card-head">
          <div><h3>Price trend</h3><div class="sub">Indexed — earliest point = 100</div></div>
          <div class="view-toggle" data-toggle="trend">
            <button class="${state.trendView === "chart" ? "active" : ""}" data-mode="chart">Chart</button>
            <button class="${state.trendView === "table" ? "active" : ""}" data-mode="table">Table</button>
          </div>
        </div>
        <div class="card-body" id="trend-host"></div>
      </article>

      <article class="card span-12">
        <div class="card-head">
          <div><h3>Popular localities</h3><div class="sub">${priced.length ? "Average price per sqft" : "No comparable prices returned"}</div></div>
          <div class="view-toggle" data-toggle="locality">
            <button class="${state.localityView === "chart" ? "active" : ""}" data-mode="chart">Chart</button>
            <button class="${state.localityView === "table" ? "active" : ""}" data-mode="table">Table</button>
          </div>
        </div>
        <div class="card-body" id="locality-host" style="padding:${state.localityView === "table" ? "0" : "18px"}"></div>
      </article>

      <article class="card span-6">
        <div class="card-head"><div><h3>Investment insights</h3><div class="sub">Yield, hot zones and what could go wrong</div></div></div>
        <div class="card-body">
          <div class="kv">
            <div class="row"><span class="k">Gross rental yield</span><span class="v">${escapeHtml(report.investment_insights.rental_yield)}</span></div>
            <div class="row"><span class="k">ROI potential</span><span class="v">${escapeHtml(report.investment_insights.roi_potential)}</span></div>
            <div class="row"><span class="k">Market type</span><span class="v">${escapeHtml(report.overview.market_type)}</span></div>
          </div>

          ${report.investment_insights.hot_zones.length ? `
            <div style="margin-top:18px">
              <div class="eyebrow" style="margin-bottom:9px">Hot zones</div>
              <div class="chip-row">${report.investment_insights.hot_zones.map(z => `<span class="chip">${icon("flame", 12)}${escapeHtml(z)}</span>`).join("")}</div>
            </div>` : ""}

          ${report.investment_insights.risks.length ? `
            <div style="margin-top:18px">
              <div class="eyebrow" style="margin-bottom:9px">Risks</div>
              <ul class="marker-list risks">
                ${report.investment_insights.risks.map(r => `<li><span class="ic">${icon("alert")}</span><span>${escapeHtml(r)}</span></li>`).join("")}
              </ul>
            </div>` : ""}

          ${report.investment_insights.outlook ? `
            <p class="prose" style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border)">
              <strong>Outlook.</strong> ${escapeHtml(report.investment_insights.outlook)}
            </p>` : ""}
        </div>
      </article>

      <article class="card span-6">
        <div class="card-head"><div><h3>Pros &amp; cons</h3><div class="sub">The honest trade-off</div></div></div>
        <div class="split">
          <div>
            <h4>Working in its favour</h4>
            <ul class="marker-list pros">
              ${report.pros_and_cons.pros.map(p => `<li><span class="ic">${icon("check")}</span><span>${escapeHtml(p)}</span></li>`).join("") || '<li class="dim">None returned</li>'}
            </ul>
          </div>
          <div>
            <h4>Working against it</h4>
            <ul class="marker-list cons">
              ${report.pros_and_cons.cons.map(c => `<li><span class="ic">${icon("x")}</span><span>${escapeHtml(c)}</span></li>`).join("") || '<li class="dim">None returned</li>'}
            </ul>
          </div>
        </div>
      </article>

      ${report.price_trends.analysis ? `
        <article class="card span-12">
          <div class="card-head"><div><h3>Trend analysis</h3></div></div>
          <div class="card-body"><p class="prose">${escapeHtml(report.price_trends.analysis)}</p></div>
        </article>` : ""}

      ${report.summary ? `
        <div class="span-12">
          <div class="callout">
            <div class="eyebrow" style="margin-bottom:10px">Executive summary</div>
            <p class="quote">${escapeHtml(report.summary)}</p>
          </div>
        </div>` : ""}
    </div>

    <div class="disclaimer">
      ${icon("info")}
      <span>Figures are model-generated estimates informed by comparable markets, not audited transaction data.
      Treat this as a starting point for research — not as investment advice.</span>
    </div>`

  renderBand(buy, unit)
  renderRentChart(rent, unit)
  renderTrend(report.price_trends)
  renderLocalities(rows, unit)
  wireReportActions()
}

function renderBand(buy, unit) {
  const host = $("#band-host")
  const low = parseFirstNumber(buy.range.low)
  const high = parseFirstNumber(buy.range.high)
  const avg = parseFirstNumber(buy.average_per_sqft)

  // without two usable numbers a band figure would be fiction — show the values instead
  if (low === null || high === null || high <= low) {
    host.innerHTML = `
      <div class="kv">
        <div class="row"><span class="k">Average</span><span class="v">${escapeHtml(buy.average_per_sqft)}</span></div>
        <div class="row"><span class="k">Low</span><span class="v">${escapeHtml(buy.range.low)}</span></div>
        <div class="row"><span class="k">High</span><span class="v">${escapeHtml(buy.range.high)}</span></div>
      </div>`
    return
  }

  const position = avg === null ? 50 : Math.min(96, Math.max(4, ((avg - low) / (high - low)) * 100))

  host.innerHTML = `
    <div class="band">
      <div class="band-track">
        <div class="band-fill"></div>
        ${avg === null ? "" : `
          <div class="band-marker-label" style="left:${position}%">${escapeHtml(buy.average_per_sqft)}</div>
          <div class="band-marker" style="left:${position}%" title="Average ${escapeHtml(buy.average_per_sqft)}"></div>`}
      </div>
      <div class="band-ends">
        <span>Low<b>${escapeHtml(buy.range.low)}</b></span>
        <span class="hi">High<b>${escapeHtml(buy.range.high)}</b></span>
      </div>
      <p class="dim" style="font-size:12.5px;margin-top:14px">
        Spread of ${compactNumber(high - low, unit)} per sqft between the cheapest and priciest stock.
      </p>
    </div>`
}

function renderRentChart(rent, unit) {
  const data = [
    { label: "1 BHK", raw: rent["1bhk"] },
    { label: "2 BHK", raw: rent["2bhk"] },
    { label: "3 BHK", raw: rent["3bhk"] }
  ].map(row => {
    const range = parseRange(row.raw)
    return {
      label: row.label,
      value: range ? range.mid : 0,
      display: range ? compactNumber(range.mid, unit) : "—",
      tip: row.raw
    }
  })

  // the bars carry midpoints, so the full asking ranges go underneath in full
  const ranges = `
    <div class="kv" style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border)">
      ${data.map(d => `<div class="row"><span class="k">${d.label}</span><span class="v">${escapeHtml(d.tip)}</span></div>`).join("")}
    </div>`

  const host = $("#rent-chart")

  if (!data.some(d => d.value > 0)) {
    host.innerHTML = `<p class="dim" style="font-size:13px">Rents were not numeric enough to plot.</p>${ranges}`
    return
  }

  host.innerHTML = `<div id="rent-bars"></div>${ranges}`
  barChart($("#rent-bars"), { data, unit })
}

function renderTrend(trends) {
  const host = $("#trend-host")
  const points = trendSeries(trends)

  const summary = `
    <div class="kv" style="margin-top:${points ? "18px" : "0"};padding-top:${points ? "16px" : "0"};border-top:${points ? "1px solid var(--border)" : "none"}">
      <div class="row"><span class="k">1-year change</span><span class="v">${escapeHtml(trends["1_year"])}</span></div>
      <div class="row"><span class="k">3-year change</span><span class="v">${escapeHtml(trends["3_year"])}</span></div>
      <div class="row"><span class="k">Direction</span><span class="v">${escapeHtml(trends.direction)}</span></div>
    </div>`

  if (!points) {
    host.innerHTML = `<p class="dim" style="font-size:13px;margin-bottom:14px">Percentages were not numeric enough to plot.</p>${summary}`
    return
  }

  if (state.trendView === "table") {
    host.innerHTML = `
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>Point</th><th class="num">Index</th></tr></thead>
          <tbody>${points.map(p => `<tr><td>${p.label}</td><td class="num">${p.value.toFixed(1)}</td></tr>`).join("")}</tbody>
        </table>
      </div>${summary}`
    return
  }

  host.innerHTML = `<div id="trend-chart"></div>${summary}`
  lineChart($("#trend-chart"), {
    data: points.map(p => ({ ...p, display: p.value.toFixed(1) })),
    yLabel: "Index",
    formatValue: v => v.toFixed(0),
    formatTip: p => `Index ${p.value.toFixed(1)}`
  })
}

function renderLocalities(rows, unit) {
  const host = $("#locality-host")

  if (!rows.length) {
    host.innerHTML = '<div class="empty">No localities returned for this market.</div>'
    return
  }

  const priced = rows.filter(r => r.value !== null)

  if (state.localityView === "chart" && priced.length >= 2) {
    const data = [...priced]
      .sort((a, b) => b.value - a.value)
      .map(r => ({
        label: r.name,
        value: r.value,
        display: compactNumber(r.value, unit),
        tip: `${r.avg_price_per_sqft} · ${r.type}`
      }))

    host.innerHTML = '<div id="locality-chart"></div><p class="dim" style="font-size:12.5px;margin-top:12px">Switch to the table for area type and notes.</p>'
    hBarChart($("#locality-chart"), { data, unit })
    return
  }

  // table view (also the fallback when prices could not be parsed)
  const { key, dir } = state.localitySort
  const sorted = [...rows].sort((a, b) => {
    const flip = dir === "asc" ? 1 : -1
    if (key === "name") return a.name.localeCompare(b.name) * flip
    if (key === "type") return a.type.localeCompare(b.type) * flip
    return ((a.value ?? -1) - (b.value ?? -1)) * flip
  })
  const max = Math.max(...rows.map(r => r.value ?? 0), 1)
  const arrow = column => (key === column ? `<span class="arrow">${dir === "asc" ? "▲" : "▼"}</span>` : "")

  host.innerHTML = `
    <div class="table-wrap">
      <table class="data">
        <thead>
          <tr>
            <th class="sortable" data-sort="name">Locality ${arrow("name")}</th>
            <th class="sortable" data-sort="type">Type ${arrow("type")}</th>
            <th class="sortable" data-sort="price" style="min-width:190px">Avg / sqft ${arrow("price")}</th>
            <th>Highlights</th>
          </tr>
        </thead>
        <tbody>
          ${sorted.map(r => `
            <tr>
              <td style="font-weight:550">${escapeHtml(r.name)}</td>
              <td><span class="type-tag">${escapeHtml(r.type)}</span></td>
              <td>
                <div class="loc-bar-cell">
                  <span class="loc-bar"><i style="width:${r.value === null ? 0 : Math.max(3, (r.value / max) * 100)}%"></i></span>
                  <span class="tnum" style="font-weight:600;min-width:64px;text-align:right">${escapeHtml(r.avg_price_per_sqft)}</span>
                </div>
              </td>
              <td class="muted">${escapeHtml(r.highlights || "—")}</td>
            </tr>`).join("")}
        </tbody>
      </table>
    </div>`

  $$("th.sortable", host).forEach(th => th.addEventListener("click", () => {
    const column = th.dataset.sort
    state.localitySort = {
      key: column,
      dir: state.localitySort.key === column && state.localitySort.dir === "desc" ? "asc" : "desc"
    }
    renderLocalities(rows, unit)
  }))
}

/* ---------- report actions ---------- */

function download(format) {
  const url = `/api/export?location=${encodeURIComponent(state.meta.location)}&format=${format}`
  const link = el("a", { href: url, download: "" })
  document.body.append(link)
  link.click()
  link.remove()
  toast(`Downloading ${format.toUpperCase()}…`, "ok")
}

function wireReportActions() {
  const actions = {
    copy: async () => {
      try {
        const response = await fetch(`/api/export?location=${encodeURIComponent(state.meta.location)}&format=md`)
        const text = await response.text()
        toast(await copyText(text) ? "Markdown copied to clipboard" : "Could not access the clipboard", "ok")
      } catch {
        toast("Copy failed", "error")
      }
    },
    md: () => download("md"),
    csv: () => download("csv"),
    json: () => download("json"),
    print: () => window.print(),
    compare: () => openCompare(state.meta.location),
    refresh: () => runReport(state.meta.location, { fresh: true })
  }

  $$("#report [data-act]").forEach(button => {
    button.addEventListener("click", () => actions[button.dataset.act]?.())
  })

  $$("#report [data-toggle]").forEach(group => {
    $$("button", group).forEach(button => button.addEventListener("click", () => {
      const which = group.dataset.toggle
      if (which === "trend") state.trendView = button.dataset.mode
      else state.localityView = button.dataset.mode
      renderReport()
    }))
  })
}

/* ---------- compare ---------- */

function openCompare(seed) {
  setView("compare")
  renderCompareShell(seed)
}

function renderCompareShell(seed = "") {
  $("#compare").innerHTML = `
    <header class="report-head">
      <span class="eyebrow">Side by side</span>
      <h1 class="place display">Compare two markets</h1>
      <p class="prose" style="max-width:60ch">Each column is a full report — cached ones come back instantly, fresh ones take a few seconds each.</p>
    </header>

    <form class="card compare-form" id="compare-form">
      <div class="col">
        <label class="field-label" for="cmp-a">First location</label>
        <input class="field" id="cmp-a" placeholder="Mumbai" maxlength="120" value="${escapeHtml(seed)}">
      </div>
      <div class="col">
        <label class="field-label" for="cmp-b">Second location</label>
        <input class="field" id="cmp-b" placeholder="Bengaluru" maxlength="120">
      </div>
      <div class="col">
        <label class="field-label" for="cmp-c">Third <span class="dim">(optional)</span></label>
        <input class="field" id="cmp-c" placeholder="Hyderabad" maxlength="120">
      </div>
      <button class="btn btn-primary" type="submit" id="cmp-run">${icon("scale")} Compare</button>
    </form>

    <div id="compare-out"></div>`

  $("#compare-form").addEventListener("submit", async event => {
    event.preventDefault()
    const locations = ["cmp-a", "cmp-b", "cmp-c"].map(id => $(`#${id}`).value.trim()).filter(Boolean)

    if (locations.length < 2) return toast("Give at least two locations", "warn")

    const button = $("#cmp-run")
    button.disabled = true
    button.innerHTML = '<span class="spinner"></span> Working…'
    $("#compare-out").innerHTML = `
      <div class="card"><div class="card-body">
        <div class="skeleton" style="height:22px;width:40%"></div>
        <div class="skeleton" style="height:220px;margin-top:14px"></div>
      </div></div>`

    try {
      const payload = await api("/api/compare", { method: "POST", body: { locations } })
      renderCompareTable(payload.results)
      loadHistory()
    } catch (error) {
      $("#compare-out").innerHTML = `<div class="card"><div class="empty">${escapeHtml(error.message)}</div></div>`
    } finally {
      button.disabled = false
      button.innerHTML = `${icon("scale")} Compare`
    }
  })
}

function renderCompareTable(results) {
  const ok = results.filter(r => r.success)

  if (ok.length < 2) {
    const failed = results.filter(r => !r.success)
    $("#compare-out").innerHTML = `
      <div class="card"><div class="empty">
        Could not build enough reports to compare.
        ${failed.map(f => `<div style="margin-top:8px" class="mono">${escapeHtml(f.location)}: ${escapeHtml(f.error)}</div>`).join("")}
      </div></div>`
    return
  }

  // "better" is direction-aware: cheaper entry price is good, higher yield is good
  const metrics = [
    { label: "Market type", get: r => r.report.overview.market_type },
    { label: "Avg price / sqft", hint: "lower is cheaper entry", get: r => r.report.property_prices.buy.average_per_sqft, num: r => parseFirstNumber(r.report.property_prices.buy.average_per_sqft), best: "min" },
    { label: "Buy range", get: r => `${r.report.property_prices.buy.range.low} – ${r.report.property_prices.buy.range.high}` },
    { label: "Rent, 2 BHK", get: r => r.report.property_prices.rent["2bhk"] },
    { label: "1-year change", hint: "higher is stronger", get: r => r.report.price_trends["1_year"], num: r => parsePercent(r.report.price_trends["1_year"]), best: "max" },
    { label: "3-year change", get: r => r.report.price_trends["3_year"], num: r => parsePercent(r.report.price_trends["3_year"]), best: "max" },
    { label: "Direction", get: r => r.report.price_trends.direction },
    { label: "Rental yield", hint: "higher is better", get: r => r.report.investment_insights.rental_yield, num: r => parsePercent(r.report.investment_insights.rental_yield), best: "max" },
    { label: "ROI potential", get: r => r.report.investment_insights.roi_potential },
    { label: "Top locality", get: r => r.report.popular_localities[0]?.name || "—" },
    { label: "Hot zones", get: r => r.report.investment_insights.hot_zones.join(", ") || "—" },
    { label: "Key risk", get: r => r.report.investment_insights.risks[0] || "—" },
    { label: "Summary", get: r => r.report.summary }
  ]

  const bestIndex = metric => {
    if (!metric.best || !metric.num) return -1
    const values = ok.map(metric.num)
    const usable = values.filter(v => v !== null && Number.isFinite(v))
    if (usable.length < 2) return -1
    const target = metric.best === "min" ? Math.min(...usable) : Math.max(...usable)
    return values.findIndex(v => v === target)
  }

  $("#compare-out").innerHTML = `
    <div class="card">
      <div class="table-wrap">
        <table class="data compare-table">
          <thead>
            <tr>
              <th>Metric</th>
              ${ok.map(r => `<th class="col-head">${escapeHtml(r.meta.place || r.location)}</th>`).join("")}
            </tr>
          </thead>
          <tbody>
            ${metrics.map(metric => {
              const winner = bestIndex(metric)
              return `<tr>
                <td>${escapeHtml(metric.label)}${metric.hint ? `<div class="dim" style="font-size:11px;font-weight:400">${escapeHtml(metric.hint)}</div>` : ""}</td>
                ${ok.map((r, i) => `<td class="${i === winner ? "best" : ""}">${escapeHtml(metric.get(r))}</td>`).join("")}
              </tr>`
            }).join("")}
          </tbody>
        </table>
      </div>
      <div class="card-body" style="border-top:1px solid var(--border);display:flex;gap:8px;flex-wrap:wrap">
        ${ok.map(r => `<button class="btn btn-sm" data-open="${escapeHtml(r.location)}">Open ${escapeHtml(r.meta.place || r.location)} report ${icon("chevron")}</button>`).join("")}
      </div>
    </div>
    ${results.filter(r => !r.success).map(f => `
      <div class="card" style="margin-top:14px;border-color:var(--critical)">
        <div class="card-body"><strong>${escapeHtml(f.location)}</strong> failed — <span class="mono">${escapeHtml(f.error)}</span></div>
      </div>`).join("")}`

  $$("#compare-out [data-open]").forEach(button => {
    button.addEventListener("click", () => runReport(button.dataset.open))
  })
}

/* ---------- history drawer ---------- */

let historyCache = []

async function loadHistory() {
  try {
    const payload = await api("/api/history?limit=30")
    historyCache = payload.history
  } catch {
    historyCache = []
  }
}

function openDrawer() {
  const backdrop = el("div", { class: "drawer-backdrop" })
  const drawer = el("aside", { class: "drawer", role: "dialog", "aria-label": "Recent searches" })

  drawer.innerHTML = `
    <div class="drawer-head">
      <h3>Recent searches</h3>
      <button class="btn btn-ghost btn-icon" data-close aria-label="Close">${icon("x")}</button>
    </div>
    <div class="drawer-body">
      ${historyCache.length ? historyCache.map(h => `
        <button class="history-item" data-loc="${escapeHtml(h.location)}">
          <span class="ring">${icon("pin")}</span>
          <span class="txt">
            <span class="name">${escapeHtml(h.place || h.location)}</span>
            <span class="when">${escapeHtml(timeAgo(h.at))}${h.cached ? " · from cache" : ""}</span>
          </span>
          ${icon("chevron", 15)}
        </button>`).join("") : '<div class="empty">Nothing yet. Your searches will show up here.</div>'}
    </div>`

  const close = () => {
    backdrop.remove()
    drawer.remove()
    document.removeEventListener("keydown", onKey)
  }
  const onKey = event => event.key === "Escape" && close()

  backdrop.addEventListener("click", close)
  $("[data-close]", drawer).addEventListener("click", close)
  $$("[data-loc]", drawer).forEach(button => button.addEventListener("click", () => {
    close()
    runReport(button.dataset.loc)
  }))
  document.addEventListener("keydown", onKey)

  document.body.append(backdrop, drawer)
}

/* ---------- search inputs + typeahead ---------- */

function wireSearch(input, box, submit) {
  let items = []
  let cursor = -1

  const close = () => {
    box.classList.add("hidden")
    items = []
    cursor = -1
  }

  const paint = () => {
    if (!items.length) return close()
    box.classList.remove("hidden")
    box.innerHTML = items.map((city, i) => `
      <button type="button" data-i="${i}" class="${i === cursor ? "active" : ""}" role="option">
        ${icon("pin")}<span>${escapeHtml(city)}</span>
      </button>`).join("")

    $$("button", box).forEach(button => button.addEventListener("mousedown", event => {
      event.preventDefault()
      input.value = items[Number(button.dataset.i)]
      close()
      submit(input.value)
    }))
  }

  const lookup = debounce(async value => {
    if (value.length < 2 || /^-?\d/.test(value)) return close()
    try {
      const payload = await api(`/api/suggest?q=${encodeURIComponent(value)}`)
      items = payload.suggestions
      cursor = -1
      paint()
    } catch {
      close()
    }
  }, 140)

  input.addEventListener("input", () => lookup(input.value.trim()))
  input.addEventListener("blur", () => setTimeout(close, 120))

  input.addEventListener("keydown", event => {
    if (box.classList.contains("hidden")) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      cursor = (cursor + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length
      paint()
    } else if (event.key === "Enter" && cursor >= 0) {
      event.preventDefault()
      input.value = items[cursor]
      close()
      submit(input.value)
    } else if (event.key === "Escape") {
      close()
    }
  })

  input.form?.addEventListener("submit", event => {
    event.preventDefault()
    close()
    submit(input.value)
  })
}

/* ---------- health pill ---------- */

async function loadHealth() {
  const pill = $("#health-pill")
  try {
    const health = await api("/api/health")
    const ok = health.apiKeyConfigured
    pill.className = `badge hide-sm ${ok ? "badge-good" : "badge-warn"}`
    pill.innerHTML = `<i class="dot"></i><span>${ok ? escapeHtml(health.model) : "no API key"}</span>`
    pill.title = ok
      ? `Model ${health.model} · cache ${health.cacheTtlMinutes}m · ${health.rateLimitPerMinute} req/min`
      : "AI_API_KEY is not set on the server"
  } catch {
    pill.className = "badge hide-sm badge-bad"
    pill.innerHTML = '<i class="dot"></i><span>offline</span>'
  }
}

/* ---------- boot ---------- */

function boot() {
  $(".brand-mark").innerHTML = icon("building")
  $("#search-icon").innerHTML = icon("search")
  $("#compact-icon").innerHTML = icon("search")
  $("#geo-btn").innerHTML = icon("crosshair")
  $("#history-btn").innerHTML = icon("history")
  $("#error-icon").innerHTML = icon("alert")
  $("#f1").innerHTML = icon("pin")
  $("#f2").innerHTML = icon("zap")
  $("#f3").innerHTML = icon("download")

  initTheme($("#theme-btn"))
  renderStages()

  wireSearch($("#search-input"), $("#suggestions"), value => runReport(value))
  wireSearch($("#compact-input"), $("#compact-suggestions"), value => runReport(value))

  $$("[data-example]").forEach(chip => chip.addEventListener("click", () => {
    runReport(chip.dataset.example)
  }))

  $("#geo-btn").addEventListener("click", () => {
    if (!navigator.geolocation) return toast("This browser has no geolocation support", "warn")
    toast("Getting your location…")
    navigator.geolocation.getCurrentPosition(
      position => {
        const { latitude, longitude } = position.coords
        runReport(`${latitude.toFixed(4)}, ${longitude.toFixed(4)}`)
      },
      () => toast("Location permission denied", "error"),
      { timeout: 10000 }
    )
  })

  $("#history-btn").addEventListener("click", openDrawer)
  $("#error-retry").addEventListener("click", () => runReport(state.lastLocation, { fresh: true }))
  $("#error-back").addEventListener("click", () => setView("hero"))

  $$("[data-view-tab]").forEach(tab => tab.addEventListener("click", () => {
    if (tab.dataset.viewTab === "compare") openCompare(state.meta?.location || "")
    else setView(state.report ? "report" : "hero")
  }))

  // "/" focuses the search box the way a search-first app should
  document.addEventListener("keydown", event => {
    const typing = /input|textarea/i.test(document.activeElement?.tagName || "")
    if (event.key === "/" && !typing) {
      event.preventDefault()
      ;(state.view === "hero" ? $("#search-input") : $("#compact-input")).focus()
    }
  })

  loadHealth()
  loadHistory()

  // ?location= makes a report shareable, ?view=compare deep-links the compare tab
  const params = new URLSearchParams(window.location.search)
  const seed = params.get("location")
  if (params.get("view") === "compare") openCompare(seed || "")
  else if (seed) runReport(seed)
}

boot()
