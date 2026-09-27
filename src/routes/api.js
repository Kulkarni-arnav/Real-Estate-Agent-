const express = require("express")
const { generateReport } = require("../agent")
const { getFromCache } = require("../cache")
const store = require("../store")
const config = require("../config")
const rateLimit = require("../rateLimit")
const { toMarkdown, toCsv, slugify } = require("../exporters")
const { CITIES } = require("../cities")

const router = express.Router()

const clientIp = req => req.ip || req.socket.remoteAddress || "unknown"

function readLocation(value) {
    if (typeof value !== "string") return null
    const trimmed = value.trim()
    if (!trimmed || trimmed.length > 120) return null
    return trimmed
}

// POST /api/report — the normal one shot call
router.post("/report", rateLimit.middleware, async (req, res) => {
    const location = readLocation(req.body?.location)
    if (!location) {
        return res.status(400).json({ success: false, error: "location is required (1–120 characters)" })
    }

    try {
        const { report, meta } = await generateReport(location, {
            ip: clientIp(req),
            skipCache: req.body?.fresh === true
        })
        res.json({ success: true, meta, report })
    } catch (error) {
        console.log("Error generating report:", error.message)
        res.status(502).json({ success: false, error: error.message })
    }
})

// GET /api/report/stream — same pipeline, but streams each stage so the UI can show real progress
router.get("/report/stream", rateLimit.middleware, async (req, res) => {
    const location = readLocation(req.query.location)
    if (!location) {
        return res.status(400).json({ success: false, error: "location is required" })
    }

    res.set({
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no"
    })
    res.flushHeaders?.()

    let closed = false
    req.on("close", () => { closed = true })

    const send = (event, payload) => {
        if (closed) return
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
    }

    // keeps proxies from timing the connection out on a slow model call
    const heartbeat = setInterval(() => !closed && res.write(": ping\n\n"), 15000)

    try {
        const { report, meta } = await generateReport(location, {
            ip: clientIp(req),
            skipCache: req.query.fresh === "1",
            onStage: payload => send("stage", payload)
        })
        send("report", { success: true, meta, report })
    } catch (error) {
        console.log("Error generating report:", error.message)
        send("failed", { success: false, error: error.message })
    } finally {
        clearInterval(heartbeat)
        if (!closed) res.end()
    }
})

// POST /api/compare — two or three locations side by side
router.post("/compare", rateLimit.middleware, async (req, res) => {
    const raw = Array.isArray(req.body?.locations) ? req.body.locations : []
    const locations = raw.map(readLocation).filter(Boolean).slice(0, 3)

    if (locations.length < 2) {
        return res.status(400).json({ success: false, error: "give at least 2 valid locations" })
    }

    const results = await Promise.all(locations.map(async location => {
        try {
            const { report, meta } = await generateReport(location, { ip: clientIp(req) })
            return { location, success: true, meta, report }
        } catch (error) {
            return { location, success: false, error: error.message }
        }
    }))

    res.json({ success: results.some(r => r.success), results })
})

// GET /api/history — recent searches, used by the sidebar
router.get("/history", (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 20, 100)
    res.json({ success: true, history: store.history(limit) })
})

// GET /api/export?location=&format=json|md|csv
router.get("/export", async (req, res) => {
    const location = readLocation(req.query.location)
    const format = String(req.query.format || "json").toLowerCase()

    if (!location) return res.status(400).json({ success: false, error: "location is required" })
    if (!["json", "md", "csv"].includes(format)) {
        return res.status(400).json({ success: false, error: "format must be json, md or csv" })
    }

    try {
        // reuse the cached copy when we have one so exporting never costs an extra API call
        const cached = getFromCache(location)
        const { report, meta } = cached || await generateReport(location, { ip: clientIp(req) })
        const name = `${slugify(meta.place || location)}-market-report`

        if (format === "md") {
            res.set("Content-Type", "text/markdown; charset=utf-8")
            res.set("Content-Disposition", `attachment; filename="${name}.md"`)
            return res.send(toMarkdown(report, meta))
        }
        if (format === "csv") {
            res.set("Content-Type", "text/csv; charset=utf-8")
            res.set("Content-Disposition", `attachment; filename="${name}.csv"`)
            return res.send(toCsv(report, meta))
        }

        res.set("Content-Disposition", `attachment; filename="${name}.json"`)
        res.json({ meta, report })
    } catch (error) {
        res.status(502).json({ success: false, error: error.message })
    }
})

// GET /api/suggest?q= — local city list, no external call needed
router.get("/suggest", (req, res) => {
    const q = String(req.query.q || "").trim().toLowerCase()
    if (!q) return res.json({ success: true, suggestions: [] })

    const starts = []
    const contains = []

    for (const city of CITIES) {
        const name = city.toLowerCase()
        if (name.startsWith(q)) starts.push(city)
        else if (name.includes(q)) contains.push(city)
        if (starts.length >= 8) break
    }

    res.json({ success: true, suggestions: [...starts, ...contains].slice(0, 8) })
})

// GET /api/health — also tells the UI which model is live and whether a key is configured
router.get("/health", (req, res) => {
    const settings = config.get()
    res.json({
        status: "ok",
        apiKeyConfigured: !!process.env.AI_API_KEY,
        geocodingConfigured: !!process.env.GOOGLE_API_KEY,
        model: settings.model,
        cacheTtlMinutes: settings.cacheTtlMinutes,
        rateLimitPerMinute: settings.rateLimitPerMinute
    })
})

module.exports = router
