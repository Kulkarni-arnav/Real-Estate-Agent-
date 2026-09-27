/* ---------------------------------------------------------------------------
   charts.js — small hand-rolled SVG charts. No library, no CDN.

   House rules baked in here:
     · one series → one colour (slot 1). Colour never encodes magnitude.
     · thin marks, 4px rounded data-ends anchored to the baseline,
       2px surface gap between adjacent fills.
     · solid hairline grid/axes one shade off the surface, never dashed.
     · a hover tooltip on every plot, and selective direct labels only.
     · text always wears an ink token, never the series colour.
     · single y scale — there is no dual-axis option on purpose.
--------------------------------------------------------------------------- */

const CHART_GAP = 2 // surface gap between adjacent fills

const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

// re-renders on container resize and on theme change so colours stay correct
function mount(container, render) {
  if (!container) return

  let lastWidth = 0

  const draw = () => {
    const width = container.clientWidth
    if (width < 40) return
    lastWidth = width
    container.innerHTML = ""
    const tip = document.createElement("div")
    tip.className = "chart-tip"
    container.append(tip)
    render(container, width, tip)
  }

  container.classList.add("chart")
  if (container._chartCleanup) container._chartCleanup()

  // width only — drawing changes the container's height, so reacting to that
  // would put us in an endless redraw loop
  const observer = new ResizeObserver(debounce(() => {
    if (container.clientWidth !== lastWidth) draw()
  }, 80))
  observer.observe(container)
  const onTheme = () => draw()
  document.addEventListener("themechange", onTheme)

  container._chartCleanup = () => {
    observer.disconnect()
    document.removeEventListener("themechange", onTheme)
  }

  draw()
}

// rounded on the far end only — the data-end — so the mark stays anchored to the baseline
function barPath(x, y, w, h, r, horizontal = false) {
  const radius = Math.max(0, Math.min(r, horizontal ? w : h, (horizontal ? h : w) / 2))
  if (horizontal) {
    const right = x + w
    return `M${x},${y}H${right - radius}Q${right},${y} ${right},${y + radius}V${y + h - radius}Q${right},${y + h} ${right - radius},${y + h}H${x}Z`
  }
  const bottom = y + h
  return `M${x},${bottom}V${y + radius}Q${x},${y} ${x + radius},${y}H${x + w - radius}Q${x + w},${y} ${x + w},${y + radius}V${bottom}Z`
}

function tipShow(tip, x, y, html) {
  tip.innerHTML = html
  tip.style.left = `${x}px`
  tip.style.top = `${y - 10}px`
  tip.classList.add("show")
}

const tipHide = tip => tip.classList.remove("show")

/* ---------- vertical bars: one series, direct labels, no y axis ---------- */

function barChart(container, { data, unit = "", height = 190, formatValue }) {
  mount(container, (host, width, tip) => {
    const pad = { top: 30, right: 4, bottom: 28, left: 4 }
    const plotW = width - pad.left - pad.right
    const plotH = height - pad.top - pad.bottom
    const max = Math.max(...data.map(d => d.value), 0) || 1
    const slot = data.length ? plotW / data.length : plotW
    const barW = Math.max(10, Math.min(72, slot - 18))
    const fmt = formatValue || (v => compactNumber(v, unit))

    const bars = data.map((d, i) => {
      const h = Math.max(2, (d.value / max) * plotH)
      const x = pad.left + slot * i + (slot - barW) / 2
      const y = pad.top + plotH - h
      return { ...d, x, y, w: barW, h, cx: x + barW / 2 }
    })

    host.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Bar chart">
        <g class="chart-axis"><line x1="${pad.left}" y1="${pad.top + plotH}" x2="${width - pad.right}" y2="${pad.top + plotH}"/></g>
        <g>
          ${bars.map((b, i) => `
            <path class="chart-mark" data-i="${i}" d="${barPath(b.x, b.y, b.w, b.h, 4)}" fill="var(--series-1)"/>
            <text class="chart-value" x="${b.cx}" y="${b.y - 9}" text-anchor="middle">${escapeHtml(b.display ?? fmt(b.value))}</text>
            <text class="chart-label" x="${b.cx}" y="${pad.top + plotH + 17}" text-anchor="middle">${escapeHtml(b.label)}</text>
          `).join("")}
        </g>
        <g>
          ${bars.map((b, i) => `<rect data-hit="${i}" x="${b.x - CHART_GAP}" y="${pad.top}" width="${b.w + CHART_GAP * 2}" height="${plotH}" fill="transparent"/>`).join("")}
        </g>
      </svg>`

    const marks = [...host.querySelectorAll("[data-i]")]
    host.querySelectorAll("[data-hit]").forEach(hit => {
      const index = Number(hit.dataset.hit)
      hit.addEventListener("pointerenter", () => {
        host.classList.add("hovering")
        marks.forEach(m => m.classList.toggle("is-active", Number(m.dataset.i) === index))
        const b = bars[index]
        tipShow(tip, b.cx, b.y, `<div class="tip-label">${escapeHtml(b.label)}</div><div class="tip-value">${escapeHtml(b.tip ?? b.display ?? fmt(b.value))}</div>`)
      })
      hit.addEventListener("pointerleave", () => {
        host.classList.remove("hovering")
        marks.forEach(m => m.classList.remove("is-active"))
        tipHide(tip)
      })
    })
  })
}

/* ---------- horizontal bars: good for ranked lists with long labels ---------- */

function hBarChart(container, { data, unit = "", rowHeight = 34, formatValue }) {
  mount(container, (host, width, tip) => {
    const labelW = Math.min(150, Math.max(70, ...data.map(d => d.label.length * 7.1)))
    const valueW = 66
    const plotW = Math.max(40, width - labelW - valueW - 10)
    const height = data.length * rowHeight + 6
    const max = Math.max(...data.map(d => d.value), 0) || 1
    const fmt = formatValue || (v => compactNumber(v, unit))
    const barH = Math.min(14, rowHeight - 16)

    const rows = data.map((d, i) => {
      const w = Math.max(2, (d.value / max) * plotW)
      const y = i * rowHeight + (rowHeight - barH) / 2 + 3
      return { ...d, y, w, barH }
    })

    host.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Ranked bar chart">
        <g class="chart-axis"><line x1="${labelW}" y1="2" x2="${labelW}" y2="${height - 4}"/></g>
        <g>
          ${rows.map((r, i) => `
            <text class="chart-label" x="${labelW - 10}" y="${r.y + r.barH / 2 + 4}" text-anchor="end">${escapeHtml(r.label.length > 21 ? `${r.label.slice(0, 20)}…` : r.label)}</text>
            <path class="chart-mark" data-i="${i}" d="${barPath(labelW + 1, r.y, r.w, r.barH, 4, true)}" fill="var(--series-1)"/>
            <text class="chart-value" x="${labelW + r.w + 9}" y="${r.y + r.barH / 2 + 4}">${escapeHtml(r.display ?? fmt(r.value))}</text>
          `).join("")}
        </g>
        <g>
          ${rows.map((r, i) => `<rect data-hit="${i}" x="0" y="${i * rowHeight}" width="${width}" height="${rowHeight - CHART_GAP}" fill="transparent"/>`).join("")}
        </g>
      </svg>`

    const marks = [...host.querySelectorAll("[data-i]")]
    host.querySelectorAll("[data-hit]").forEach(hit => {
      const index = Number(hit.dataset.hit)
      hit.addEventListener("pointerenter", () => {
        host.classList.add("hovering")
        marks.forEach(m => m.classList.toggle("is-active", Number(m.dataset.i) === index))
        const r = rows[index]
        tipShow(tip, Math.min(width - 60, labelW + r.w), r.y, `<div class="tip-label">${escapeHtml(r.label)}</div><div class="tip-value">${escapeHtml(r.tip ?? r.display ?? fmt(r.value))}</div>`)
      })
      hit.addEventListener("pointerleave", () => {
        host.classList.remove("hovering")
        marks.forEach(m => m.classList.remove("is-active"))
        tipHide(tip)
      })
    })
  })
}

/* ---------- line: crosshair + tooltip, endpoint direct label ---------- */

function lineChart(container, { data, height = 216, yLabel = "", formatValue, formatTip }) {
  mount(container, (host, width, tip) => {
    const pad = { top: 26, right: 52, bottom: 28, left: 44 }
    const plotW = width - pad.left - pad.right
    const plotH = height - pad.top - pad.bottom
    const values = data.map(d => d.value)
    const rawMin = Math.min(...values)
    const rawMax = Math.max(...values)
    const span = rawMax - rawMin || Math.abs(rawMax) * 0.1 || 1
    const min = rawMin - span * 0.25
    const max = rawMax + span * 0.25
    const fmt = formatValue || (v => compactNumber(v))

    const x = i => pad.left + (data.length === 1 ? plotW / 2 : (plotW * i) / (data.length - 1))
    const y = value => pad.top + plotH - ((value - min) / (max - min)) * plotH

    const ticks = [min, (min + max) / 2, max]
    const points = data.map((d, i) => ({ ...d, px: x(i), py: y(d.value) }))
    const line = points.map((p, i) => `${i ? "L" : "M"}${p.px.toFixed(1)},${p.py.toFixed(1)}`).join("")
    const area = `${line}L${points.at(-1).px.toFixed(1)},${pad.top + plotH}L${points[0].px.toFixed(1)},${pad.top + plotH}Z`
    const last = points.at(-1)

    host.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Line chart">
        <defs>
          <linearGradient id="lc-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--series-1)" stop-opacity="0.20"/>
            <stop offset="100%" stop-color="var(--series-1)" stop-opacity="0.01"/>
          </linearGradient>
        </defs>
        <g class="chart-grid">
          ${ticks.map(t => `<line x1="${pad.left}" y1="${y(t).toFixed(1)}" x2="${width - pad.right}" y2="${y(t).toFixed(1)}"/>`).join("")}
        </g>
        <g>
          ${ticks.map(t => `<text class="chart-label" x="${pad.left - 9}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end">${escapeHtml(fmt(t))}</text>`).join("")}
        </g>
        ${yLabel ? `<text class="chart-label" x="${pad.left - 9}" y="${pad.top - 12}" text-anchor="end">${escapeHtml(yLabel)}</text>` : ""}
        <path d="${area}" fill="url(#lc-fill)"/>
        <path d="${line}" fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <g>
          ${points.map(p => `<circle cx="${p.px.toFixed(1)}" cy="${p.py.toFixed(1)}" r="4" fill="var(--series-1)" stroke="var(--viz-surface)" stroke-width="2"/>`).join("")}
        </g>
        <text class="chart-value" x="${(last.px + 11).toFixed(1)}" y="${(last.py + 4).toFixed(1)}">${escapeHtml(last.display ?? fmt(last.value))}</text>
        <g>
          ${points.map(p => `<text class="chart-label" x="${p.px.toFixed(1)}" y="${pad.top + plotH + 18}" text-anchor="middle">${escapeHtml(p.label)}</text>`).join("")}
        </g>
        <line class="crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" stroke="var(--axis)" stroke-width="1" opacity="0"/>
        <circle class="focus" r="6" fill="var(--series-1)" stroke="var(--viz-surface)" stroke-width="2" opacity="0"/>
        <rect class="capture" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent"/>
      </svg>`

    const svg = host.querySelector("svg")
    const crosshair = host.querySelector(".crosshair")
    const focus = host.querySelector(".focus")
    const capture = host.querySelector(".capture")

    const move = event => {
      const box = svg.getBoundingClientRect()
      const scale = width / box.width
      const localX = (event.clientX - box.left) * scale
      let nearest = 0
      points.forEach((p, i) => {
        if (Math.abs(p.px - localX) < Math.abs(points[nearest].px - localX)) nearest = i
      })
      const p = points[nearest]
      crosshair.setAttribute("x1", p.px)
      crosshair.setAttribute("x2", p.px)
      crosshair.setAttribute("opacity", "1")
      focus.setAttribute("cx", p.px)
      focus.setAttribute("cy", p.py)
      focus.setAttribute("opacity", "1")
      tipShow(tip, (p.px / scale), (p.py / scale),
        `<div class="tip-label">${escapeHtml(p.label)}</div><div class="tip-value">${escapeHtml(formatTip ? formatTip(p) : (p.display ?? fmt(p.value)))}</div>`)
    }

    capture.addEventListener("pointermove", move)
    capture.addEventListener("pointerenter", move)
    capture.addEventListener("pointerleave", () => {
      crosshair.setAttribute("opacity", "0")
      focus.setAttribute("opacity", "0")
      tipHide(tip)
    })
  })
}

/* ---------- stacked bars: used by the admin traffic chart ---------- */

function stackedBars(container, { data, series, height = 200, formatLabel }) {
  mount(container, (host, width, tip) => {
    const pad = { top: 18, right: 6, bottom: 26, left: 30 }
    const plotW = width - pad.left - pad.right
    const plotH = height - pad.top - pad.bottom
    const totals = data.map(d => series.reduce((sum, s) => sum + (d[s.key] || 0), 0))
    const max = Math.max(...totals, 1)
    const slot = plotW / Math.max(1, data.length)
    const barW = Math.max(3, Math.min(26, slot - 4))

    // a nice round top tick keeps the axis honest without a full tick generator
    const niceMax = max <= 4 ? 4 : Math.ceil(max / 4) * 4
    const y = value => pad.top + plotH - (value / niceMax) * plotH

    const cols = data.map((d, i) => {
      const x = pad.left + slot * i + (slot - barW) / 2
      let cursor = 0
      const segments = series.map(s => {
        const value = d[s.key] || 0
        const raw = (value / niceMax) * plotH
        const seg = { key: s.key, color: s.color, label: s.label, value, h: Math.max(value ? 2 : 0, raw), y: 0 }
        cursor += raw
        seg.y = pad.top + plotH - cursor
        return seg
      }).filter(s => s.value > 0)
      return { x, segments, total: totals[i], at: d.at, cx: x + barW / 2 }
    })

    host.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Stacked bar chart">
        <g class="chart-grid">
          ${[0, 0.5, 1].map(f => `<line x1="${pad.left}" y1="${y(niceMax * f)}" x2="${width - pad.right}" y2="${y(niceMax * f)}"/>`).join("")}
        </g>
        <g>
          ${[0, 0.5, 1].map(f => `<text class="chart-label" x="${pad.left - 8}" y="${y(niceMax * f) + 4}" text-anchor="end">${niceMax * f}</text>`).join("")}
        </g>
        <g>
          ${cols.map((c, i) => c.segments.map((s, si) => {
            // last segment in the stack carries the rounded data-end; 2px gap between fills
            const isTop = si === c.segments.length - 1
            const gap = si === 0 ? 0 : CHART_GAP
            return `<path class="chart-mark" data-i="${i}" d="${barPath(c.x, s.y + gap, barW, Math.max(1, s.h - gap), isTop ? 3 : 0)}" fill="${s.color}"/>`
          }).join("")).join("")}
        </g>
        <g>
          ${cols.map((c, i) => (i % 4 === 0
            ? `<text class="chart-label" x="${c.cx}" y="${pad.top + plotH + 17}" text-anchor="middle">${escapeHtml(formatLabel ? formatLabel(c.at) : "")}</text>`
            : "")).join("")}
        </g>
        <g>
          ${cols.map((c, i) => `<rect data-hit="${i}" x="${c.x - 2}" y="${pad.top}" width="${barW + 4}" height="${plotH}" fill="transparent"/>`).join("")}
        </g>
      </svg>`

    const marks = [...host.querySelectorAll("[data-i]")]
    host.querySelectorAll("[data-hit]").forEach(hit => {
      const index = Number(hit.dataset.hit)
      hit.addEventListener("pointerenter", () => {
        host.classList.add("hovering")
        marks.forEach(m => m.classList.toggle("is-active", Number(m.dataset.i) === index))
        const c = cols[index]
        const rows = series
          .map(s => ({ s, value: data[index][s.key] || 0 }))
          .filter(r => r.value > 0)
          .map(r => `<div class="tip-value" style="display:flex;gap:6px;align-items:center"><i style="width:8px;height:8px;border-radius:2px;background:${r.s.color};display:inline-block"></i>${escapeHtml(r.s.label)}: ${r.value}</div>`)
          .join("")
        tipShow(tip, c.cx, y(c.total), `<div class="tip-label">${escapeHtml(formatLabel ? formatLabel(c.at) : "")}</div>${rows || '<div class="tip-value">no traffic</div>'}`)
      })
      hit.addEventListener("pointerleave", () => {
        host.classList.remove("hovering")
        marks.forEach(m => m.classList.remove("is-active"))
        tipHide(tip)
      })
    })
  })
}

// legend markup — always rendered for two or more series
function legend(items) {
  return `<div class="legend">${items.map(i => `
    <span class="legend-item"><i class="legend-swatch" style="background:${i.color}"></i>${escapeHtml(i.label)}</span>
  `).join("")}</div>`
}
