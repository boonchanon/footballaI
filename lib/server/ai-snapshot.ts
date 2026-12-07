import { footballService } from "@/app/api/football/service"
import { createIntelSphereCompletion, extractJsonPayload } from "@/lib/intelsphere"

import { readLastGood, saveLastGood } from "./last-good-cache"

// AI Snapshot = facts computed from our own data + a Thai write-up by the LLM.
// Model predictions are paid content (unlocked with coins on /ai-prediction), so they are never
// part of these facts and the write-up must not guess a winner or score.
// The model is never asked to remember results; it only rewrites the facts it is given,
// and any number in its answer that is not in those facts makes us fall back to a template.

type Fixture = {
  id: string
  date: string
  teams: { home: { id: string; name: string; logo?: string }; away: { id: string; name: string; logo?: string } }
  goals: { home: number | null; away: number | null }
  status: { isLive?: boolean; isFinished?: boolean }
}

type Standing = {
  rank: number
  points: number
  team: { id: string; name: string }
  all: { played: number; win: number; draw: number; lose: number; goals: { for: number; against: number } }
  goalsDiff: number
}

export type SnapshotStory = {
  headline: string
  summary: string
  points: string[]
  watch: string
}

export type SnapshotResult<TFacts> = {
  facts: TFacts
  story: SnapshotStory
  source: "ai" | "template"
  generatedAt: string
}

const sameTeam = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase()

function isPlayed(fixture: Fixture) {
  return Boolean(fixture.status?.isFinished) && fixture.goals.home !== null && fixture.goals.away !== null
}

function resultFor(fixture: Fixture, team: string): "W" | "D" | "L" {
  const home = sameTeam(fixture.teams.home.name, team)
  const mine = Number(home ? fixture.goals.home : fixture.goals.away)
  const theirs = Number(home ? fixture.goals.away : fixture.goals.home)
  return mine > theirs ? "W" : mine === theirs ? "D" : "L"
}

const thaiDate = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short" })

const DAY_MS = 24 * 3600 * 1000

// "ไม่แพ้ 4 นัดติด", "แพ้ 2 นัดติด"... counted from the most recent match backwards.
function currentStreak(results: Array<"W" | "D" | "L">) {
  if (!results.length) return null
  const count = (test: (result: string) => boolean) => {
    let total = 0
    for (const result of results) {
      if (!test(result)) break
      total += 1
    }
    return total
  }
  const wins = count((result) => result === "W")
  const losses = count((result) => result === "L")
  const unbeaten = count((result) => result !== "L")
  const winless = count((result) => result !== "W")
  if (wins >= 2) return `ชนะ ${wins} นัดติด`
  if (losses >= 2) return `แพ้ ${losses} นัดติด`
  if (unbeaten >= 3) return `ไม่แพ้ ${unbeaten} นัดติด`
  if (winless >= 3) return `ไม่ชนะ ${winless} นัดติด`
  return null
}

function teamFacts(team: string, fixtures: Fixture[], before: number, standings: Standing[], scorers: any[], role?: "home" | "away") {
  const played = fixtures
    .filter((fixture) => isPlayed(fixture) && new Date(fixture.date).getTime() < before)
    .filter((fixture) => sameTeam(fixture.teams.home.name, team) || sameTeam(fixture.teams.away.name, team))
    .sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime())
  const last5 = played.slice(0, 5).map((fixture) => {
    const home = sameTeam(fixture.teams.home.name, team)
    return {
      date: thaiDate.format(new Date(fixture.date)),
      opponent: home ? fixture.teams.away.name : fixture.teams.home.name,
      venue: home ? "เหย้า" : "เยือน",
      score: `${home ? fixture.goals.home : fixture.goals.away}-${home ? fixture.goals.away : fixture.goals.home}`,
      result: resultFor(fixture, team),
    }
  })
  const venueGames = role
    ? played.filter((fixture) => sameTeam(role === "home" ? fixture.teams.home.name : fixture.teams.away.name, team))
    : []
  const venueResults = venueGames.map((fixture) => resultFor(fixture, team))
  const lastPlayed = played[0] ? new Date(played[0].date).getTime() : null
  const nextFixture = fixtures
    .filter((fixture) => !fixture.status?.isFinished && new Date(fixture.date).getTime() > before + 3 * 3600 * 1000)
    .filter((fixture) => sameTeam(fixture.teams.home.name, team) || sameTeam(fixture.teams.away.name, team))
    .sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime())[0]
  const row = standings.find((item) => sameTeam(item.team.name, team))
  const teamScorers = scorers.filter((item) => sameTeam(String(item.teamName || ""), team)).slice(0, 2)
  return {
    name: team,
    position: row?.rank ?? null,
    points: row?.points ?? null,
    played: row?.all.played ?? null,
    record: row ? { won: row.all.win, drawn: row.all.draw, lost: row.all.lose } : null,
    goalsFor: row?.all.goals.for ?? null,
    goalsAgainst: row?.all.goals.against ?? null,
    form: last5.map((item) => item.result).join(""),
    last5Record: {
      won: last5.filter((item) => item.result === "W").length,
      drawn: last5.filter((item) => item.result === "D").length,
      lost: last5.filter((item) => item.result === "L").length,
    },
    last5Points: last5.reduce((sum, item) => sum + (item.result === "W" ? 3 : item.result === "D" ? 1 : 0), 0),
    last5GoalsFor: last5.reduce((sum, item) => sum + Number(item.score.split("-")[0]), 0),
    last5GoalsAgainst: last5.reduce((sum, item) => sum + Number(item.score.split("-")[1]), 0),
    last5,
    streak: currentStreak(played.slice(0, 10).map((fixture) => resultFor(fixture, team))),
    cleanSheetsLast5: last5.filter((item) => item.score.endsWith("-0")).length,
    failedToScoreLast5: last5.filter((item) => item.score.startsWith("0-")).length,
    daysSinceLastMatch: lastPlayed ? Math.floor((before - lastPlayed) / DAY_MS) : null,
    ...(role
      ? {
          [role === "home" ? "homeRecordThisSeason" : "awayRecordThisSeason"]: {
            played: venueResults.length,
            won: venueResults.filter((result) => result === "W").length,
            drawn: venueResults.filter((result) => result === "D").length,
            lost: venueResults.filter((result) => result === "L").length,
          },
        }
      : {}),
    nextMatch: nextFixture
      ? {
          opponent: sameTeam(nextFixture.teams.home.name, team) ? nextFixture.teams.away.name : nextFixture.teams.home.name,
          venue: sameTeam(nextFixture.teams.home.name, team) ? "เหย้า" : "เยือน",
          date: thaiDate.format(new Date(nextFixture.date)),
        }
      : null,
    topScorers: teamScorers.map((item) => ({ name: String(item.name), goals: Number(item.goals) })),
  }
}

// ---------- numbers check ----------

function numbersIn(value: unknown, into = new Set<string>()) {
  const text = typeof value === "string" ? value : JSON.stringify(value)
  for (const match of text.match(/\d+(?:\.\d+)?/g) || []) into.add(String(Number(match)))
  return into
}

// Every number the model writes must exist in the facts (small counts like "2 ทีม" are allowed).
// Predictions are paid content: drop any write-up that forecasts a result or mentions the model.
const PREDICTION_TALK = /โมเดล|ทำนาย|คาดการณ์|คาดว่า|น่าจะ(?:ชนะ|แพ้|เสมอ|เก็บ|คว้า|บุก)|(?:มี)?โอกาส(?:ชนะ|แพ้|เสมอ)|เต็ง|ราคาต่อรอง|เปอร์เซ็นต์|สกอร์ที่/

function storyIsGrounded(story: SnapshotStory, facts: unknown) {
  const text = [story.headline, story.summary, story.watch, ...story.points].join(" ")
  if (PREDICTION_TALK.test(text)) return false
  const allowed = numbersIn(facts)
  for (let small = 0; small <= 5; small += 1) allowed.add(String(small))
  const used = numbersIn([story.headline, story.summary, story.watch, ...story.points].join(" "))
  return Array.from(used).every((value) => allowed.has(value))
}

function cleanStory(raw: any): SnapshotStory | null {
  if (!raw || typeof raw !== "object") return null
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "")
  const story = {
    headline: text(raw.headline, 120),
    summary: text(raw.summary, 600),
    points: Array.isArray(raw.points) ? raw.points.map((item: unknown) => text(item, 200)).filter(Boolean).slice(0, 4) : [],
    watch: text(raw.watch, 240),
  }
  return story.headline && story.summary ? story : null
}

async function writeStory(task: string, facts: unknown): Promise<SnapshotStory | null> {
  const content = await createIntelSphereCompletion(
    [
      {
        role: "system",
        content:
          "คุณคือนักเขียนข่าวฟุตบอลพรีเมียร์ลีกภาษาไทย เขียนจากข้อมูล FACTS ที่ได้รับเท่านั้น ห้ามเพิ่มผลการแข่งขัน ตัวเลข ชื่อนักเตะ อาการบาดเจ็บ หรือข่าวที่ไม่มีใน FACTS ห้ามทำนายหรือเดาว่าใครจะชนะ ห้ามเดาสกอร์ และห้ามพูดถึงโมเดล ผลทำนาย หรือเปอร์เซ็นต์โอกาสชนะ ถ้าข้อมูลไม่พอให้เขียนสั้นลง ใช้ชื่อทีมตามที่ให้มา ตอบเป็น JSON อย่างเดียว ไม่มี markdown",
      },
      {
        role: "user",
        content: `${task}\n\nรูปแบบคำตอบ: {"headline":"พาดหัวสั้น ไม่เกิน 12 คำ","summary":"2-3 ประโยค","points":["ประเด็นสั้น 3 ข้อ"],"watch":"1 ประโยค สิ่งที่น่าจับตา"}\n\nFACTS:\n${JSON.stringify(facts)}`,
      },
    ],
    0.3,
  )
  const story = cleanStory(content ? extractJsonPayload(content) : null)
  if (!story) return null
  return storyIsGrounded(story, facts) ? story : null
}

async function cached<T>(key: string, maxAgeMs: number, build: () => Promise<SnapshotResult<T>>) {
  const previous = await readLastGood<SnapshotResult<T>>(key)
  // Template answers are retried sooner so the AI version replaces them once the model is up.
  const ttl = previous?.value?.source === "template" ? Math.min(maxAgeMs, 10 * 60 * 1000) : maxAgeMs
  if (previous?.value && Date.now() - previous.updatedAt.getTime() < ttl) return previous.value
  const fresh = await build()
  await saveLastGood(key, fresh)
  return fresh
}

async function loadSeason() {
  const [fixtures, live, standings, scorers] = await Promise.all([
    footballService.getFixtures({ type: "all", limit: "380" }) as Promise<Fixture[]>,
    footballService.getFixtures({ type: "live" }).catch(() => []) as Promise<Fixture[]>,
    footballService.getStandings().catch(() => []) as Promise<Standing[]>,
    footballService.getTopScorers().catch(() => []),
  ])
  const byId = new Map(fixtures.map((fixture) => [String(fixture.id), fixture]))
  for (const fixture of live) byId.set(String(fixture.id), { ...byId.get(String(fixture.id)), ...fixture })
  return { fixtures: Array.from(byId.values()), standings, scorers }
}

// ---------- per match ----------

export async function buildMatchFacts(matchId: string) {
  const { fixtures, standings, scorers } = await loadSeason()
  const fixture = fixtures.find((item) => String(item.id) === String(matchId))
  if (!fixture) return null
  const kickoff = new Date(fixture.date).getTime()
  const finished = isPlayed(fixture)
  const home = fixture.teams.home.name
  const away = fixture.teams.away.name

  const headToHead = fixtures
    .filter((item) => item.id !== fixture.id && isPlayed(item) && new Date(item.date).getTime() < kickoff)
    .filter((item) => (sameTeam(item.teams.home.name, home) && sameTeam(item.teams.away.name, away)) || (sameTeam(item.teams.home.name, away) && sameTeam(item.teams.away.name, home)))
    .map((item) => ({ date: thaiDate.format(new Date(item.date)), match: `${item.teams.home.name} ${item.goals.home}-${item.goals.away} ${item.teams.away.name}` }))

  let goals: Array<{ minute: number | null; team: string; player: string; assist: string | null; note: string; scoreAfter: string }> = []
  const storyline: string[] = []
  let redCards: Array<{ minute: number | null; team: string; player: string }> = []
  let matchStats: Array<{ stat: string; home: string; away: string }> = []
  let halfTime: string | null = null
  let eventsComplete = true
  if (finished || fixture.status?.isLive) {
    const load = () =>
      Promise.all([
        footballService.getFixtureEvents(String(fixture.id)).catch(() => []) as Promise<any[]>,
        footballService.getFixtureStatistics(String(fixture.id)).catch(() => []) as Promise<any[]>,
      ])
    let [events, statistics] = await load()
    // The provider sometimes answers with no events for a moment (right after full time or on a
    // failed call). Ask once more before writing a story without the goals.
    const scoredGoals = Number(fixture.goals.home || 0) + Number(fixture.goals.away || 0)
    const goalEvents = (list: any[]) => list.filter((event) => String(event?.type) === "Goal").length
    if (goalEvents(events) < scoredGoals || !statistics.length) {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      const [retryEvents, retryStatistics] = await load()
      if (goalEvents(retryEvents) >= goalEvents(events)) events = retryEvents
      if (retryStatistics.length > statistics.length) statistics = retryStatistics
    }
    let homeGoals = 0
    let awayGoals = 0
    goals = events
      .filter((event) => String(event?.type) === "Goal")
      .sort((left, right) => Number(left?.time?.elapsed || 0) - Number(right?.time?.elapsed || 0))
      .map((event) => {
        const team = String(event?.team?.name || "")
        if (sameTeam(team, home)) homeGoals += 1
        else awayGoals += 1
        const detail = String(event?.detail || "").toLowerCase()
        return {
          minute: event?.time?.elapsed ?? null,
          team,
          player: String(event?.player?.name || ""),
          assist: event?.assist?.name ? String(event.assist.name) : null,
          note: detail.includes("pen") ? "จุดโทษ" : detail.includes("own") ? "ทำเข้าประตูตัวเอง" : "",
          scoreAfter: `${homeGoals}-${awayGoals}`,
        }
      })
    // Plain-language beats so the write-up follows the real order of the game.
    let leader: "home" | "away" | null = null
    for (const goal of goals) {
      const [h, a] = goal.scoreAfter.split("-").map(Number)
      const scorerSide = sameTeam(goal.team, home) ? "home" : "away"
      const now = h > a ? "home" : a > h ? "away" : null
      const action = !leader && now ? "ยิงนำก่อน" : leader && !now ? "ยิงตีเสมอ" : leader && now && now !== leader ? "ยิงแซงขึ้นนำ" : "ยิงทิ้งห่าง"
      storyline.push(`นาที ${goal.minute ?? "?"}: ${scorerSide === "home" ? home : away} ${action} ${goal.scoreAfter} โดย ${goal.player}${goal.note ? ` (${goal.note})` : ""}${goal.assist ? ` แอสซิสต์ ${goal.assist}` : ""}`)
      leader = now
    }
    const firstHalf = goals.filter((goal) => Number(goal.minute || 0) <= 45)
    eventsComplete = goals.length === scoredGoals
    // Only state a half-time score when every goal is accounted for; otherwise it may be wrong.
    halfTime = finished && eventsComplete ? `${firstHalf.filter((goal) => sameTeam(goal.team, home)).length}-${firstHalf.filter((goal) => !sameTeam(goal.team, home)).length}` : null
    redCards = events
      .filter((event) => String(event?.type) === "Card" && /red/i.test(String(event?.detail || "")))
      .map((event) => ({ minute: event?.time?.elapsed ?? null, team: String(event?.team?.name || ""), player: String(event?.player?.name || "") }))
    const wanted: Record<string, string> = {
      "Ball Possession": "ครองบอล",
      "Shots Total": "ยิงทั้งหมด",
      "Shots On Goal": "ยิงเข้ากรอบ",
      Corners: "เตะมุม",
      Saves: "เซฟของผู้รักษาประตู",
      "Yellow Cards": "ใบเหลือง",
    }
    matchStats = statistics
      .filter((row) => wanted[String(row?.type)])
      .map((row) => ({ stat: wanted[String(row.type)], home: String(row.home ?? ""), away: String(row.away ?? "") }))
  }

  return {
    match: {
      id: String(fixture.id),
      home,
      away,
      kickoff: new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(fixture.date)),
      phase: finished ? "finished" : fixture.status?.isLive ? "live" : "upcoming",
      score: finished || fixture.status?.isLive ? `${fixture.goals.home}-${fixture.goals.away}` : null,
      halfTime,
      eventsComplete,
      storyline,
      goals,
      redCards,
      stats: matchStats,
    },
    home: teamFacts(home, fixtures, kickoff, standings, scorers, "home"),
    away: teamFacts(away, fixtures, kickoff, standings, scorers, "away"),
    headToHeadThisSeason: headToHead,
  }
}

type MatchFacts = NonNullable<Awaited<ReturnType<typeof buildMatchFacts>>>

function formLine(team: MatchFacts["home"]) {
  if (!team.last5.length) return `${team.name} ยังไม่มีผลการแข่งขันฤดูกาลนี้`
  const wins = team.last5.filter((item) => item.result === "W").length
  return `${team.name} ${team.last5.length} นัดหลังสุดชนะ ${wins} นัด เก็บ ${team.last5Points} แต้ม ยิง ${team.last5GoalsFor} เสีย ${team.last5GoalsAgainst}`
}

function matchTemplate(facts: MatchFacts): SnapshotStory {
  const { match, home, away } = facts
  const position = (team: MatchFacts["home"]) => (team.position ? `อันดับ ${team.position} (${team.points} แต้ม)` : "")
  if (match.phase === "finished") {
    return {
      headline: `${match.home} ${match.score} ${match.away}`,
      summary: `จบเกม ${match.home} ${match.score} ${match.away}${match.halfTime ? ` (ครึ่งแรก ${match.halfTime})` : ""}`,
      points: match.storyline.length ? match.storyline.slice(0, 4) : [formLine(home), formLine(away)],
      watch: home.nextMatch ? `นัดต่อไป ${home.name} พบ ${home.nextMatch.opponent} (${home.nextMatch.date})` : "",
    }
  }
  return {
    headline: `${match.home} พบ ${match.away}`,
    summary: `${match.home} ${position(home)} เปิดบ้านรับ ${match.away} ${position(away)}`.replace(/\s+/g, " ").trim(),
    points: [
      formLine(home),
      formLine(away),
      ...(home.daysSinceLastMatch !== null && away.daysSinceLastMatch !== null
        ? [`พักมา ${home.name} ${home.daysSinceLastMatch} วัน / ${away.name} ${away.daysSinceLastMatch} วัน`]
        : []),
    ],
    watch: home.topScorers[0] ? `${home.topScorers[0].name} ยิงไปแล้ว ${home.topScorers[0].goals} ประตู` : "",
  }
}

export async function getMatchSnapshot(matchId: string) {
  const facts = await buildMatchFacts(matchId)
  if (!facts) return null
  // A new key per phase/score, so the story is rewritten after kickoff and at full time.
  const key = `ai-snap:v3:match:${facts.match.id}:${facts.match.phase}:${facts.match.score || "-"}`
  // Without every goal event the write-up is thin, so look again in a few minutes.
  const maxAge = !facts.match.eventsComplete
    ? 3 * 60 * 1000
    : facts.match.phase === "finished"
      ? 30 * 24 * 3600 * 1000
      : facts.match.phase === "live"
        ? 10 * 60 * 1000
        : 6 * 3600 * 1000
  return cached<MatchFacts>(key, maxAge, async () => {
    const task =
      facts.match.phase === "finished"
        ? [
            "เขียนสรุปหลังเกมแบบเล่าเรื่องตามลำดับเหตุการณ์ใน match.storyline: ใครยิงนำก่อน นาทีไหน ใครตีเสมอหรือพลิกแซง และจบอย่างไร (บอก halfTime ด้วยถ้ามี)",
            "ใช้ match.stats (ครองบอล ยิงเข้ากรอบ เซฟ) อธิบายว่าเกมเป็นอย่างไร เช่น ทีมไหนบุกมากกว่าแต่ยิงไม่เข้า และพูดถึงใบแดงถ้ามี",
            "ปิดท้ายด้วยผลต่ออันดับ/ฟอร์มของทั้งสองทีม ส่วน watch ให้บอกนัดต่อไปของทั้งสองทีมจาก nextMatch",
            "ถ้า storyline ว่าง ให้สรุปจากสกอร์และสถิติเท่านั้น ห้ามแต่งชื่อคนยิง",
          ].join(" ")
        : facts.match.phase === "live"
          ? "เขียนสรุประหว่างเกม: สกอร์ตอนนี้ ลำดับประตูจาก match.storyline และสถิติในเกม ห้ามเดาผลสุดท้าย"
          : [
              "เขียนพรีวิวก่อนเกมเรื่องความพร้อมของทั้งสองทีม:",
              "ฟอร์ม 5 นัดหลังสุด (บอกว่านัดล่าสุดเจอใคร ผลอย่างไร) และ streak ถ้ามี,",
              "สถิติเหย้าของเจ้าบ้าน (homeRecordThisSeason) และสถิติเยือนของทีมเยือน (awayRecordThisSeason),",
              "จำนวนวันพักนับจากนัดล่าสุด (daysSinceLastMatch),",
              "เกมรับจาก cleanSheetsLast5 และเกมรุกจาก failedToScoreLast5 / last5GoalsFor, ดาวยิงของทีม, สถิติที่เจอกันในฤดูกาลนี้ถ้ามี",
              "เราไม่มีข้อมูลอาการบาดเจ็บ ห้ามพูดถึง ไม่ต้องสรุปว่าใครได้เปรียบหรือใครจะชนะ",
            ].join(" ")
    const story = await writeStory(task, facts)
    return { facts, story: story || matchTemplate(facts), source: story ? "ai" : "template", generatedAt: new Date().toISOString() }
  })
}

// ---------- league ----------

export async function buildLeagueFacts() {
  const { fixtures, standings, scorers } = await loadSeason()
  const now = Date.now()
  const table = standings.map((row) => ({ position: row.rank, team: row.team.name, played: row.all.played, points: row.points, goalDifference: row.goalsDiff }))
  const teams = table.map((row) => row.team)
  const forms = teams
    .map((team) => teamFacts(team, fixtures, now, [], []))
    .map((team) => ({ team: team.name, form: team.form, last5Points: team.last5Points }))
    .sort((left, right) => right.last5Points - left.last5Points)

  const recent = fixtures
    .filter((fixture) => isPlayed(fixture) && now - new Date(fixture.date).getTime() < 7 * 24 * 3600 * 1000)
    .sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime())
    .slice(0, 10)
  const upcoming = fixtures
    .filter((fixture) => !fixture.status?.isFinished && new Date(fixture.date).getTime() > now - 3 * 3600 * 1000)
    .sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime())
    .slice(0, 10)
  const upcomingWithModel = await Promise.all(
    upcoming.map(async (fixture) => {
      return {
        id: String(fixture.id),
        match: `${fixture.teams.home.name} vs ${fixture.teams.away.name}`,
        kickoff: new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(fixture.date)),
        homePosition: table.find((row) => sameTeam(row.team, fixture.teams.home.name))?.position ?? null,
        awayPosition: table.find((row) => sameTeam(row.team, fixture.teams.away.name))?.position ?? null,
      }
    }),
  )

  return {
    table: table.slice(0, 20),
    leader: table[0] || null,
    gapTopTwo: table[0] && table[1] ? table[0].points - table[1].points : null,
    bestForm: forms.slice(0, 3),
    worstForm: forms.slice(-3).reverse(),
    topScorers: scorers.slice(0, 5).map((row: any) => ({ name: String(row.name), team: String(row.teamName), goals: Number(row.goals) })),
    recentResults: recent.map((fixture) => ({ date: thaiDate.format(new Date(fixture.date)), match: `${fixture.teams.home.name} ${fixture.goals.home}-${fixture.goals.away} ${fixture.teams.away.name}` })),
    upcoming: upcomingWithModel,
  }
}

type LeagueFacts = Awaited<ReturnType<typeof buildLeagueFacts>>

function leagueTemplate(facts: LeagueFacts): SnapshotStory {
  const scorer = facts.topScorers[0]
  return {
    headline: facts.leader ? `${facts.leader.team} นำฝูงด้วย ${facts.leader.points} แต้ม` : "ภาพรวมพรีเมียร์ลีก",
    summary: [
      facts.leader && facts.gapTopTwo !== null ? `${facts.leader.team} อยู่จ่าฝูง ห่างอันดับ 2 อยู่ ${facts.gapTopTwo} แต้ม` : "",
      facts.bestForm[0] ? `ทีมฟอร์มดีสุด 5 นัดหลังคือ ${facts.bestForm[0].team} (${facts.bestForm[0].last5Points} แต้ม)` : "",
    ]
      .filter(Boolean)
      .join(" "),
    points: [
      ...(scorer ? [`ดาวซัลโว: ${scorer.name} (${scorer.team}) ${scorer.goals} ประตู`] : []),
      ...(facts.worstForm[0] ? [`ฟอร์มแย่สุด: ${facts.worstForm[0].team} เก็บ ${facts.worstForm[0].last5Points} แต้มจาก 5 นัด`] : []),
    ],
    watch: facts.upcoming[0] ? `นัดถัดไป: ${facts.upcoming[0].match}` : "",
  }
}

export async function getLeagueSnapshot() {
  const facts = await buildLeagueFacts()
  const latest = facts.recentResults[0]?.match || "none"
  // Rewritten when a new result comes in, or at most every 3 hours.
  const key = `ai-snap:v2:league:${Buffer.from(latest).toString("base64").slice(0, 40)}`
  return cached<LeagueFacts>(key, 3 * 3600 * 1000, async () => {
    const story = await writeStory(
      "เขียนสรุปภาพรวมพรีเมียร์ลีกสัปดาห์นี้: ใครนำฝูงและห่างแค่ไหน ทีมฟอร์มร้อนแรง/ตกต่ำ ผลนัดที่น่าสนใจล่าสุด ดาวซัลโว และใน watch ให้เลือก 1 คู่จาก upcoming ที่น่าดูที่สุดพร้อมเหตุผลจากอันดับ/ฟอร์ม โดยไม่เดาผล",
      facts,
    )
    return { facts, story: story || leagueTemplate(facts), source: story ? "ai" : "template", generatedAt: new Date().toISOString() }
  })
}
