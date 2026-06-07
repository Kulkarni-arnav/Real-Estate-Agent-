const cache = new Map()
const TTL = 60 * 60 * 1000 // 1 hour would be enough ig.

// saare letters read krne ke liye same me convert krte hai
function normalizeKey(location) {
  return location.trim().toLowerCase()
}

function getFromCache(location){
  const key = normalizeKey(location)
  const entry = cache.get(key)

  // check if entry is present or not
  if(!entry){
    return null
  }

  // checking ttl
  if(Date.now() - entry.timestamp > TTL){
    cache.delete(key)
    return null
  }
  return entry.data
}
function addToCache(location, data) {
  const key = normalizeKey(location)
  cache.set(key, { 
    data, 
    timestamp: Date.now() 
  })
}

module.exports = { getFromCache, addToCache }
