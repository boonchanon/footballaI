import { createIntelSphereCompletion, extractJsonPayload } from "@/lib/intelsphere"

import { readLastGood, saveLastGood } from "./last-good-cache"

// Thai spellings of player names. The provider only has English names, so the LLM transliterates
// them once (the way Thai football media writes them) and the result is stored for good.
// Anything that is not purely Thai script is rejected, and the page falls back to English.

const CACHE_KEY = "player-names-th:v1"
const THAI_NAME = /^[฀-๿ .\-'’]+$/
const BATCH = 40

let memory: Record<string, string> | null = null

async function loadStore() {
  if (memory) return memory
  const stored = await readLastGood<Record<string, string>>(CACHE_KEY).catch(() => null)
  memory = stored?.value || {}
  return memory
}

async function transliterate(names: string[]) {
  const content = await createIntelSphereCompletion(
    [
      {
        role: "system",
        content:
          "You write football player names in Thai script exactly as Thai football media (Siamsport, Goal Thailand) spell them. " +
          "Transliterate by pronunciation in the player's own language, keep the given name and surname order, separate them with a space, " +
          "and keep an initial as a Thai letter with a dot. Answer with JSON only: an object mapping each English name to its Thai spelling.",
      },
      { role: "user", content: JSON.stringify(names) },
    ],
    0.1,
  )
  const parsed = content ? extractJsonPayload<Record<string, unknown>>(content) : null
  const result: Record<string, string> = {}
  for (const name of names) {
    const thai = String(parsed?.[name] ?? "").trim().replace(/\s+/g, " ")
    if (thai && THAI_NAME.test(thai)) result[name] = thai
  }
  return result
}

// Thai names for the given English names; names that could not be transliterated are left out.
export async function getThaiPlayerNames(names: string[]) {
  const store = await loadStore()
  const missing = Array.from(new Set(names.filter((name) => name && !store[name])))
  if (missing.length) {
    let added = 0
    for (let index = 0; index < missing.length; index += BATCH) {
      const found = await transliterate(missing.slice(index, index + BATCH)).catch(() => ({}))
      Object.assign(store, found)
      added += Object.keys(found).length
    }
    if (added) await saveLastGood(CACHE_KEY, store).catch(() => undefined)
  }
  return Object.fromEntries(names.filter((name) => store[name]).map((name) => [name, store[name]]))
}
