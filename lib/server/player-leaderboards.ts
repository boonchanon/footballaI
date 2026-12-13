import { footballService } from "@/app/api/football/service"
import { resolveTeamLogo } from "@/lib/team-logos"
import { teamNameTh } from "@/lib/team-names-th"

import { readLastGood, saveLastGood } from "./last-good-cache"
import { getThaiPlayerNames } from "./player-names-th"

// Season leaderboards for /players, built from the provider's `Teams` call: every squad comes
// back with per-player season stats and photos in one request. The provider's Topscorers table
// updates sooner than squad stats, so goals take the higher of the two.

export type LeaderboardPlayer = {
  id: string
  name: string
  photo: string
  team: string
  teamId: string
  teamLogo: string
  position: string
  value: number
  appearances: number
  nameTh?: string
  teamTh?: string
}

export type PlayerLeaderboards = Record<
  "goals" | "assists" | "contributions" | "rating" | "saves" | "tackles" | "keyPasses" | "penalties" | "yellowCards" | "appearances" | "shots",
  LeaderboardPlayer[]
>

type SquadPlayer = Omit<LeaderboardPlayer, "value"> & {
  goals: number
  assists: number
  rating: number
  saves: number
  tackles: number
  keyPasses: number
  penalties: number
  yellowCards: number
  redCards: number
  shots: number
}

const CACHE_KEY = "player-leaderboards:v6"
const MAX_AGE_MS = 3 * 60 * 60 * 1000
const LIST_SIZE = 10
const POSITIONS: Record<string, string> = {
  Goalkeepers: "ผู้รักษาประตู",
  Defenders: "กองหลัง",
  Midfielders: "กองกลาง",
  Forwards: "กองหน้า",
}

let memory: { at: number; value: PlayerLeaderboards } | null = null

const num = (value: unknown) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

async function loadSquads(): Promise<SquadPlayer[]> {
  const [teams, standings] = await Promise.all([
    footballService.getLeagueSquadsRaw(),
    footballService.getStandings().catch(() => [] as any[]),
  ])
  // Some squads come back without a team_name; the standings know every club by id.
  const standingNames = new Map<string, string>(standings.map((row: any) => [String(row.team?.id || ""), String(row.team?.name || "")]))

  const squads = teams.flatMap((team) => {
    const teamId = String(team.team_key || "")
    const teamName = String(team.team_name || standingNames.get(teamId) || "")
    const teamLogo = resolveTeamLogo(teamId, team.team_logo)
    return (Array.isArray(team.players) ? team.players : [])
      .filter((player: any) => player?.player_key && player?.player_name)
      .map((player: any) => ({
        id: String(player.player_key),
        name: String(player.player_name),
        photo: String(player.player_image || ""),
        team: teamName,
        teamId,
        teamLogo,
        position: POSITIONS[String(player.player_type)] || "",
        appearances: num(player.player_match_played),
        goals: num(player.player_goals),
        assists: num(player.player_assists),
        rating: num(player.player_rating),
        saves: num(player.player_saves),
        tackles: num(player.player_tackles),
        keyPasses: num(player.player_key_passes),
        penalties: num(player.player_pen_scored),
        yellowCards: num(player.player_yellow_cards),
        redCards: num(player.player_red_cards),
        shots: num(player.player_shots_total),
      }))
  })
  // Keep a compact copy so full squads stay available (e.g. to the chatbot) if the provider goes down.
  if (squads.length) {
    const compact: CachedSquadPlayer[] = squads.map(({ name, teamId, team, position, appearances, goals, assists }) => ({
      name,
      teamId,
      team,
      position,
      appearances,
      goals,
      assists,
    }))
    await saveLastGood(SQUADS_CACHE_KEY, compact).catch(() => undefined)
  }
  return squads
}

export type CachedSquadPlayer = Pick<SquadPlayer, "name" | "teamId" | "team" | "position" | "appearances" | "goals" | "assists">
const SQUADS_CACHE_KEY = "football:squads"

// Last full squad list fetched from the provider (null until one fetch has succeeded).
export async function getCachedSquads(): Promise<CachedSquadPlayer[] | null> {
  const stored = await readLastGood<CachedSquadPlayer[]>(SQUADS_CACHE_KEY).catch(() => null)
  return stored?.value?.length ? stored.value : null
}

function top(players: SquadPlayer[], pick: (player: SquadPlayer) => number, filter: (player: SquadPlayer) => boolean = () => true): LeaderboardPlayer[] {
  return players
    .filter((player) => filter(player) && pick(player) > 0)
    .sort((left, right) => pick(right) - pick(left) || left.appearances - right.appearances || left.name.localeCompare(right.name))
    .slice(0, LIST_SIZE)
    .map((player) => ({
      id: player.id,
      name: player.name,
      photo: player.photo,
      team: player.team,
      teamId: player.teamId,
      teamLogo: player.teamLogo,
      position: player.position,
      appearances: player.appearances,
      value: Math.round(pick(player) * 100) / 100,
    }))
}

async function build(): Promise<PlayerLeaderboards> {
  const [squads, scorers, involvements] = await Promise.all([
    loadSquads(),
    footballService.getTopScorers().catch(() => [] as any[]),
    footballService.getSeasonGoalInvolvements().catch(() => [] as any[]),
  ])
  if (!squads.length) throw new Error("Provider returned no squads")

  // Goals and penalties counted from this season's match events are the most current; squad
  // assists are kept when they are higher (not every match lists who made the assist).
  const fromMatches = new Map<string, { goals: number; assists: number; penalties: number }>(involvements.map((row: any) => [String(row.id), row]))
  for (const player of squads) {
    const counted = fromMatches.get(player.id)
    player.goals = counted ? counted.goals : player.goals
    player.penalties = counted ? counted.penalties : player.penalties
    player.assists = Math.max(player.assists, counted?.assists || 0)
  }

  // A player can appear twice after a mid-season transfer; keep the row with more matches.
  const unique = new Map<string, SquadPlayer>()
  for (const player of squads) {
    const existing = unique.get(player.id)
    if (!existing || player.appearances > existing.appearances) unique.set(player.id, player)
  }
  const players = Array.from(unique.values())

  // Squad rows can be stale (a transferred player still under his old club, goal counts behind),
  // so the match count decides goals and the scorer's current club. Squad data only adds the
  // photo, full name and position. Same order as the home page's top scorers.
  const goals: LeaderboardPlayer[] = scorers.slice(0, LIST_SIZE).map((row: any) => {
    const squad = unique.get(String(row.id))
    const teamId = String(row.teamId || squad?.teamId || "")
    return {
      id: String(row.id),
      name: squad?.name || String(row.name),
      photo: squad?.photo || "",
      team: String(row.teamName || squad?.team || ""),
      teamId,
      teamLogo: resolveTeamLogo(teamId, "") || squad?.teamLogo || "",
      position: squad?.position || "",
      appearances: squad?.appearances || 0,
      value: Number(row.goals) || 0,
    }
  })
  // Scorers missing from the squad lists (stale squads) still get a photo and full name.
  await Promise.all(
    goals
      .filter((entry) => !entry.photo)
      .map(async (entry) => {
        const rows = await footballService.getPlayerRowsRaw(entry.id).catch(() => [] as any[])
        const row = rows.find((item) => String(item.team_key) === entry.teamId) || rows[0]
        if (!row) return
        entry.photo = String(row.player_image || "")
        entry.name = String(row.player_name || entry.name)
        entry.position = POSITIONS[String(row.player_type)] || entry.position
        entry.appearances = num(row.player_match_played) || entry.appearances
      }),
  )
  for (const row of scorers) {
    const squad = unique.get(String(row.id))
    if (squad && row.teamId && row.teamId !== squad.teamId) {
      squad.teamId = String(row.teamId)
      squad.team = String(row.teamName)
      squad.teamLogo = resolveTeamLogo(row.teamId, "") || squad.teamLogo
    }
  }

  const maxApps = Math.max(...players.map((player) => player.appearances), 1)
  const regular = (player: SquadPlayer) => player.appearances >= Math.max(3, Math.ceil(maxApps * 0.4))

  const boards: PlayerLeaderboards = {
    goals: goals.length ? goals : top(players, (player) => player.goals),
    assists: top(players, (player) => player.assists),
    contributions: top(players, (player) => player.goals + player.assists),
    rating: top(players, (player) => player.rating, regular),
    saves: top(players, (player) => player.saves),
    tackles: top(players, (player) => player.tackles),
    keyPasses: top(players, (player) => player.keyPasses),
    penalties: top(players, (player) => player.penalties),
    yellowCards: top(players, (player) => player.yellowCards),
    appearances: top(players, (player) => player.appearances),
    // The provider leaves shots blank for most players; only show the list when it is filled in.
    shots: players.filter((player) => player.shots > 0).length >= 20 ? top(players, (player) => player.shots) : [],
  }

  const entries = Object.values(boards).flat()
  const thaiNames = await getThaiPlayerNames(entries.map((entry) => entry.name)).catch(() => ({}) as Record<string, string>)
  for (const entry of entries) {
    entry.nameTh = thaiNames[entry.name] || ""
    entry.teamTh = teamNameTh(entry.teamId, entry.team)
  }
  return boards
}

export async function getPlayerLeaderboards(): Promise<PlayerLeaderboards> {
  if (memory && Date.now() - memory.at < MAX_AGE_MS) return memory.value

  const stored = await readLastGood<PlayerLeaderboards>(CACHE_KEY).catch(() => null)
  if (stored && Date.now() - new Date(stored.updatedAt).getTime() < MAX_AGE_MS) {
    memory = { at: new Date(stored.updatedAt).getTime(), value: stored.value }
    return stored.value
  }

  try {
    const value = await build()
    memory = { at: Date.now(), value }
    await saveLastGood(CACHE_KEY, value).catch(() => undefined)
    return value
  } catch (error) {
    if (stored) return stored.value
    throw error
  }
}

type FinishedFixture = {
  teams: { home: { id: string; name: string; logo?: string }; away: { id: string; name: string; logo?: string } }
  goals: { home: number | null; away: number | null }
  status: { isFinished?: boolean }
}

// Team clean sheets this season, counted from finished fixtures.
export async function getTeamCleanSheets() {
  const fixtures = (await footballService.getFixtures({ type: "all", limit: "380" })) as FinishedFixture[]
  const teams = new Map<string, { teamId: string; teamName: string; teamNameThai: string; teamLogo: string; cleanSheets: number; played: number; conceded: number }>()

  for (const fixture of fixtures) {
    if (!fixture.status?.isFinished || fixture.goals.home === null || fixture.goals.away === null) continue
    for (const side of ["home", "away"] as const) {
      const team = fixture.teams[side]
      const against = Number(side === "home" ? fixture.goals.away : fixture.goals.home)
      const entry = teams.get(team.name) || { teamId: String(team.id), teamName: team.name, teamNameThai: teamNameTh(team.id, team.name), teamLogo: team.logo || "", cleanSheets: 0, played: 0, conceded: 0 }
      entry.played += 1
      entry.conceded += against
      if (against === 0) entry.cleanSheets += 1
      teams.set(team.name, entry)
    }
  }

  return Array.from(teams.values()).sort((left, right) => right.cleanSheets - left.cleanSheets || left.conceded - right.conceded)
}
