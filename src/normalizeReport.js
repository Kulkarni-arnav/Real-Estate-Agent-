// the LLM is usually well behaved but not always — this guarantees the shape the UI renders against
// so a single missing key never blanks out the whole page

const str = (value, fallback = "—") => {
    if (value === null || value === undefined) return fallback
    if (typeof value === "object") return fallback
    const text = String(value).trim()
    return text || fallback
}

const list = (value, fallback = []) => {
    if (Array.isArray(value)) return value.filter(item => item !== null && item !== undefined && item !== "")
    if (typeof value === "string" && value.trim()) return [value.trim()]
    return fallback
}

const oneOf = (value, options, fallback) => {
    const text = String(value ?? "").trim().toLowerCase()
    return options.find(option => text.includes(option)) || fallback
}

function normalizeReport(raw) {
    const input = raw && typeof raw === "object" ? raw : {}
    const prices = input.property_prices || {}
    const buy = prices.buy || {}
    const rent = prices.rent || {}
    const trends = input.price_trends || {}
    const invest = input.investment_insights || {}
    const prosCons = input.pros_and_cons || {}

    return {
        overview: {
            summary: str(input.overview?.summary, "No overview returned for this location."),
            market_type: oneOf(input.overview?.market_type, ["buyer", "seller", "balanced"], "balanced"),
            key_drivers: list(input.overview?.key_drivers).map(d => str(d)).slice(0, 8)
        },
        property_prices: {
            buy: {
                average_per_sqft: str(buy.average_per_sqft),
                range: {
                    low: str(buy.range?.low),
                    high: str(buy.range?.high)
                }
            },
            rent: {
                "1bhk": str(rent["1bhk"]),
                "2bhk": str(rent["2bhk"]),
                "3bhk": str(rent["3bhk"])
            }
        },
        popular_localities: list(input.popular_localities)
            .filter(item => item && typeof item === "object")
            .map(item => ({
                name: str(item.name, "Unnamed area"),
                type: oneOf(item.type, ["residential", "commercial", "mixed"], "mixed"),
                avg_price_per_sqft: str(item.avg_price_per_sqft),
                highlights: str(item.highlights, "")
            }))
            .slice(0, 12),
        price_trends: {
            "1_year": str(trends["1_year"]),
            "3_year": str(trends["3_year"]),
            direction: oneOf(trends.direction, ["rising", "falling", "stable"], "stable"),
            analysis: str(trends.analysis, "")
        },
        investment_insights: {
            rental_yield: str(invest.rental_yield),
            roi_potential: oneOf(invest.roi_potential, ["low", "medium", "high"], "medium"),
            hot_zones: list(invest.hot_zones).map(z => str(z)).slice(0, 8),
            risks: list(invest.risks).map(r => str(r)).slice(0, 8),
            outlook: str(invest.outlook, "")
        },
        pros_and_cons: {
            pros: list(prosCons.pros).map(p => str(p)).slice(0, 8),
            cons: list(prosCons.cons).map(c => str(c)).slice(0, 8)
        },
        summary: str(input.summary, "")
    }
}

module.exports = { normalizeReport }
