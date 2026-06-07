require("dotenv").config()
const express = require("express")
const { generateReport } = require("./src/agent")

const app = express()
app.use(express.json())

app.post("/report", async (req, res) => {
    const { location } = req.body
    if (!location) {
        return res.status(400).json({ error: "location is required" })
    }

    try {
        const report = await generateReport(location)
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

const PORT = process.env.PORT || 3000

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`)
})