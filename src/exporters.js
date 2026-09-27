// turns a report object into something you can paste into a doc or open in Excel

function toMarkdown(report, meta) {
    const bullets = items => (items.length ? items.map(item => `- ${item}`).join("\n") : "- —")
    const place = meta?.place || meta?.location || "Unknown location"
    const generated = new Date(meta?.generatedAt || Date.now()).toISOString()

    return `# Real Estate Market Report — ${place}

> Generated ${generated}${meta?.model ? ` · model: ${meta.model}` : ""}

## Overview

${report.overview.summary}

**Market type:** ${report.overview.market_type}

**Key drivers**

${bullets(report.overview.key_drivers)}

## Property Prices

**Buy** — average ${report.property_prices.buy.average_per_sqft} per sqft (range ${report.property_prices.buy.range.low} – ${report.property_prices.buy.range.high})

| Rental | Monthly range |
| --- | --- |
| 1 BHK | ${report.property_prices.rent["1bhk"]} |
| 2 BHK | ${report.property_prices.rent["2bhk"]} |
| 3 BHK | ${report.property_prices.rent["3bhk"]} |

## Popular Localities

| Locality | Type | Avg / sqft | Highlights |
| --- | --- | --- | --- |
${report.popular_localities.map(l => `| ${l.name} | ${l.type} | ${l.avg_price_per_sqft} | ${l.highlights.replace(/\|/g, "/")} |`).join("\n") || "| — | — | — | — |"}

## Price Trends

- 1 year: ${report.price_trends["1_year"]}
- 3 year: ${report.price_trends["3_year"]}
- Direction: ${report.price_trends.direction}

${report.price_trends.analysis}

## Investment Insights

- Rental yield: ${report.investment_insights.rental_yield}
- ROI potential: ${report.investment_insights.roi_potential}

**Hot zones**

${bullets(report.investment_insights.hot_zones)}

**Risks**

${bullets(report.investment_insights.risks)}

${report.investment_insights.outlook}

## Pros & Cons

**Pros**

${bullets(report.pros_and_cons.pros)}

**Cons**

${bullets(report.pros_and_cons.cons)}

## Executive Summary

${report.summary}
`
}

function csvCell(value) {
    const text = String(value ?? "")
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function toCsv(report, meta) {
    const rows = [["section", "field", "value"]]
    const push = (section, field, value) => rows.push([section, field, value])

    push("meta", "location", meta?.place || meta?.location || "")
    push("meta", "generated_at", new Date(meta?.generatedAt || Date.now()).toISOString())
    push("meta", "model", meta?.model || "")

    push("overview", "summary", report.overview.summary)
    push("overview", "market_type", report.overview.market_type)
    report.overview.key_drivers.forEach((d, i) => push("overview", `key_driver_${i + 1}`, d))

    push("prices", "buy_avg_per_sqft", report.property_prices.buy.average_per_sqft)
    push("prices", "buy_range_low", report.property_prices.buy.range.low)
    push("prices", "buy_range_high", report.property_prices.buy.range.high)
    push("prices", "rent_1bhk", report.property_prices.rent["1bhk"])
    push("prices", "rent_2bhk", report.property_prices.rent["2bhk"])
    push("prices", "rent_3bhk", report.property_prices.rent["3bhk"])

    report.popular_localities.forEach(l => {
        push("locality", l.name, `${l.type} | ${l.avg_price_per_sqft} | ${l.highlights}`)
    })

    push("trends", "1_year", report.price_trends["1_year"])
    push("trends", "3_year", report.price_trends["3_year"])
    push("trends", "direction", report.price_trends.direction)
    push("trends", "analysis", report.price_trends.analysis)

    push("investment", "rental_yield", report.investment_insights.rental_yield)
    push("investment", "roi_potential", report.investment_insights.roi_potential)
    report.investment_insights.hot_zones.forEach((z, i) => push("investment", `hot_zone_${i + 1}`, z))
    report.investment_insights.risks.forEach((r, i) => push("investment", `risk_${i + 1}`, r))
    push("investment", "outlook", report.investment_insights.outlook)

    report.pros_and_cons.pros.forEach((p, i) => push("pros_cons", `pro_${i + 1}`, p))
    report.pros_and_cons.cons.forEach((c, i) => push("pros_cons", `con_${i + 1}`, c))

    push("summary", "executive_summary", report.summary)

    return rows.map(row => row.map(csvCell).join(",")).join("\n")
}

// safe-ish filename from a place name
function slugify(text) {
    return String(text || "report")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 60) || "report"
}

module.exports = { toMarkdown, toCsv, slugify }
