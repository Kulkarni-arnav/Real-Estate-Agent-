const fs = require("fs")
const path = require("path")
const config = require("./config")

const STORE_FILE = path.join(config.DATA_DIR, "store.json")
const MAX_LOG = 2000

let state = {
    requests: [], // newest first
    totals: { requests: 0, cacheHits: 0, errors: 0, tokens: 0 },
    startedAt: Date.now()
}

let writeTimer = null

function load() {
    try {
        const raw = JSON.parse(fs.readFileSync(STORE_FILE, "utf8"))
        state = {
            requests: Array.isArray(raw.requests) ? raw.requests.slice(0, MAX_LOG) : [],
            totals: { requests: 0, cacheHits: 0, errors: 0, tokens: 0, ...(raw.totals || {}) },
            startedAt: raw.startedAt || Date.now()
        }
    } catch {
        // first run — nothing to load
    }
}

// batched write so a burst of requests doesn't hammer the disk
function persist() {
    if (writeTimer) return
    writeTimer = setTimeout(() => {
        writeTimer = null
        try {
            fs.mkdirSync(config.DATA_DIR, { recursive: true })
            fs.writeFileSync(STORE_FILE, JSON.stringify(state))
        } catch (err) {
            console.log("could not persist store:", err.message)
        }
    }, 400)
    writeTimer.unref?.()
}

function recordRequest(entry) {
    const row = {
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        at: Date.now(),
        location: entry.location || "",
        place: entry.place || entry.location || "",
        status: entry.status || "ok",
        cached: !!entry.cached,
        durationMs: entry.durationMs || 0,
        model: entry.model || null,
        tokens: entry.tokens || 0,
        error: entry.error || null,
        ip: entry.ip || null
    }

    state.requests.unshift(row)
    if (state.requests.length > MAX_LOG) state.requests.length = MAX_LOG

    state.totals.requests += 1
    if (row.cached) state.totals.cacheHits += 1
    if (row.status === "error") state.totals.errors += 1
    state.totals.tokens += row.tokens

    persist()
    return row
}

function log({ limit = 100, status, q } = {}) {
    let rows = state.requests
    if (status && status !== "all") rows = rows.filter(r => r.status === status)
    if (q) {
        const needle = q.toLowerCase()
        rows = rows.filter(r => r.location.toLowerCase().includes(needle) || r.place.toLowerCase().includes(needle))
    }
    return rows.slice(0, limit)
}

// recent distinct locations that actually produced a report
function history(limit) {
    const cap = limit || Math.min(config.get().historyLimit, 50)
    const seen = new Set()
    const out = []

    for (const row of state.requests) {
        if (row.status === "error") continue
        const key = row.location.trim().toLowerCase()
        if (!key || seen.has(key)) continue
        seen.add(key)
        out.push({ location: row.location, place: row.place, at: row.at, cached: row.cached })
        if (out.length >= cap) break
    }
    return out
}

// hourly buckets for the last 24h, oldest → newest
function timeseries(hours = 24) {
    const now = Date.now()
    const hourMs = 60 * 60 * 1000
    const start = Math.floor(now / hourMs) * hourMs - (hours - 1) * hourMs

    const buckets = Array.from({ length: hours }, (_, i) => ({
        at: start + i * hourMs,
        live: 0,
        cached: 0,
        errors: 0
    }))

    for (const row of state.requests) {
        if (row.at < start) break // list is newest first, so we can stop
        const index = Math.floor((row.at - start) / hourMs)
        if (index < 0 || index >= hours) continue
        if (row.status === "error") buckets[index].errors += 1
        else if (row.cached) buckets[index].cached += 1
        else buckets[index].live += 1
    }
    return buckets
}

function topLocations(limit = 8) {
    const counts = new Map()
    for (const row of state.requests) {
        const key = row.place || row.location
        if (!key) continue
        counts.set(key, (counts.get(key) || 0) + 1)
    }
    return [...counts.entries()]
        .map(([place, count]) => ({ place, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, limit)
}

function stats() {
    const totals = state.totals
    const live = state.requests.filter(r => r.status === "ok" && !r.cached)
    const avgLatency = live.length
        ? Math.round(live.reduce((sum, r) => sum + r.durationMs, 0) / live.length)
        : 0

    const p95Latency = (() => {
        if (!live.length) return 0
        const sorted = live.map(r => r.durationMs).sort((a, b) => a - b)
        return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
    })()

    return {
        totals,
        cacheHitRate: totals.requests ? totals.cacheHits / totals.requests : 0,
        errorRate: totals.requests ? totals.errors / totals.requests : 0,
        avgLatency,
        p95Latency,
        uptimeMs: Date.now() - state.startedAt,
        startedAt: state.startedAt,
        logSize: state.requests.length
    }
}

function clearLog() {
    state.requests = []
    state.totals = { requests: 0, cacheHits: 0, errors: 0, tokens: 0 }
    state.startedAt = Date.now()
    persist()
}

load()

module.exports = { recordRequest, log, history, timeseries, topLocations, stats, clearLog }
