import { readLastGood, saveLastGood } from "./last-good-cache"
import { mentionsPremierLeagueClub } from "./youtube-highlights"

// Monomax Sports holds the Premier League rights in Thailand. Its Shorts are shown only through
// YouTube's own embedded player (never downloaded or re-hosted), credited to the channel.
const CHANNEL_ID = "UCRmaC25gopUxw-EOKbNm5Gg"
const CHANNEL_NAME = "Monomax Sports"
// YouTube lists a channel's Shorts in the "UUSH" + channel-id playlist.
const SHORTS_FEED = `https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH${CHANNEL_ID.slice(2)}`
const CACHE_KEY = "youtube-pl-shorts"
const REFRESH_MS = 15 * 60 * 1000
const KEEP_DAYS = 21
const MAX_STORED = 60

export type PremierLeagueShort = {
  videoId: string
  title: string
  publishedAt: string
  channelName: string
}

const OTHER_SPORTS = /#ลีกเอิง|#ลาลีกา|#กัลโช่|#บุนเดสลีกา|เอสวีลีก|วอลเลย์|🏐|แบดมินตัน|มวย|MotoGP|F1\b|บาสเกตบอล|NBA/i
const PREMIER_LEAGUE = /พรีเมียร์\s*ลีก|premier\s*league|#PL\b/i

function decodeXml(value: string) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
}

export function isPremierLeagueShort(title: string, description: string) {
  const text = `${title}\n${description}`
  // The first line carries the clip's own tag; the rest is often a generic package ad.
  const head = `${title}\n${description.split("\n").slice(0, 3).join("\n")}`
  if (OTHER_SPORTS.test(head)) return false
  return PREMIER_LEAGUE.test(head) || mentionsPremierLeagueClub(head) || (PREMIER_LEAGUE.test(text) && mentionsPremierLeagueClub(text))
}

async function fetchShorts(): Promise<PremierLeagueShort[]> {
  const response = await fetch(SHORTS_FEED, { cache: "no-store", signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`Shorts feed returned ${response.status}`)
  const xml = await response.text()
  return Array.from(xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)).flatMap(([, entry]) => {
    const videoId = (entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1]
    const title = decodeXml((entry.match(/<title>([^<]*)<\/title>/) || [])[1] || "")
    const description = decodeXml((entry.match(/<media:description>([\s\S]*?)<\/media:description>/) || [])[1] || "")
    const publishedAt = (entry.match(/<published>([^<]+)<\/published>/) || [])[1] || ""
    if (!videoId || !isPremierLeagueShort(title, description)) return []
    return [{ videoId, title, publishedAt, channelName: CHANNEL_NAME }]
  })
}

// The feed only lists the latest 15 Shorts (mixed sports), so PL ones are accumulated in MongoDB.
export async function listPremierLeagueShorts(limit = 20) {
  const cached = await readLastGood<PremierLeagueShort[]>(CACHE_KEY)
  let stored = Array.isArray(cached?.value) ? cached.value : []
  if (!cached || Date.now() - cached.updatedAt.getTime() >= REFRESH_MS) {
    const fresh = await fetchShorts().catch(() => null)
    if (fresh) {
      const byId = new Map(stored.map((item) => [item.videoId, item]))
      for (const item of fresh) byId.set(item.videoId, item)
      const cutoff = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000
      stored = Array.from(byId.values())
        .filter((item) => new Date(item.publishedAt).getTime() >= cutoff)
        .sort((left, right) => new Date(right.publishedAt).getTime() - new Date(left.publishedAt).getTime())
        .slice(0, MAX_STORED)
      await saveLastGood(CACHE_KEY, stored)
    }
  }
  return stored.slice(0, limit)
}
