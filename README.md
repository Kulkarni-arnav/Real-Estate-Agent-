# Real Estate Market Research Agent

A Node.js based AI agent that takes a city name or coordinates as input and returns a detailed real estate market report for that location.

---

## What it does

You give it a location — like "Mumbai" or "19.0760, 72.8777" — and it gives back a full real estate breakdown including property prices, popular localities, price trends, investment insights and a summary.

---

## How I built it

I tried to keep the code clean and well structured by separating each task into its own file. Every file has one job and one job only — so its easy to read, debug and extend later.

The flow is simple:

POST /report { location }
↓
Check cache (skip LLM if already fetched recently)
↓
Resolve location (city name or coordinates → readable place name)
↓
Build prompt (tell the LLM exactly what structure to return)
↓
Call Gemini API (get back a JSON report)
↓
Cache the result for 1 hour
↓
Return report


The hardest part was figuring out the right Gemini model and getting the API call working correctly — the model names and response structure took some trial and error to get right.

---

## Tech Stack

- **Node.js** — runtime
- **Express** — API server
- **Gemini 2.5 Flash** — LLM (free via Google AI Studio, no credit card needed)
- **Axios** — HTTP requests
- **dotenv** — environment variables

---

## File Structure

├── index.js                 # Express server and routes
├── src/
│   ├── agent.js             # Main orchestrator — runs the full pipeline
│   ├── cache.js             # In-memory cache with 1 hour TTL
│   ├── locationResolver.js  # Detects and resolves city name or coordinates
│   ├── promptBuilder.js     # Builds the system and user prompt for the LLM
│   └── llmClient.js         # Calls Gemini API and parses the response
└── README.md

---

## Setup

### 1. Clone and install

```bash
git clone <your-repo-url>
cd (file name)
npm install
```

### 2. Add your API key

Open `.env` and fill it in:

AI_API_KEY=your_gemini_key_here
GOOGLE_API_KEY=your_google_maps_key_here   # optional
PORT=3000

**Getting a Gemini API key (free):**
1. Go to [aistudio.google.com](https://aistudio.google.com)
2. Click Get API Key → Create API key
3. Paste it in `.env`

> Google Maps key is optional — only needed if you want coordinates to resolve to a readable address. City names work fine without it.

### 3. Run it

```bash
node index.js
```

Should print: Server running on http://localhost:3000

---

## API Reference

### `POST /report`

Input:
```json
{ "location": "Mumbai" }
```

Or with coordinates:
```json
{ "location": "19.0760, 72.8777" }
```

Output:
```json
{
  "success": true,
  "location": "Mumbai",
  "report": {
    "overview": { ... },
    "property_prices": { ... },
    "popular_localities": [ ... ],
    "price_trends": { ... },
    "investment_insights": { ... },
    "pros_and_cons": { ... },
    "summary": "..."
  }
}
```

### `GET /health`

Returns `{ "status": "ok" }` — just to confirm the server is up.

---

## Testing

```bash
# by city name
curl -X POST http://localhost:3000/report \
  -H "Content-Type: application/json" \
  -d '{"location": "Mumbai"}'

# by coordinates
curl -X POST http://localhost:3000/report \
  -H "Content-Type: application/json" \
  -d '{"location": "19.0760, 72.8777"}'

# health check
curl http://localhost:3000/health
```

---

## Author

Arnav Kulkarni