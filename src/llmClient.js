const axios = require("axios")

async function callLLM(systemPrompt,userPrompt){
    const apiKey = process.env.AI_API_KEY

    if(!apiKey){
        throw new Error("AI_API_KEY not found in env")
    }
    
    const response = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
        // system aur user ko merge karo — gemini ke liye safest approach
        contents: [
            {
            role: "user",
            parts: [{ text: systemPrompt + "\n\n" + userPrompt }]
            }
        ],
        generationConfig: {
            temperature: 0.4,    // low = consistent JSON, high = creative but unpredictable
            maxOutputTokens: 8192
        }
        }
    )
    const text = response.data.candidates[0].content.parts[0].text
    
    try {
        // if llm has wrapped json then strip karo
        const cleaned = text.replace(/```json|```/g, "").trim()
        return JSON.parse(cleaned)  // string → JS object

    } catch (err) {
        throw new Error(`Not valid JSON returned by LLM:\n${text.slice(0, 300)}`)
    }
}
module.exports = {callLLM}
