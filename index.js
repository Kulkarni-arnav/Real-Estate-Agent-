require("dotenv").config()
const path = require("path")
const express = require("express")
const { generateReport } = require("./src/agent")
const apiRoutes = require("./src/routes/api")
const adminRoutes = require("./src/routes/admin")

const app = express()
app.set("trust proxy", 1)
app.use(express.json({ limit: "64kb" }))

// the UI lives in /public and is served straight from express — no build step
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }))

app.use("/api", apiRoutes)
app.use("/admin/api", adminRoutes)

app.get("/admin", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "admin.html"))
})

// kept from the original version so any existing client keeps working
app.post("/report", async (req, res) => {
    const { location } = req.body
    if (!location) {
        return res.status(400).json({ error: "location is required" })
    }

    try {
        const { report } = await generateReport(location, { ip: req.ip })
        return res.json({ success: true, location, report })
    } catch (error) {
        console.log("Error generating report: ", error.message)
        return res.status(500).json({ success: false, error: "failed to generate report" })
    }
})

// check if server is running
app.get("/health", (req, res) => {
    res.json({ status: "ok" })
})

app.use((req, res) => {
    res.status(404).json({ success: false, error: "not found" })
})

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    console.log("Unhandled error:", err.message)
    res.status(500).json({ success: false, error: "internal server error" })
})

const PORT = process.env.PORT || 3000

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`)
    console.log(`Admin dashboard  http://localhost:${PORT}/admin`)
})
