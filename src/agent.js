const {resolveLocation} = require("./locationResolver")
const {buildPrompt} = require("./promptBuilder")
const {callLLM} = require("./llmClient")
const {getFromCache, addToCache} = require("./cache")

async function generateReport(location){

    //first check cache, agar recently fetched hai toh directly return karo
    const cached = getFromCache(location)
    if(cached){
        console.log("from cache ",location)
        return cached
    }

    //if not found in cache then location resolove karo
    const placeName = await resolveLocation(location)
    console.log("resolved location ",placeName)
    

    // abb location milne ke baad prompt banao
    const {systemPrompt, userPrompt} = buildPrompt(placeName)

    //now call the llm api
    const result = await callLLM(systemPrompt, userPrompt)

    //add the result to cache
    addToCache(location, result)

    return result
    
}

module.exports = {generateReport}
