const config = require("./config")

// plain fixed-window counter per IP — enough to stop one tab from burning the whole API quota
const windows = new Map()
const WINDOW_MS = 60 * 1000

function sweep(now) {
    for (const [ip, entry] of windows.entries()) {
        if (now - entry.start > WINDOW_MS * 2) windows.delete(ip)
    }
}

function check(ip) {
    const limit = config.get().rateLimitPerMinute
    const now = Date.now()
    if (windows.size > 500) sweep(now)

    let entry = windows.get(ip)
    if (!entry || now - entry.start > WINDOW_MS) {
        entry = { start: now, count: 0 }
        windows.set(ip, entry)
    }

    entry.count += 1
    const remaining = Math.max(0, limit - entry.count)
    const resetInMs = WINDOW_MS - (now - entry.start)

    return { allowed: entry.count <= limit, remaining, resetInMs, limit }
}

function middleware(req, res, next) {
    const ip = req.ip || req.socket.remoteAddress || "unknown"
    const result = check(ip)

    res.set("X-RateLimit-Limit", String(result.limit))
    res.set("X-RateLimit-Remaining", String(result.remaining))

    if (!result.allowed) {
        return res.status(429).json({
            success: false,
            error: `Rate limit reached — try again in ${Math.ceil(result.resetInMs / 1000)}s`
        })
    }
    next()
}

module.exports = { middleware, check }
