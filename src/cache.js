const config = require("./config")

const cache = new Map()

// read all letters the same way so "Mumbai" and " mumbai " hit the same entry
function normalizeKey(location) {
  return location.trim().toLowerCase()
}

function ttlMs() {
  return config.get().cacheTtlMinutes * 60 * 1000
}

function getFromCache(location){
  const key = normalizeKey(location)
  const entry = cache.get(key)

  // check if entry is present or not
  if(!entry){
    return null
  }

  // checking ttl — a ttl of 0 means caching is switched off
  if(ttlMs() <= 0 || Date.now() - entry.timestamp > ttlMs()){
    cache.delete(key)
    return null
  }

  entry.hits += 1
  entry.lastHitAt = Date.now()
  return entry.data
}

function addToCache(location, data, meta = {}) {
  if (ttlMs() <= 0) return

  const key = normalizeKey(location)
  cache.set(key, {
    data,
    timestamp: Date.now(),
    hits: 0,
    lastHitAt: null,
    place: meta.place || location,
    bytes: Buffer.byteLength(JSON.stringify(data))
  })
}

// everything the admin panel needs to show the cache as a table
function listEntries() {
  const now = Date.now()
  const ttl = ttlMs()

  return [...cache.entries()].map(([key, entry]) => ({
    key,
    place: entry.place,
    ageMs: now - entry.timestamp,
    expiresInMs: Math.max(0, ttl - (now - entry.timestamp)),
    hits: entry.hits,
    lastHitAt: entry.lastHitAt,
    bytes: entry.bytes
  })).sort((a, b) => a.ageMs - b.ageMs)
}

function invalidate(location) {
  return cache.delete(normalizeKey(location))
}

function clearAll() {
  const count = cache.size
  cache.clear()
  return count
}

// drop anything already past its ttl and report how many went
function prune() {
  const ttl = ttlMs()
  const now = Date.now()
  let removed = 0

  for (const [key, entry] of cache.entries()) {
    if (ttl <= 0 || now - entry.timestamp > ttl) {
      cache.delete(key)
      removed += 1
    }
  }
  return removed
}

function summary() {
  const entries = listEntries()
  return {
    entries: entries.length,
    bytes: entries.reduce((sum, e) => sum + e.bytes, 0),
    ttlMinutes: config.get().cacheTtlMinutes
  }
}

module.exports = { getFromCache, addToCache, listEntries, invalidate, clearAll, prune, summary }
