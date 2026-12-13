import { connectDatabase } from "./db"
import { readLastGood, saveLastGood } from "./last-good-cache"
import { AppSetting } from "./models"

// Highlights are only ever embedded (played from YouTube), never downloaded, and only from
// channels that hold Premier League rights in Thailand, so every clip shown is the rights
// holder's own upload. Add channels with HIGHLIGHT_CHANNEL_IDS (comma separated) if needed.
const DEFAULT_CHANNELS = [{ id: "UCRmaC25gopUxw-EOKbNm5Gg", name: "Monomax Sports" }]

// The rights holder's own "all Premier League highlights" playlist. Its feed holds only PL clips,
// so its 15 latest entries reach back about a week, while the channel feed (mostly other sports)
// covers only a few hours. Entries are still kept only if uploaded by an allowed channel.
// Add playlists with HIGHLIGHT_PLAYLIST_IDS (comma separated) if needed.
const DEFAULT_PLAYLISTS = ["PLkZkw2anjGlTOgvJubGp8puOf6jtyHPxH"]

function allowedPlaylists() {
  const extra = String(process.env.HIGHLIGHT_PLAYLIST_IDS || "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => /^PL[\w-]{16,40}$/.test(value))
  return [...new Set([...DEFAULT_PLAYLISTS, ...extra])]
}

function allowedChannels() {
  const extra = String(process.env.HIGHLIGHT_CHANNEL_IDS || "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => /^UC[\w-]{22}$/.test(value))
    .map((id) => ({ id, name: "" }))
  const seen = new Set<string>()
  return [...DEFAULT_CHANNELS, ...extra].filter((channel) => (seen.has(channel.id) ? false : (seen.add(channel.id), true)))
}

export type HighlightVideo = {
  videoId: string
  title: string
  channelId: string
  channelName: string
  publishedAt: string
}

type MatchInfo = { id: string; home: string; away: string; kickoff: string }

const FEED_CACHE = "youtube-highlight-feed"
const FEED_REFRESH_MS = 15 * 60 * 1000
const MISS_RETRY_MS = 6 * 60 * 60 * 1000
const MAX_STORED = 400

// ---------- title matching ----------

const ALIASES: Record<string, string[]> = {
  wolves: ["wolverhampton", "wolves"],
  spurs: ["tottenham"],
  "man city": ["manchester city"],
  "man utd": ["manchester united"],
  "man united": ["manchester united"],
  "manchester utd": ["manchester united"],
  "nott'm forest": ["nottingham"],
  "nottingham forest": ["nottingham"],
  newcastle: ["newcastle"],
  brighton: ["brighton"],
}

// Monomax titles some clips in Thai ("เอฟเวอร์ตัน vs ลิเวอร์พูล"), so each team also has Thai
// spellings. Thai has no word gaps, so these are substring patterns kept specific enough that
// Manchester City / Manchester United / Leeds United never collide.
const THAI_NAMES: Record<string, RegExp> = {
  arsenal: /อาร์เซน่?อล/,
  "aston villa": /แอสตัน\s*วิลล่า|วิลล่า/,
  bournemouth: /บอร์นมั[ธท]/,
  brentford: /เบรนท์?ฟอร์ด/,
  brighton: /ไบรท์?ตัน/,
  burnley: /เบิร์นลี่?ย์?/,
  chelsea: /เชลซี/,
  coventry: /โคเวนทรี/,
  "crystal palace": /คริสตัล\s*พาเลซ|พาเลซ/,
  everton: /เอฟเวอร์ตัน/,
  fulham: /ฟูแล่?ม/,
  hull: /ฮัลล์/,
  ipswich: /อิปสวิช/,
  leeds: /ลีดส์/,
  leicester: /เลสเตอร์/,
  liverpool: /ลิเวอร์พูล/,
  "manchester city": /แมน(?:เชสเตอร์|ฯ)?\s*ซิตี้/,
  "manchester united": /แมน(?:เชสเตอร์|ฯ)?\s*(?:ยูไนเต็ด|ยูฯ)/,
  newcastle: /นิวคาสเซิ่?ล/,
  nottingham: /น็?อ[ตท]ติ้?งแฮม|ฟอเรสต์/,
  southampton: /เซาท์?แธมป์ตัน/,
  sunderland: /ซันเดอร์แลนด์/,
  tottenham: /ท็อตแน่?ม|สเปอร์ส/,
  "west ham": /เวสต์\s*แฮม/,
  wolverhampton: /วูล์ฟ/,
}

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&amp;/g, "&")
    .replace(/\butd\b/g, "united")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

// Every word of the team name (after aliases) must appear in that side of the title,
// so "Manchester City" never matches a "Manchester United" clip.
function teamMatches(team: string, rawSide: string) {
  const side = normalize(rawSide)
  const name = normalize(team)
  const candidates = ALIASES[name] || [name]
  return candidates.some((candidate) => {
    const english = candidate
      .split(" ")
      .filter((word) => word && !["fc", "afc", "the"].includes(word))
      .every((word) => new RegExp(`(^| )${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`).test(side))
    return english || Boolean(THAI_NAMES[candidate]?.test(rawSide))
  })
}

function titleMatches(title: string, match: MatchInfo) {
  const raw = title.replace(/&amp;/g, "&")
  if (!/highlight/i.test(raw) || !/premier\s*league/i.test(raw)) return false
  // Titles use "vs" or the Thai "พบ" between the teams.
  const [left, right] = raw.split(/\s+(?:vs?\.?|พบ)\s+/i)
  if (!left || !right) return false
  return teamMatches(match.home, left) && teamMatches(match.away, right)
}

function publishedInWindow(publishedAt: string, kickoff: string) {
  const published = new Date(publishedAt).getTime()
  const start = new Date(kickoff).getTime()
  if (!Number.isFinite(published) || !Number.isFinite(start)) return false
  // Clips go up shortly after full time; allow a few days for late uploads.
  return published >= start && published <= start + 5 * 24 * 60 * 60 * 1000
}

// ---------- sources ----------

function decodeXml(value: string) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
}

async function fetchChannelFeed(channel: { id: string; name: string }): Promise<HighlightVideo[]> {
  const response = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channel.id}`, { cache: "no-store" })
  if (!response.ok) throw new Error(`YouTube feed ${channel.id} returned ${response.status}`)
  const xml = await response.text()
  const feedName = decodeXml((xml.match(/<title>([^<]*)<\/title>/) || [])[1] || channel.name)
  return Array.from(xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)).flatMap(([, entry]) => {
    const videoId = (entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1]
    const title = decodeXml((entry.match(/<title>([^<]*)<\/title>/) || [])[1] || "")
    const publishedAt = (entry.match(/<published>([^<]+)<\/published>/) || [])[1] || ""
    if (!videoId || !/highlight/i.test(title)) return []
    return [{ videoId, title, channelId: channel.id, channelName: channel.name || feedName, publishedAt }]
  })
}

async function fetchPlaylistFeed(playlistId: string): Promise<HighlightVideo[]> {
  const response = await fetch(`https://www.youtube.com/feeds/videos.xml?playlist_id=${playlistId}`, { cache: "no-store" })
  if (!response.ok) throw new Error(`YouTube playlist feed ${playlistId} returned ${response.status}`)
  const xml = await response.text()
  const channels = new Map(allowedChannels().map((channel) => [channel.id, channel.name]))
  return Array.from(xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)).flatMap(([, entry]) => {
    const videoId = (entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1]
    const channelId = (entry.match(/<yt:channelId>([^<]+)<\/yt:channelId>/) || [])[1] || ""
    const title = decodeXml((entry.match(/<title>([^<]*)<\/title>/) || [])[1] || "")
    const publishedAt = (entry.match(/<published>([^<]+)<\/published>/) || [])[1] || ""
    // Only uploads by an allowed (rights holder) channel, even if a playlist lists others.
    if (!videoId || !channels.has(channelId) || !/highlight/i.test(title)) return []
    const author = decodeXml((entry.match(/<author>\s*<name>([^<]*)<\/name>/) || [])[1] || "")
    return [{ videoId, title, channelId, channelName: channels.get(channelId) || author, publishedAt }]
  })
}

// A channel feed only lists its latest 15 uploads, so highlight entries are accumulated in
// MongoDB on every refresh and matched from there.
async function loadHighlightFeed() {
  const cached = await readLastGood<HighlightVideo[]>(FEED_CACHE)
  const stored = Array.isArray(cached?.value) ? cached.value : []
  if (cached && Date.now() - cached.updatedAt.getTime() < FEED_REFRESH_MS) return stored

  const fresh = (
    await Promise.all([
      ...allowedChannels().map((channel) => fetchChannelFeed(channel).catch(() => [] as HighlightVideo[])),
      ...allowedPlaylists().map((playlist) => fetchPlaylistFeed(playlist).catch(() => [] as HighlightVideo[])),
    ])
  ).flat()
  const byId = new Map(stored.map((video) => [video.videoId, video]))
  for (const video of fresh) byId.set(video.videoId, video)
  const merged = Array.from(byId.values())
    .sort((left, right) => new Date(right.publishedAt).getTime() - new Date(left.publishedAt).getTime())
    .slice(0, MAX_STORED)
  await saveLastGood(FEED_CACHE, merged)
  return merged
}

// Optional: with YOUTUBE_API_KEY set, older matches that already fell out of the feeds can
// still be found by searching the allowed channels (about 100 quota units per search).
async function searchWithApi(match: MatchInfo): Promise<HighlightVideo | null> {
  const key = process.env.YOUTUBE_API_KEY?.trim()
  if (!key) return null
  for (const channel of allowedChannels()) {
    const params = new URLSearchParams({
      part: "snippet",
      channelId: channel.id,
      q: `${match.home} ${match.away} highlights`,
      type: "video",
      order: "relevance",
      maxResults: "10",
      publishedAfter: new Date(match.kickoff).toISOString(),
      key,
    })
    const response = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`, { cache: "no-store" })
    if (!response.ok) continue
    const payload = await response.json()
    for (const item of Array.isArray(payload?.items) ? payload.items : []) {
      const video: HighlightVideo = {
        videoId: String(item?.id?.videoId || ""),
        title: decodeXml(String(item?.snippet?.title || "")),
        channelId: channel.id,
        channelName: String(item?.snippet?.channelTitle || channel.name),
        publishedAt: String(item?.snippet?.publishedAt || ""),
      }
      if (video.videoId && titleMatches(video.title, match) && publishedInWindow(video.publishedAt, match.kickoff)) return video
    }
  }
  return null
}

// The owner can switch off embedding per video; oEmbed answers 401/404 in that case.
async function isEmbeddable(videoId: string) {
  try {
    const response = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`, {
      cache: "no-store",
    })
    return response.ok
  } catch {
    return false
  }
}

type StoredResult = { video: HighlightVideo | null; checkedAt: string }

export async function findMatchHighlight(match: MatchInfo): Promise<HighlightVideo | null> {
  const resultKey = `highlight:${match.id}`
  const previous = await readLastGood<StoredResult>(resultKey)
  if (previous?.value?.video) return previous.value.video
  if (previous?.value && Date.now() - new Date(previous.value.checkedAt).getTime() < MISS_RETRY_MS) {
    // A recent miss: only re-check the (cheap, cached) feed, not the API.
    const feed = await loadHighlightFeed()
    const hit = feed.find((video) => titleMatches(video.title, match) && publishedInWindow(video.publishedAt, match.kickoff))
    if (hit && (await isEmbeddable(hit.videoId))) {
      await saveLastGood(resultKey, { video: hit, checkedAt: new Date().toISOString() })
      return hit
    }
    return null
  }

  const feed = await loadHighlightFeed()
  let video = feed.find((item) => titleMatches(item.title, match) && publishedInWindow(item.publishedAt, match.kickoff)) || null
  if (!video) video = await searchWithApi(match).catch(() => null)
  if (video && !(await isEmbeddable(video.videoId))) video = null

  await saveLastGood(resultKey, { video, checkedAt: new Date().toISOString() })
  return video
}

// Called on a schedule (see the VM's pm2 "highlight-feed" job) so clips are captured even
// when nobody opens a match page before they drop out of the 15-item channel feed.
export async function refreshHighlightFeed() {
  const feed = await loadHighlightFeed()
  return { stored: feed.length, latest: feed[0]?.publishedAt || null }
}

// Latest matches that already have a stored highlight, newest clip first (for the home page).
export async function listRecentHighlights(limit = 8) {
  await connectDatabase()
  const docs = await AppSetting.find({ key: /^cache:highlight:/, "value.video.videoId": { $exists: true } })
    .sort({ "value.video.publishedAt": -1 })
    .limit(limit)
    .lean<Array<{ key: string; value: StoredResult }>>()
  return docs.flatMap((doc) => (doc.value?.video ? [{ matchId: doc.key.replace("cache:highlight:", ""), video: doc.value.video }] : []))
}

// True when Thai text names a Premier League club (used to pick PL clips from mixed feeds).
export function mentionsPremierLeagueClub(text: string) {
  return Object.values(THAI_NAMES).some((pattern) => pattern.test(text))
}

export const __testing = { titleMatches, publishedInWindow, fetchPlaylistFeed }
