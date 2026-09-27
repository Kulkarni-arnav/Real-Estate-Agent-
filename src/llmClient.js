const axios = require("axios")
const config = require("./config")

const BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"

// pull the first balanced {...} block out of whatever the model wrapped its json in
function extractJson(text) {
    const cleaned = text.replace(/```json|```/g, "").trim()

    try {
        return JSON.parse(cleaned)
    } catch {
        // fall through to brace matching
    }

    const start = cleaned.indexOf("{")
    if (start === -1) return null

    let depth = 0
    let inString = false
    let escaped = false

    for (let i = start; i < cleaned.length; i++) {
        const char = cleaned[i]

        if (inString) {
            if (escaped) escaped = false
            else if (char === "\\") escaped = true
            else if (char === '"') inString = false
            continue
        }

        if (char === '"') inString = true
        else if (char === "{") depth++
        else if (char === "}") {
            depth--
            if (depth === 0) {
                try {
                    return JSON.parse(cleaned.slice(start, i + 1))
                } catch {
                    return null
                }
            }
        }
    }
    return null
}

async function callLLM(systemPrompt, userPrompt, { attempts = 2 } = {}) {
    const apiKey = process.env.AI_API_KEY

    if (!apiKey) {
        throw new Error("AI_API_KEY not found in env")
    }

    const settings = config.get()
    let lastError = null

    // one retry — transient 429/503 and the occasional malformed json are both worth a second shot
    for (let attempt = 1; attempt <= attempts; attempt++) {
        const startedAt = Date.now()

        try {
            const response = await axios.post(
                `${BASE_URL}/${settings.model}:generateContent?key=${apiKey}`,
                {
                    // system aur user ko merge karo — gemini ke liye safest approach
                    contents: [
                        {
                            role: "user",
                            parts: [{ text: systemPrompt + "\n\n" + userPrompt }]
                        }
                    ],
                    generationConfig: {
                        temperature: settings.temperature, // low = consistent JSON, high = creative but unpredictable
                        maxOutputTokens: settings.maxOutputTokens,
                        responseMimeType: "application/json"
                    }
                },
                { timeout: 90000 }
            )

            const candidate = response.data.candidates?.[0]
            const text = candidate?.content?.parts?.[0]?.text

            if (!text) {
                throw new Error(`empty response from model (finishReason: ${candidate?.finishReason || "unknown"})`)
            }

            const parsed = extractJson(text)
            if (!parsed) {
                throw new Error(`Not valid JSON returned by LLM:\n${text.slice(0, 300)}`)
            }

            return {
                report: parsed,
                meta: {
                    model: settings.model,
                    temperature: settings.temperature,
                    latencyMs: Date.now() - startedAt,
                    tokens: response.data.usageMetadata?.totalTokenCount || 0,
                    attempt
                }
            }
        } catch (err) {
            // turn axios noise into something a user can actually read
            const apiMessage = err.response?.data?.error?.message
            lastError = new Error(apiMessage || err.message)
            lastError.status = err.response?.status || null

            const retryable = !err.response || [429, 500, 502, 503, 504].includes(err.response.status)
            if (attempt === attempts || !retryable) break

            console.log(`LLM attempt ${attempt} failed (${lastError.message.slice(0, 120)}) — retrying`)
            await new Promise(resolve => setTimeout(resolve, 800 * attempt))
        }
    }

    throw lastError
}

module.exports = { callLLM, extractJson }
