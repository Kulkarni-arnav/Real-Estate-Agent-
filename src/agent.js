const {resolveLocation} = require("./locationResolver")
const {buildPrompt} = require("./promptBuilder")
const {callLLM} = require("./llmClient")
const {getFromCache, addToCache} = require("./cache")
const {normalizeReport} = require("./normalizeReport")
const store = require("./store")

const STAGES = ["cache", "resolve", "prompt", "model", "done"]

// generateReport runs the whole pipeline.
// onStage is optional — the SSE endpoint uses it to stream live progress to the browser.
async function generateReport(location, { onStage = () => {}, ip = null, skipCache = false } = {}) {
    const startedAt = Date.now()
    const emit = (stage, status, detail) => onStage({ stage, status, detail, at: Date.now() })

    try {
        //first check cache, agar recently fetched hai toh directly return karo
        emit("cache", "active")
        const cached = skipCache ? null : getFromCache(location)
        if (cached) {
            emit("cache", "hit", "served from cache")
            emit("done", "done")

            const meta = { ...cached.meta, cached: true, durationMs: Date.now() - startedAt, servedAt: Date.now() }
            store.recordRequest({
                location,
                place: meta.place,
                status: "ok",
                cached: true,
                durationMs: meta.durationMs,
                model: meta.model,
                ip
            })
            return { report: cached.report, meta }
        }
        emit("cache", "miss", skipCache ? "bypassed" : "no fresh copy")

        //if not found in cache then location resolve karo
        emit("resolve", "active")
        const placeName = await resolveLocation(location)
        emit("resolve", "done", placeName)

        // abb location milne ke baad prompt banao
        emit("prompt", "active")
        const {systemPrompt, userPrompt} = buildPrompt(placeName)
        emit("prompt", "done", `${systemPrompt.length + userPrompt.length} chars`)

        //now call the llm api
        emit("model", "active")
        const {report: rawReport, meta: llmMeta} = await callLLM(systemPrompt, userPrompt)
        emit("model", "done", `${llmMeta.model} · ${llmMeta.tokens || "?"} tokens`)

        const report = normalizeReport(rawReport)
        const meta = {
            location,
            place: placeName,
            cached: false,
            generatedAt: Date.now(),
            servedAt: Date.now(),
            durationMs: Date.now() - startedAt,
            ...llmMeta
        }

        //add the result to cache
        addToCache(location, { report, meta }, { place: placeName })

        store.recordRequest({
            location,
            place: placeName,
            status: "ok",
            cached: false,
            durationMs: meta.durationMs,
            model: meta.model,
            tokens: meta.tokens,
            ip
        })

        emit("done", "done")
        return { report, meta }
    } catch (error) {
        emit("error", "error", error.message)
        store.recordRequest({
            location,
            status: "error",
            cached: false,
            durationMs: Date.now() - startedAt,
            error: error.message,
            ip
        })
        throw error
    }
}

module.exports = {generateReport, STAGES}
