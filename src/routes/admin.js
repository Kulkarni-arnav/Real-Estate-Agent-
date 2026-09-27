const express = require("express")
const cache = require("../cache")
const store = require("../store")
const config = require("../config")
const { generateReport } = require("../agent")

const router = express.Router()

const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "admin"

if (!process.env.ADMIN_TOKEN) {
    console.log('⚠  ADMIN_TOKEN not set — admin panel is using the default token "admin". Set it in .env before deploying.')
}

// constant time-ish compare so the token can't be guessed byte by byte from timing
function tokenMatches(supplied) {
    const a = String(supplied || "")
    if (a.length !== ADMIN_TOKEN.length) return false
    let diff = 0
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ ADMIN_TOKEN.charCodeAt(i)
    return diff === 0
}

function requireAdmin(req, res, next) {
    const supplied = req.get("x-admin-token") || req.query.token
    if (!tokenMatches(supplied)) {
        return res.status(401).json({ success: false, error: "invalid admin token" })
    }
    next()
}

// POST /admin/login — the panel calls this once and then keeps the token in sessionStorage
router.post("/login", (req, res) => {
    if (!tokenMatches(req.body?.token)) {
        return res.status(401).json({ success: false, error: "invalid admin token" })
    }
    res.json({ success: true })
})

router.use(requireAdmin)

// GET /admin/overview — everything the dashboard needs in one round trip
router.get("/overview", (req, res) => {
    res.json({
        success: true,
        stats: store.stats(),
        cache: cache.summary(),
        config: config.get(),
        env: {
            apiKeyConfigured: !!process.env.AI_API_KEY,
            geocodingConfigured: !!process.env.GOOGLE_API_KEY,
            adminTokenIsDefault: !process.env.ADMIN_TOKEN,
            node: process.version,
            memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024)
        },
        timeseries: store.timeseries(24),
        topLocations: store.topLocations(8)
    })
})

router.get("/log", (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 100, 500)
    res.json({
        success: true,
        rows: store.log({ limit, status: req.query.status, q: req.query.q })
    })
})

router.delete("/log", (req, res) => {
    store.clearLog()
    res.json({ success: true })
})

router.get("/cache", (req, res) => {
    res.json({ success: true, entries: cache.listEntries(), summary: cache.summary() })
})

// DELETE /admin/cache — one key with ?key=, or the whole thing without it
router.delete("/cache", (req, res) => {
    if (req.query.key) {
        const removed = cache.invalidate(req.query.key)
        return res.json({ success: true, removed: removed ? 1 : 0 })
    }
    res.json({ success: true, removed: cache.clearAll() })
})

router.post("/cache/prune", (req, res) => {
    res.json({ success: true, removed: cache.prune() })
})

router.get("/config", (req, res) => {
    res.json({ success: true, config: config.get(), schema: config.SCHEMA, defaults: config.DEFAULTS })
})

router.patch("/config", (req, res) => {
    const result = config.update(req.body || {})
    if (!result.ok) return res.status(400).json({ success: false, errors: result.errors })
    res.json({ success: true, config: result.config })
})

router.post("/config/reset", (req, res) => {
    res.json({ success: true, config: config.reset() })
})

// POST /admin/warm — pre-generate reports so the first real visitor gets a cache hit
router.post("/warm", async (req, res) => {
    const raw = Array.isArray(req.body?.locations) ? req.body.locations : []
    const locations = raw
        .map(l => (typeof l === "string" ? l.trim() : ""))
        .filter(Boolean)
        .slice(0, 10)

    if (!locations.length) {
        return res.status(400).json({ success: false, error: "locations array is required" })
    }

    const results = []
    // sequential on purpose — warming ten cities in parallel is a fast way to hit the API quota
    for (const location of locations) {
        try {
            const { meta } = await generateReport(location, { ip: "admin-warm" })
            results.push({ location, success: true, cached: meta.cached, durationMs: meta.durationMs })
        } catch (error) {
            results.push({ location, success: false, error: error.message })
        }
    }

    res.json({ success: true, results })
})

module.exports = router
