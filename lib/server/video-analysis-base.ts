import { connectDatabase } from "./db"
import { AppSetting } from "./models"

// The analysis service runs on a laptop whose KKU VPN address changes between sessions.
// The laptop registers its current URL here (see app/api/video-analysis-register), and the
// proxy prefers that over the env value so nobody has to edit the server's env by hand.
export const VIDEO_ANALYSIS_URL_SETTING_KEY = "video-analysis-base-url"

const envBase = (process.env.VIDEO_ANALYSIS_API_BASE_URL || process.env.NEXT_PUBLIC_VIDEO_ANALYSIS_API_BASE_URL || "https://sn-gamestate-web.onrender.com").replace(/\/$/, "")
const CACHE_MS = 30_000
const DB_TIMEOUT_MS = 3000

let cached: { value: string; expiresAt: number } | null = null

export function normalizeServiceUrl(raw: unknown) {
  if (typeof raw !== "string") return null
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null
  // Only private network addresses: the token is shared with the laptop, so even a leaked
  // token must not be able to point the proxy at an arbitrary internet host.
  const host = url.hostname
  const privateHost = /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host === "127.0.0.1" || host === "localhost"
  if (!privateHost) return null
  return `${url.protocol}//${url.host}`
}

export async function saveVideoAnalysisBase(url: string) {
  await connectDatabase()
  await AppSetting.updateOne({ key: VIDEO_ANALYSIS_URL_SETTING_KEY }, { $set: { value: { url, registeredAt: new Date().toISOString() } } }, { upsert: true })
  cached = { value: url, expiresAt: Date.now() + CACHE_MS }
}

export async function getVideoAnalysisBase() {
  if (cached && cached.expiresAt > Date.now()) return cached.value
  let value = envBase
  try {
    let timer: ReturnType<typeof setTimeout> | undefined
    const doc = await Promise.race([
      (async () => {
        await connectDatabase()
        return AppSetting.findOne({ key: VIDEO_ANALYSIS_URL_SETTING_KEY }).lean<{ value?: { url?: string } }>()
      })(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timed out")), DB_TIMEOUT_MS)
      }),
    ]).finally(() => clearTimeout(timer))
    const stored = normalizeServiceUrl(doc?.value?.url)
    if (stored) value = stored
  } catch (error) {
    console.error(`Failed to read registered video analysis URL: ${error instanceof Error ? error.message : String(error)}`)
  }
  cached = { value, expiresAt: Date.now() + CACHE_MS }
  return value
}
