# Real Estate Market Research Agent

A Node.js based AI agent that takes a city name or coordinates as input and returns a detailed real estate market report for that location — with a web UI on the front and an operator console on the back.

---

## What it does

You give it a location — like "Mumbai" or "19.0760, 72.8777" — and it gives back a full real estate breakdown including property prices, popular localities, price trends, investment insights and a summary.

There are three ways in:

| | |
| --- | --- |
| `http://localhost:3000` | The web app — search, charts, exports, compare two markets |
| `http://localhost:3000/admin` | Operator console — traffic, cache, request log, live model settings |
| `POST /api/report` | The JSON API, if you just want the data |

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
Normalize the shape (so one missing key can't blank the page)
↓
Cache the result for 1 hour
↓
Return report


Each of those steps emits an event, which is what the UI's progress panel is actually reading.

The hardest part was figuring out the right Gemini model and getting the API call working correctly — the model names and response structure took some trial and error to get right.

---

## Tech Stack

- **Node.js** — runtime
- **Express** — API server, and it serves the UI too
- **Gemini 2.5 Flash** — LLM (free via Google AI Studio, no credit card needed)
- **Axios** — HTTP requests
- **Vanilla HTML / CSS / JS** — the whole frontend. No React, no bundler, no CDN, nothing to build. `npm start` and it's live, and the charts are hand-written SVG.
- **dotenv** — environment variables

---

## File Structure

├── index.js                 # Express server — static files, routes, error handling
├── src/
│   ├── agent.js             # Main orchestrator — runs the full pipeline
│   ├── cache.js             # In-memory cache, TTL from config, inspectable
│   ├── locationResolver.js  # Detects and resolves city name or coordinates
│   ├── promptBuilder.js     # Builds the system and user prompt for the LLM
│   ├── llmClient.js         # Calls Gemini API and parses the response
│   ├── normalizeReport.js   # Guarantees the shape the UI renders against
│   ├── config.js            # Runtime settings, editable from the admin console
│   ├── store.js             # Request log + stats, persisted to data/
│   ├── exporters.js         # Report → Markdown / CSV
│   ├── rateLimit.js         # Per-IP fixed window limiter
│   ├── cities.js            # Static list backing the search autocomplete
│   └── routes/
│       ├── api.js           # /api/* — report, stream, compare, export, suggest
│       └── admin.js         # /admin/api/* — token gated console endpoints
├── public/                  # The UI. No build step, no bundler, no CDN.
│   ├── index.html           # The report app
│   ├── admin.html           # The operator console
│   └── assets/
│       ├── theme.css        # Design tokens + shared primitives
│       ├── app.css          # Report page layout
│       ├── admin.css        # Console layout
│       ├── util.js          # Helpers, formatters, string→number parsers, icons
│       ├── charts.js        # Hand-rolled SVG charts
│       ├── app.js           # Report page logic
│       └── admin.js         # Console logic
└── data/                    # Created at runtime — config + request history (gitignored)

---

## Setup

### 1. Clone and install

```bash
git clone <your-repo-url>
cd (file name)
npm install
```

### 2. Add your API key

Copy `.env.example` to `.env` and fill it in:

```
AI_API_KEY=your_gemini_key_here
GOOGLE_API_KEY=                            # optional
ADMIN_TOKEN=change_me                      # password for /admin
PORT=3000
```

**Getting a Gemini API key (free):**
1. Go to [aistudio.google.com](https://aistudio.google.com)
2. Click Get API Key → Create API key
3. Paste it in `.env`

> Google Maps key is optional — only needed if you want coordinates to resolve to a readable address. City names work fine without it.

> If you skip `ADMIN_TOKEN` the console falls back to the token `admin` and prints a warning on boot. Fine for localhost, not for anything public.

### 3. Run it

```bash
npm start          # or: npm run dev  (restarts on file change)
```

Then open **http://localhost:3000**.

---

## The web app

- **Search anything** — a city name, or coordinates like `19.0760, 72.8777`. There is a button to use your browser's current location, which just feeds its lat/long straight into the same path.
- **Live pipeline** — the report streams over SSE, so you watch it move through cache → resolve → prompt → model instead of staring at a spinner.
- **Charts** — buy price band, rent by configuration, an indexed 3-year trend line and a ranked locality chart. Every chart has a table view, because a chart you can't read the numbers off is half a chart.
- **Exports** — Markdown, CSV or raw JSON, plus a print stylesheet that drops the chrome.
- **Compare** — up to three markets side by side, with the stronger value highlighted per row (cheaper entry price, higher yield, stronger growth).
- **Shareable URLs** — `?location=Mumbai` loads that report directly.
- Dark and light themes, keyboard shortcut `/` to jump to search.

## The admin console

At `/admin`, behind `ADMIN_TOKEN`:

- **Overview** — request count, cache hit rate, average and p95 latency, error rate, tokens burned, a 24-hour traffic chart split by cache-hit / model-call / error, and the most requested locations.
- **Cache** — every entry with its age, remaining TTL, hit count and size. Invalidate one, prune expired, or clear the lot.
- **Requests** — the last 2000 requests with status, source, latency, tokens and the error message when there is one. Filterable.
- **Settings** — model, temperature, max output tokens, cache TTL, rate limit and history size, all changeable at runtime and saved to `data/config.json` so they survive a restart.
- **Cache warmer** — paste a list of cities and pre-generate their reports, so the first real visitor gets an instant answer.

---

## API Reference

### `POST /api/report`

Input:
```json
{ "location": "Mumbai", "fresh": false }
```

Or with coordinates:
```json
{ "location": "19.0760, 72.8777" }
```

Output:
```json
{
  "success": true,
  "meta": {
    "location": "Mumbai",
    "place": "Mumbai",
    "cached": false,
    "durationMs": 9420,
    "model": "gemini-2.5-flash",
    "tokens": 2376
  },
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

Set `fresh: true` to skip the cache and force a new model call.

### Other endpoints

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/report/stream?location=` | Same pipeline over SSE — emits `stage`, then `report` or `failed` |
| `POST` | `/api/compare` | `{ "locations": ["Pune", "Indore"] }` — 2 or 3 at a time |
| `GET` | `/api/export?location=&format=` | `json`, `md` or `csv` as a file download |
| `GET` | `/api/history?limit=` | Recent distinct searches |
| `GET` | `/api/suggest?q=` | City autocomplete, served locally |
| `GET` | `/api/health` | Status, active model, whether keys are configured |
| `POST` | `/report` | The original endpoint, kept working unchanged |

Admin endpoints live under `/admin/api/*` and need an `x-admin-token` header.

Report endpoints are rate limited per IP — 20 requests a minute by default, adjustable in the console.

---

## Testing

```bash
# by city name
curl -X POST http://localhost:3000/api/report \
  -H "Content-Type: application/json" \
  -d '{"location": "Mumbai"}'

# by coordinates
curl -X POST http://localhost:3000/api/report \
  -H "Content-Type: application/json" \
  -d '{"location": "19.0760, 72.8777"}'

# watch the pipeline stream
curl -N "http://localhost:3000/api/report/stream?location=Pune"

# compare two markets
curl -X POST http://localhost:3000/api/compare \
  -H "Content-Type: application/json" \
  -d '{"locations": ["Pune", "Indore"]}'

# download a markdown report
curl "http://localhost:3000/api/export?location=Pune&format=md"

# health check
curl http://localhost:3000/api/health

# admin
curl -H "x-admin-token: admin" http://localhost:3000/admin/api/overview
```

---

## Author

Arnav Kulkarni