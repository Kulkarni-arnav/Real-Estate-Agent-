const axios = require("axios")

// check if input is coordinates or city name

// pattern: number, number —> like "19.07, 72.87"
function isCoordinates(input) {
  const pattern = /^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/
  return pattern.test(input.trim())
}

async function reverseGeocode(lat, lng) {
  const apiKey = process.env.GOOGLE_API_KEY

  // agar api key nahi hai toh LLM ko raw coordinates de do
  if (!apiKey) {
    return `coordinates ${lat}, ${lng}`
  }

  const response = await axios.get("https://maps.googleapis.com/maps/api/geocode/json", {
    params: { latlng: `${lat},${lng}`, key: apiKey }
  })

  const results = response.data.results

  // agar google ne kuch return nahi kiya toh fallback
  if (!results.length) return `coordinates ${lat}, ${lng}`

  // first result is most specific — like "Mumbai, Maharashtra, India"
  return results[0].formatted_address
}

async function resolveLocation(input) {
  const trimmed = input.trim()

  //convert coordinates into readable name
  if (isCoordinates(trimmed)) {
    const [lat, lng] = trimmed.split(",").map(n => parseFloat(n))
    const placeName = await reverseGeocode(lat, lng)
    return placeName
  }

  // if city name then return directly
  return trimmed
}

module.exports = { resolveLocation }
