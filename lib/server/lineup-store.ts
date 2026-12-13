import { footballService } from "@/app/api/football/service"

import { connectDatabase } from "./db"
import { readLastGood, saveLastGood } from "./last-good-cache"
import { AppSetting } from "./models"

// Starting line-ups kept in MongoDB once fetched, so they stay available after the match page is
// closed or when the provider is down. One compact record per fixture under "cache:lineup:<id>".

export type StoredSide = {
  teamId: string
  formation: string
  coach: string
  startXI: Array<{ name: string; number: number; pos: string }>
  substitutes: string[]
}

export type StoredLineup = { fixtureId: string; kickoff: string; final: boolean; home: StoredSide; away: StoredSide }

type FixtureLike = {
  id: string | number
  date: string
  teams: { home: { id?: string | number }; away: { id?: string | number } }
  status?: { isFinished?: boolean; isLive?: boolean }
}

const key = (fixtureId: string) => `lineup:${fixtureId}`

export async function getStoredLineup(fixtureId: string) {
  return (await readLastGood<StoredLineup>(key(fixtureId)).catch(() => null))?.value || null
}

function compactSide(side: any, teamId: string): StoredSide {
  return {
    teamId,
    formation: String(side?.formation || ""),
    coach: String(side?.coach?.name || ""),
    startXI: (Array.isArray(side?.startXI) ? side.startXI : [])
      .map((item: any) => ({ name: String(item?.player?.name || ""), number: Number(item?.player?.number || 0), pos: String(item?.player?.pos || "") }))
      .filter((player: { name: string }) => player.name),
    substitutes: (Array.isArray(side?.substitutes) ? side.substitutes : []).map((item: any) => String(item?.player?.name || "")).filter(Boolean),
  }
}

// Fetches from the provider and stores the result. Line-ups of finished matches never change, so
// those are stored as final and never fetched again; pre-match ones are refreshed on later calls.
export async function fetchAndStoreLineup(fixture: FixtureLike): Promise<StoredLineup | null> {
  const fixtureId = String(fixture.id)
  const stored = await getStoredLineup(fixtureId)
  if (stored?.final) return stored
  const sides = (await footballService.getFixtureLineups(fixtureId).catch(() => [])) as any[]
  if (sides.length < 2 || !sides[0]?.startXI?.length || !sides[1]?.startXI?.length) return stored
  const lineup: StoredLineup = {
    fixtureId,
    kickoff: String(fixture.date),
    final: Boolean(fixture.status?.isFinished),
    home: compactSide(sides[0], String(fixture.teams.home.id)),
    away: compactSide(sides[1], String(fixture.teams.away.id)),
  }
  await saveLastGood(key(fixtureId), lineup)
  return lineup
}

// Every stored line-up of the season (at most 380 small records).
export async function listStoredLineups(): Promise<StoredLineup[]> {
  await connectDatabase()
  const docs = await AppSetting.find({ key: /^cache:lineup:/ }, { value: 1 }).lean<Array<{ value?: StoredLineup }>>()
  return docs.flatMap((doc) => (doc.value?.home && doc.value?.away ? [doc.value] : []))
}

let lastSync = 0

// Stores line-ups of finished matches that are still missing, a few per run. Called in the
// background (at most every 30 minutes) so new rounds are captured without a separate job.
export async function syncMissingLineups(fixtures: FixtureLike[], options: { maxFetches?: number; force?: boolean } = {}) {
  if (!options.force && Date.now() - lastSync < 30 * 60 * 1000) return { fetched: 0, stored: 0 }
  lastSync = Date.now()
  const have = new Set((await listStoredLineups()).filter((item) => item.final).map((item) => item.fixtureId))
  const missing = fixtures
    .filter((fixture) => fixture.status?.isFinished && !have.has(String(fixture.id)))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, options.maxFetches ?? 10)
  let stored = 0
  for (const fixture of missing) {
    if (await fetchAndStoreLineup(fixture).catch(() => null)) stored += 1
  }
  return { fetched: missing.length, stored }
}
