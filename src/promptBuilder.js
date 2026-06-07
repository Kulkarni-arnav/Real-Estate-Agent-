function buildPrompt(placeName){
    // bulid prompt by asking llm to pretend like it is a real estate agent

   const systemPrompt = `You are an expert real estate market analyst.
You have deep knowledge of property markets across India and globally.
You give structured, realistic, data-informed reports.
When exact data is unavailable, give reasonable estimates based on comparable markets.
Always respond with valid JSON only — no extra text, no markdown, no backticks.` 

// now we try to define a exact structure that llm returns for output

const userPrompt = `Generate a real estate market research report for: ${placeName}

Return ONLY a JSON object with this exact structure — no extra text:

{
  "overview": {
    "summary": "2-3 line market overview",
    "market_type": "buyer | seller | balanced",
    "key_drivers": ["driver1", "driver2", "driver3"]
  },
  "property_prices": {
    "buy": {
      "average_per_sqft": "price in local currency",
      "range": { "low": "...", "high": "..." }
    },
    "rent": {
      "1bhk": "monthly range",
      "2bhk": "monthly range",
      "3bhk": "monthly range"
    }
  },
  "popular_localities": [
    {
      "name": "area name",
      "type": "residential | commercial | mixed",
      "avg_price_per_sqft": "price",
      "highlights": "1 line about this area"
    }
  ],
  "price_trends": {
    "1_year": "% change",
    "3_year": "% change",
    "direction": "rising | falling | stable",
    "analysis": "2-3 lines explaining the trend"
  },
  "investment_insights": {
    "rental_yield": "% range",
    "roi_potential": "low | medium | high",
    "hot_zones": ["area1", "area2"],
    "risks": ["risk1", "risk2"],
    "outlook": "2-3 line future outlook"
  },
  "pros_and_cons": {
    "pros": ["pro1", "pro2", "pro3"],
    "cons": ["con1", "con2"]
  },
  "summary": "3-4 line executive summary for an investor"
}`

return {systemPrompt, userPrompt}
}

module.exports = {buildPrompt}
