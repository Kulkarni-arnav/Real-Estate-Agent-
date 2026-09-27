const fs = require("fs")
const path = require("path")

const DATA_DIR = path.join(__dirname, "..", "data")
const CONFIG_FILE = path.join(DATA_DIR, "config.json")

// defaults — every one of these can be overridden at runtime from the admin panel
const DEFAULTS = {
    model: "gemini-2.5-flash",
    temperature: 0.4,
    maxOutputTokens: 8192,
    cacheTtlMinutes: 60,
    rateLimitPerMinute: 20,
    historyLimit: 300
}

// schema is used to validate whatever the admin panel sends us
const SCHEMA = {
    model: { type: "enum", options: ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-pro", "gemini-2.0-flash"] },
    temperature: { type: "number", min: 0, max: 2 },
    maxOutputTokens: { type: "int", min: 512, max: 32768 },
    cacheTtlMinutes: { type: "int", min: 0, max: 1440 },
    rateLimitPerMinute: { type: "int", min: 1, max: 600 },
    historyLimit: { type: "int", min: 10, max: 2000 }
}

let current = { ...DEFAULTS }

function load() {
    try {
        const raw = fs.readFileSync(CONFIG_FILE, "utf8")
        current = { ...DEFAULTS, ...JSON.parse(raw) }
    } catch {
        // no file yet (or corrupt) — defaults are fine
        current = { ...DEFAULTS }
    }
}

function persist() {
    try {
        fs.mkdirSync(DATA_DIR, { recursive: true })
        fs.writeFileSync(CONFIG_FILE, JSON.stringify(current, null, 2))
    } catch (err) {
        console.log("could not persist config:", err.message)
    }
}

function get() {
    return { ...current }
}

// coerce + range check one field, returns { ok, value, error }
function validateField(key, raw) {
    const rule = SCHEMA[key]
    if (!rule) return { ok: false, error: `unknown setting "${key}"` }

    if (rule.type === "enum") {
        if (!rule.options.includes(raw)) {
            return { ok: false, error: `${key} must be one of: ${rule.options.join(", ")}` }
        }
        return { ok: true, value: raw }
    }

    const num = Number(raw)
    if (!Number.isFinite(num)) return { ok: false, error: `${key} must be a number` }
    if (rule.type === "int" && !Number.isInteger(num)) return { ok: false, error: `${key} must be a whole number` }
    if (num < rule.min || num > rule.max) {
        return { ok: false, error: `${key} must be between ${rule.min} and ${rule.max}` }
    }
    return { ok: true, value: num }
}

function update(patch) {
    const next = { ...current }
    const errors = []

    for (const [key, raw] of Object.entries(patch || {})) {
        const result = validateField(key, raw)
        if (!result.ok) {
            errors.push(result.error)
            continue
        }
        next[key] = result.value
    }

    if (errors.length) return { ok: false, errors }

    current = next
    persist()
    return { ok: true, config: get() }
}

function reset() {
    current = { ...DEFAULTS }
    persist()
    return get()
}

load()

module.exports = { get, update, reset, DEFAULTS, SCHEMA, DATA_DIR }
