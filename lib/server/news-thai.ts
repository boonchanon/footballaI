import { createIntelSphereCompletion, extractJsonPayload } from "@/lib/intelsphere"

import { readLastGood, saveLastGood } from "./last-good-cache"

// Full Thai translations of news headlines and summaries, keyed by the English original.
// The batch translation at fetch time sometimes fails and leaves the word-swap fallback
// ("European ฟุตบอล ... พรีวิว"); this fills those in, one short AI call per batch, stored for good.

const CACHE_KEY = "news-thai:v1"
const BATCH = 12
const MAX_ENTRIES = 1500

type Localizable = { title: string; titleEn?: string; description: string; descriptionEn?: string }

let memory: Record<string, string> | null = null
let running: Promise<void> | null = null

async function loadStore() {
  if (memory) return memory
  const stored = await readLastGood<Record<string, string>>(CACHE_KEY).catch(() => null)
  memory = stored?.value || {}
  return memory
}

// Text still reads as English when it has a run of three or more Latin words, or any
// lowercase English word (names of teams, players and outlets are capitalised).
export function looksUntranslated(text: string) {
  return /[A-Za-z][A-Za-z'’&.-]*(?:\s+[A-Za-z][A-Za-z'’&.-]*){2,}/.test(text) || /(^|[^A-Za-z])[a-z]{3,}(?![A-Za-z])/.test(text)
}

function isThaiTranslation(text: string) {
  const thai = (text.match(/[฀-๿]/g) || []).length
  const latin = (text.match(/[A-Za-z]/g) || []).length
  return thai > 0 && thai >= latin
}

// Some feeds cut the headline short ("Chelsea thrash 10") while the summary starts with the
// whole headline ("Chelsea thrash 10-man Liverpool 3-0 ..."). Translate the whole one then.
function fullTitle(article: Localizable) {
  const title = String(article.titleEn || "").trim()
  const description = String(article.descriptionEn || "").trim()
  if (!title || !description.startsWith(title) || description.length <= title.length) return title
  const rest = description.slice(title.length)
  const end = rest.search(/\s[-–—|]\s|[.!?](\s|$)/)
  const completed = (title + (end >= 0 ? rest.slice(0, end) : rest)).trim()
  return completed.length <= 160 ? completed : title
}

function pendingTexts(article: Localizable) {
  const texts: string[] = []
  if (article.titleEn && looksUntranslated(article.title)) texts.push(fullTitle(article))
  if (article.descriptionEn && looksUntranslated(article.description)) texts.push(article.descriptionEn)
  return texts
}

// Swaps in stored translations; returns the English texts that still need one.
export async function applyThaiTranslations<T extends Localizable>(articles: T[]) {
  const store = await loadStore()
  const missing = new Set<string>()
  const localized = articles.map((article) => {
    const next = { ...article }
    if (article.titleEn && looksUntranslated(article.title)) {
      const source = fullTitle(article)
      if (store[source]) next.title = store[source]
      else missing.add(source)
    }
    if (article.descriptionEn && looksUntranslated(article.description)) {
      if (store[article.descriptionEn]) next.description = store[article.descriptionEn]
      else missing.add(article.descriptionEn)
    }
    return next
  })
  return { articles: localized, missing: Array.from(missing) }
}

async function translateBatch(texts: string[]) {
  const content = await createIntelSphereCompletion(
    [
      {
        role: "system",
        content:
          "แปลข้อความข่าวฟุตบอลภาษาอังกฤษเป็นภาษาไทยแบบเว็บข่าวกีฬาไทย อ่านลื่น กระชับ ถูกต้องตามต้นฉบับ ห้ามเพิ่มหรือตัดข้อมูล " +
          "ถ้าข้อความถูกตัดกลางประโยค ให้แปลเท่าที่มี ห้ามเดาหรือเติมส่วนที่หายไป " +
          "ใช้ชื่อทีมและนักเตะแบบที่สื่อไทยใช้ (เช่น แมนฯ ยูไนเต็ด, เชลซี, ลิเวอร์พูล) " +
          "ตอบเป็น JSON array ของสตริง จำนวนและลำดับเท่ากับที่ได้รับเท่านั้น",
      },
      { role: "user", content: JSON.stringify(texts) },
    ],
    0.2,
  )
  const parsed = content ? extractJsonPayload<unknown>(content) : null
  const list = Array.isArray(parsed) ? parsed : Array.isArray((parsed as any)?.items) ? (parsed as any).items : null
  if (!list || list.length !== texts.length) return {}
  const result: Record<string, string> = {}
  texts.forEach((text, index) => {
    const thai = String(list[index] ?? "").trim().replace(/\s+/g, " ")
    if (thai && isThaiTranslation(thai)) result[text] = thai
  })
  return result
}

// Translates and stores the given English texts (one run at a time).
export function translateAndStore(texts: string[]) {
  if (!texts.length) return Promise.resolve()
  if (running) return running
  running = (async () => {
    const store = await loadStore()
    const todo = texts.filter((text) => !store[text])
    let added = 0
    for (let index = 0; index < todo.length; index += BATCH) {
      const found = await translateBatch(todo.slice(index, index + BATCH)).catch(() => ({}))
      Object.assign(store, found)
      added += Object.keys(found).length
    }
    if (!added) return
    const entries = Object.entries(store)
    memory = Object.fromEntries(entries.slice(Math.max(0, entries.length - MAX_ENTRIES)))
    await saveLastGood(CACHE_KEY, memory).catch(() => undefined)
  })().finally(() => {
    running = null
  })
  return running
}

// Convenience for code paths that can wait: translate what is missing, then apply.
export async function localizeArticles<T extends Localizable>(articles: T[]) {
  const pending = articles.flatMap(pendingTexts)
  if (pending.length) await translateAndStore(pending)
  return (await applyThaiTranslations(articles)).articles
}
