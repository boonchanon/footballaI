import { footballService } from "@/app/api/football/service"
import { getCachedSquads, getPlayerLeaderboards, type CachedSquadPlayer, type LeaderboardPlayer, type PlayerLeaderboards } from "@/lib/server/player-leaderboards"
import { teamNameTh } from "@/lib/team-names-th"

import { getDisplayTeamName, type CsvPrediction } from "@/lib/premier-league-predictions"
import { findPremierLeaguePrediction } from "@/lib/server/premier-league-predictions"

import type { ChatViewer } from "./chatbot-user"
import { buildMatchFacts } from "./ai-snapshot"
import { followUps, previewSection, previewTarget, whatIfSection } from "./chatbot-insights"
import { readLastGood } from "./last-good-cache"
import { fetchAndStoreLineup, getStoredLineup, listStoredLineups, syncMissingLineups, type StoredLineup } from "./lineup-store"

// Facts the chatbot may use, as compact Thai text. The model is told to answer only from this,
// so everything it says about scores, tables and players comes from the site's own data.
// Paid AI predictions are included only for fixtures this user has already unlocked.

const TZ = "Asia/Bangkok"
const dateFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" })
const timeFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })
const todayFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })

const DAY = 24 * 60 * 60 * 1000

// Nicknames Thai fans use, keyed by provider team id.
const NICKNAMES: Record<string, string[]> = {
  "80": ["แมนซิตี้", "แมนซิ", "เรือใบ", "city", "mancity"],
  "84": ["หงส์", "หงส์แดง", "ลิเวอร์", "pool"],
  "88": ["สิงห์", "สิงห์บลู", "สิงโต"],
  "102": ["แมนยู", "ผีแดง", "ปีศาจแดง", "manu", "man u", "man utd"],
  "141": ["ปืน", "ปืนใหญ่", "อาร์เซน่อล", "gunners"],
  "164": ["สเปอร์ส", "ไก่", "ไก่เดือย", "spurs"],
  "3071": ["เชอร์รี่", "บอร์นมัท"],
  "3073": ["ท็อฟฟี่", "ทอฟฟี่"],
  "3079": ["นกนางนวล", "ไบรตัน"],
  "3085": ["กระท่อม", "ฟูแล่ม"],
  "3086": ["ผึ้ง", "เบรนท์ฟอร์ด"],
  "3088": ["วิลล่า", "วิลลา", "สิงห์ผงาด", "villa"],
  "3089": ["ฟอเรสต์", "ป่า", "เจ้าป่า", "forest"],
  "3094": ["โคเวนทรี", "สกาย บลูส์"],
  "3100": ["สาลิกา", "นิวคาสเซิ่ล", "toon"],
  "3103": ["ยูงทอง", "ลีดส์"],
  "3111": ["แมวดำ"],
  "3119": ["เสือ", "ฮัลล์"],
  "3121": ["ม้าไถ", "อิปสวิช"],
  "3429": ["ปราสาท", "พาเลซ", "อินทรี", "palace"],
}

type Fixture = {
  id: string | number
  date: string
  round?: string
  teams: { home: { id?: string | number; name: string; nameEn?: string }; away: { id?: string | number; name: string; nameEn?: string } }
  goals: { home: number | null; away: number | null }
  status: { isLive?: boolean; isFinished?: boolean; elapsed?: number | null }
}

type StandingRow = {
  rank: number
  points: number
  goalsDiff: number
  form?: string
  team: { id: string; name: string }
  all: { played: number; win: number; draw: number; lose: number; goals: { for: number; against: number } }
}

function thaiName(team: { id?: string | number; name: string }) {
  const th = teamNameTh(team.id, team.name)
  return th && th !== team.name ? `${th} (${team.name})` : team.name
}

function fixtureLine(fixture: Fixture) {
  const date = new Date(fixture.date)
  const when = `${dateFormatter.format(date)} ${timeFormatter.format(date)} น.`
  const home = thaiName(fixture.teams.home)
  const away = thaiName(fixture.teams.away)
  if (fixture.status?.isLive) {
    return `${when} สด นาที ${fixture.status.elapsed ?? "?"}: ${home} ${fixture.goals.home ?? 0}-${fixture.goals.away ?? 0} ${away}`
  }
  if (fixture.status?.isFinished) {
    return `${when} จบแล้ว: ${home} ${fixture.goals.home ?? 0}-${fixture.goals.away ?? 0} ${away}`
  }
  return `${when} ยังไม่แข่ง: ${home} vs ${away}`
}

// Folds Thai spelling variants fans type: tone marks, silent letters (ร์, ท์) and ธ/ท.
function foldThai(text: string) {
  // "เเ" (two sara e) is a very common way to type "แ".
  return text.replace(/เเ/g, "แ").replace(/.์/g, "").replace(/[็-๋]/g, "").replace(/ธ/g, "ท").replace(/[ศษ]/g, "ส")
}

function normalize(text: string) {
  return foldThai(text.toLowerCase()).replace(/[\s.\-_]+/g, "")
}

function editDistance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1))
      diagonal = above
    }
  }
  return row[b.length]
}

const tolerance = (name: string) => (name.length >= 7 ? 2 : 1)

// Thai is typed without spaces ("ซันเดอเเลนหล่ะ"), so Thai names are also compared against every
// stretch of the question of about the same length.
function thaiWindowMatch(text: string, name: string) {
  if (name.length < 5 || !/[\u0E00-\u0E7F]/.test(name)) return false
  const source = text.slice(-600)
  const limit = tolerance(name)
  for (let size = name.length - limit; size <= name.length + limit; size++) {
    if (size < 4) continue
    for (let start = 0; start + size <= source.length; start++) {
      if (editDistance(source.slice(start, start + size), name) <= limit) return true
    }
  }
  return false
}

// Result the user supposes for each named team ("อาร์เซนอลแพ้ ซิตี้ชนะ"): the words between a team's
// name and the next team's name. Teams whose name is not found as written get no result.
export function supposedResults(question: string, rows: StandingRow[]) {
  const text = normalize(question)
  const positions: Array<{ id: string; start: number; end: number }> = []
  for (const row of rows) {
    const names = [row.team.name, teamNameTh(row.team.id, row.team.name), ...(NICKNAMES[String(row.team.id)] || [])].map((name) => normalize(name || "")).filter((name) => name.length >= 2)
    let best: { start: number; end: number } | null = null
    for (const name of names) {
      const at = text.indexOf(name)
      if (at >= 0 && (!best || at < best.start)) best = { start: at, end: at + name.length }
    }
    if (best) positions.push({ id: String(row.team.id), ...best })
  }
  // Fans often say just "ซิตี้" for Manchester City; only when it is not part of another club's
  // name such as "ฮัลล์ ซิตี้".
  const city = rows.find((row) => String(row.team.id) === "80")
  if (city && !positions.some((item) => item.id === "80")) {
    for (let at = text.indexOf("ซิตี"); at >= 0; at = text.indexOf("ซิตี", at + 1)) {
      if (!positions.some((item) => at >= item.start && at < item.end)) {
        positions.push({ id: "80", start: at, end: at + "ซิตี".length })
        break
      }
    }
  }
  positions.sort((a, b) => a.start - b.start)
  const results = new Map<string, "W" | "D" | "L">()
  positions.forEach((item, index) => {
    const segment = text.slice(item.end, positions[index + 1]?.start ?? text.length)
    // Tone marks are folded away, so แพ้ is matched as แพ.
    const found = /เสมอ/.exec(segment) ? "D" : /แพ/.exec(segment) ? "L" : /ชนะ/.exec(segment) ? "W" : null
    if (found) results.set(item.id, found)
  })
  return results
}

// Teams the question is about, so their whole season can be added. Exact (folded) names first,
// then words within a typo or two of a team name ("บอกมัท" → บอร์นมัธ).
export function findMentionedTeams(question: string, rows: StandingRow[]) {
  const text = normalize(question)
  const words = question.split(/[\s,.!?()]+|vs|เจอ|กับ|พบ/i).map(normalize).filter((word) => word.length >= 4)
  const found: StandingRow[] = []
  for (const row of rows) {
    const names = [row.team.name, teamNameTh(row.team.id, row.team.name), ...(NICKNAMES[String(row.team.id)] || [])]
    const firstWord = row.team.name.split(" ")[0]
    if (firstWord.length >= 5 && !/^(manchester|crystal|aston|nottingham|newcastle|tottenham)$/i.test(firstWord)) names.push(firstWord)
    const folded = names.map((name) => normalize(name || "")).filter((name) => name.length >= 2)
    const exact = folded.some((name) => text.includes(name))
    const close = !exact && folded.some((name) => name.length >= 4 && (words.some((word) => editDistance(word, name) <= tolerance(name)) || thaiWindowMatch(text, name)))
    if (exact || close) found.push(row)
  }
  return found.slice(0, 3)
}

const BOARD_LABELS: Partial<Record<keyof PlayerLeaderboards, string>> = {
  goals: "ประตู",
  assists: "แอสซิสต์",
  appearances: "ลงเล่น",
  rating: "เรตติ้ง",
  saves: "เซฟ",
  tackles: "แท็กเกิล",
  keyPasses: "คีย์พาส",
  yellowCards: "ใบเหลือง",
}

// Full squad when one has been cached; otherwise the team's players who appear in the site's leaderboards.
function teamPlayersSection(teamId: string, squads: CachedSquadPlayer[] | null, boards: PlayerLeaderboards | null) {
  const squad = squads?.filter((player) => player.teamId === teamId) || []
  if (squad.length) {
    const sorted = [...squad].sort((a, b) => b.appearances - a.appearances)
    // Ready-made team leaders, so "who scores most for X" does not depend on scanning the list.
    const leaders = (pick: (p: CachedSquadPlayer) => number) =>
      [...squad]
        .filter((p) => pick(p) > 0)
        .sort((a, b) => pick(b) - pick(a))
        .slice(0, 5)
        .map((p) => `${p.name} ${pick(p)}`)
        .join(", ") || "-"
    return (
      `ดาวซัลโวของทีม: ${leaders((p) => p.goals)}\n` +
      `แอสซิสต์สูงสุดของทีม: ${leaders((p) => p.assists)}\n` +
      `รายชื่อนักเตะทั้งทีม (${sorted.length} คน):\n` +
      sorted.map((p) => `- ${p.name}${p.position ? ` (${p.position})` : ""} ลงเล่น ${p.appearances} ประตู ${p.goals} แอสซิสต์ ${p.assists}`).join("\n")
    )
  }
  const players = new Map<string, { name: string; position: string; stats: string[] }>()
  for (const [board, label] of Object.entries(BOARD_LABELS) as Array<[keyof PlayerLeaderboards, string]>) {
    for (const entry of boards?.[board] || []) {
      if (entry.teamId !== teamId) continue
      const player = players.get(entry.id) || { name: entry.nameTh ? `${entry.nameTh} (${entry.name})` : entry.name, position: entry.position, stats: [] }
      player.stats.push(`${label} ${entry.value}`)
      players.set(entry.id, player)
    }
  }
  if (!players.size) return "รายชื่อนักเตะ: ไม่มีข้อมูล"
  return (
    "นักเตะของทีมที่ติดอันดับสถิติในเว็บ (เป็นรายชื่อบางส่วน ไม่ใช่ทั้งทีม ให้บอกผู้ใช้ด้วย):\n" +
    [...players.values()].map((p) => `- ${p.name}${p.position ? ` (${p.position})` : ""}: ${p.stats.join(", ")}`).join("\n")
  )
}

// Last five results of a team, newest first, e.g. "ช 2-1 เชลซี (เหย้า)".
function teamForm(teamId: string, fixtures: Fixture[], before = Date.now()) {
  return fixtures
    .filter((f) => f.status?.isFinished && new Date(f.date).getTime() < before && (String(f.teams.home.id) === teamId || String(f.teams.away.id) === teamId))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 5)
    .map((f) => {
      const home = String(f.teams.home.id) === teamId
      const own = Number(home ? f.goals.home : f.goals.away)
      const other = Number(home ? f.goals.away : f.goals.home)
      const result = own > other ? "ชนะ" : own < other ? "แพ้" : "เสมอ"
      const opponent = teamNameTh((home ? f.teams.away : f.teams.home).id, (home ? f.teams.away : f.teams.home).name)
      return `${result} ${own}-${other} ${opponent} (${home ? "เหย้า" : "เยือน"})`
    })
    .join(", ") || "-"
}

function outcomeOf(home: number, away: number) {
  return home > away ? "เจ้าบ้านชนะ" : home < away ? "ทีมเยือนชนะ" : "เสมอ"
}

function pct(value: number | null) {
  return value == null ? "-" : `${Math.round(value <= 1 ? value * 100 : value)}%`
}

function predictionLines(prediction: CsvPrediction) {
  const top = prediction.topScores.slice(0, 3).map((item) => `${item.score} (${pct(item.probability)})`).join(", ")
  return [
    `AI ทาย: ${prediction.predictedResult}${prediction.confidence != null ? ` ความมั่นใจ ${pct(prediction.confidence)}` : ""}`,
    `โอกาส: เจ้าบ้านชนะ ${pct(prediction.homeWin)} / เสมอ ${pct(prediction.draw)} / ทีมเยือนชนะ ${pct(prediction.awayWin)}`,
    `สกอร์ที่ AI ทาย: ${prediction.ensemblePredictedScore || "-"}${top ? ` · สกอร์ที่เป็นไปได้สูงสุด: ${top}` : ""}`,
  ]
}

function rowFor(rows: StandingRow[], teamId: string) {
  return rows.find((row) => String(row.team.id) === teamId)
}

async function personalSections(viewer: ChatViewer, fixtures: Fixture[], rows: StandingRow[]) {
  const sections: string[] = []
  // Community preferences store team ids; the profile page stores a team name.
  let favorites = viewer.favoriteTeamIds.map((id) => rowFor(rows, id)).filter(Boolean) as StandingRow[]
  if (!favorites.length && viewer.favoriteTeamName) favorites = findMentionedTeams(viewer.favoriteTeamName, rows).slice(0, 1)
  const favoriteText = favorites.length ? favorites.map((row) => thaiName(row.team)).join(", ") : viewer.favoriteTeamName || "ยังไม่ได้เลือก"
  sections.push(
    "## ข้อมูลของผู้ใช้ที่กำลังคุยด้วย\n" +
      `ชื่อ: ${viewer.name || "-"}\nเหรียญคงเหลือ: ${viewer.coins}\nทีมที่ติดตาม: ${favoriteText}\n` +
      (viewer.unlocked === "all" ? "สถานะ: มีบัตรรายวัน ดูผลทำนายได้ทุกคู่" : `ปลดล็อกผลทำนายไว้ทั้งหมด ${viewer.unlocked.size} คู่`),
  )

  const now = Date.now()
  const unlocked = viewer.unlocked
  const candidates = fixtures.filter((f) => (unlocked === "all" ? !f.status?.isFinished && new Date(f.date).getTime() - now < 7 * DAY : unlocked.has(String(f.id))))
  const upcoming = candidates.filter((f) => !f.status?.isFinished).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()).slice(0, 10)
  const finished = candidates.filter((f) => f.status?.isFinished).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 6)

  const blocks: string[] = []
  let hits = 0
  let judged = 0
  for (const fixture of [...upcoming, ...finished]) {
    const prediction = await findPremierLeaguePrediction({
      fixtureDate: String(fixture.date).slice(0, 10),
      homeTeam: getDisplayTeamName(fixture.teams.home.nameEn || fixture.teams.home.name),
      awayTeam: getDisplayTeamName(fixture.teams.away.nameEn || fixture.teams.away.name),
      homeName: getDisplayTeamName(fixture.teams.home.name),
      awayName: getDisplayTeamName(fixture.teams.away.name),
    }).catch(() => null)
    if (!prediction) continue
    const homeId = String(fixture.teams.home.id)
    const awayId = String(fixture.teams.away.id)
    const kickoff = new Date(fixture.date).getTime()
    const homeRow = rowFor(rows, homeId)
    const awayRow = rowFor(rows, awayId)
    const lines = [`### ${fixtureLine(fixture)}`, ...predictionLines(prediction)]
    if (fixture.status?.isFinished) {
      const actual = outcomeOf(Number(fixture.goals.home), Number(fixture.goals.away))
      const correct = actual === prediction.predictedResult
      judged += 1
      if (correct) hits += 1
      const exact = prediction.ensemblePredictedScore.replace(/\s/g, "") === `${fixture.goals.home}-${fixture.goals.away}`
      lines.push(`ผลจริง: ${actual} ${fixture.goals.home}-${fixture.goals.away} → AI ทายผลแพ้ชนะ${correct ? "ถูก" : "ผิด"}${exact ? " และทายสกอร์ตรงเป๊ะ" : ""}`)
    } else {
      // Inputs a fan would weigh, so the model can explain the prediction rather than invent reasons.
      if (homeRow) lines.push(`เจ้าบ้าน: อันดับ ${homeRow.rank} (${homeRow.points} แต้ม, ได้ ${homeRow.all.goals.for} เสีย ${homeRow.all.goals.against})`)
      if (awayRow) lines.push(`ทีมเยือน: อันดับ ${awayRow.rank} (${awayRow.points} แต้ม, ได้ ${awayRow.all.goals.for} เสีย ${awayRow.all.goals.against})`)
      lines.push(`ฟอร์ม 5 นัดล่าสุดเจ้าบ้าน: ${teamForm(homeId, fixtures, kickoff)}`)
      lines.push(`ฟอร์ม 5 นัดล่าสุดทีมเยือน: ${teamForm(awayId, fixtures, kickoff)}`)
      const meetings = fixtures.filter(
        (f) => f.status?.isFinished && f.id !== fixture.id && ((String(f.teams.home.id) === homeId && String(f.teams.away.id) === awayId) || (String(f.teams.home.id) === awayId && String(f.teams.away.id) === homeId)),
      )
      if (meetings.length) lines.push(`เคยเจอกันฤดูกาลนี้: ${meetings.map(fixtureLine).join(" | ")}`)
    }
    blocks.push(lines.join("\n"))
  }

  if (blocks.length) {
    const summary = judged ? `\nสรุปคู่ที่แข่งจบแล้ว: AI ทายผลแพ้ชนะถูก ${hits} จาก ${judged} คู่` : ""
    sections.push("## ผลทำนาย AI ของคู่ที่ผู้ใช้คนนี้ปลดล็อกแล้ว (เปิดเผยและอธิบายให้ผู้ใช้คนนี้ได้)" + summary + "\n\n" + blocks.join("\n\n"))
  } else {
    sections.push("## ผลทำนาย AI ของคู่ที่ผู้ใช้คนนี้ปลดล็อกแล้ว\nยังไม่มีคู่ที่ปลดล็อกในช่วงนี้")
  }
  return { sections, favorites }
}

// question: the last user turns (for team names); latest: only the newest message (for intent).
export async function buildChatContext(question: string, viewer?: ChatViewer | null, latest: string = question, declined: Set<string> = new Set()) {
  const [fixturesRaw, standingsRaw, boards, news] = await Promise.all([
    footballService.getFixtures({ type: "all", limit: "380" }).catch(() => []),
    // Provider can reject requests; fall back to the last standings the site saved.
    footballService.getStandings().catch(async () => (await readLastGood<unknown[]>("football:standings").catch(() => null))?.value || []),
    getPlayerLeaderboards().catch(() => null),
    readLastGood<Array<{ title: string; source: string; publishedAt: string }>>("news:premier-league").catch(() => null),
  ])
  const fixtures = (Array.isArray(fixturesRaw) ? fixturesRaw : []) as Fixture[]
  const rows = ((Array.isArray(standingsRaw) ? standingsRaw : (standingsRaw as any)?.data) || []) as StandingRow[]
  const scorers = boards?.goals || []
  const assisters = boards?.assists || []
  const now = Date.now()
  const sections: string[] = [`เวลาปัจจุบัน (ไทย): ${todayFormatter.format(new Date(now))}`]

  if (rows.length) {
    sections.push(
      "## ตารางคะแนนพรีเมียร์ลีก 2026/27\n" +
        rows
          .map(
            (row) =>
              `${row.rank}. ${thaiName(row.team)} แข่ง ${row.all.played} ชนะ ${row.all.win} เสมอ ${row.all.draw} แพ้ ${row.all.lose} ได้ ${row.all.goals.for} เสีย ${row.all.goals.against} ผลต่าง ${row.goalsDiff > 0 ? "+" : ""}${row.goalsDiff} = ${row.points} แต้ม`,
          )
          .join("\n"),
    )
  }

  const live = fixtures.filter((fixture) => fixture.status?.isLive)
  const recent = fixtures
    .filter((fixture) => fixture.status?.isFinished && now - new Date(fixture.date).getTime() < 10 * DAY)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  const upcoming = fixtures
    .filter((fixture) => !fixture.status?.isFinished && !fixture.status?.isLive && new Date(fixture.date).getTime() - now < 10 * DAY && new Date(fixture.date).getTime() > now - 3 * 60 * 60 * 1000)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
  if (live.length) sections.push("## กำลังแข่งตอนนี้\n" + live.map(fixtureLine).join("\n"))
  if (recent.length) sections.push("## ผลการแข่งขัน 10 วันล่าสุด\n" + recent.map(fixtureLine).join("\n"))
  if (upcoming.length) sections.push("## โปรแกรม 10 วันข้างหน้า\n" + upcoming.map(fixtureLine).join("\n"))

  let mentioned = findMentionedTeams(question, rows)
  const asked = [...mentioned]
  let offer: UnlockOffer | null = null
  if (viewer) {
    offer = await findUnlockOffer(latest, asked, viewer, fixtures, declined)
    if (offer) {
      sections.push(
        offer.kind === "review"
          ? `## เสนอปลดล็อกได้ (หลังเกม)\nคู่ ${offer.home} ${offer.score} ${offer.away} จบแล้ว ผู้ใช้ยังไม่ได้ปลดล็อกผลทำนายคู่นี้ มีปุ่ม "ดูว่า AI ทายถูกไหม" ใต้คำตอบนี้ ` +
            `ให้วิเคราะห์หลังเกมให้ครบก่อน แล้วปิดท้ายด้วยประโยคเดียวว่า "อยากรู้ไหมว่า AI ทายคู่นี้ไว้ถูกไหม กดปุ่มด้านล่างได้เลย (1 เหรียญ)" ห้ามบอกหรือใบ้ว่า AI ทายไว้อย่างไร`
          : `## เสนอปลดล็อกได้\nคู่ ${offer.home} vs ${offer.away} (${offer.kickoff}) ผู้ใช้ยังไม่ได้ปลดล็อก มีปุ่ม "ปลดล็อกเลย" แสดงใต้คำตอบนี้ ` +
            `ให้ปิดท้ายด้วยประโยคเดียวว่า "ต้องการให้ปลดล็อกผลทำนายคู่นี้เลยไหมครับ ใช้ 1 เหรียญ กดปุ่มด้านล่างได้เลย" ห้ามบอกหรือใบ้ผลทำนาย`,
      )
    }
  }
  if (viewer) {
    const personal = await personalSections(viewer, fixtures, rows)
    sections.splice(1, 0, ...personal.sections)
    // Fill spare slots with the user's teams so "my team" questions have that team's season.
    for (const row of personal.favorites) if (mentioned.length < 3 && !mentioned.includes(row)) mentioned.push(row)
  }
  const postMatch = await postMatchSections(latest, asked.length ? asked : mentioned, fixtures)
  sections.push(...postMatch)
  const squads = mentioned.length ? await getCachedSquads() : null
  const allLineups = mentioned.length ? await listStoredLineups().catch(() => [] as StoredLineup[]) : []

  // Server-computed extras: "what if" table maths and a pre-match preview.
  const whatIf = whatIfSection(latest, asked, rows, fixtures, supposedResults(latest, rows))
  if (whatIf) sections.push(whatIf)
  const isPostMatch = postMatch.length > 0 && POST_MATCH_WORDS.test(latest)
  const previewFixture = previewTarget(latest, asked, fixtures, isPostMatch)
  const preview = previewFixture ? previewSection(previewFixture, rows, fixtures, squads, allLineups) : null
  if (preview) sections.push(preview)
  const favorites = viewer ? mentioned.filter((row) => !asked.includes(row)) : []
  const suggestions = followUps({ latest, asked, favorites, rows, fixtures, postMatch: isPostMatch })
  // Keep storing line-ups of newly finished matches in the background.
  void syncMissingLineups(fixtures).catch(() => undefined)
  for (const row of mentioned) {
    const teamId = String(row.team.id)
    const teamFixtures = fixtures
      .filter((fixture) => String(fixture.teams.home.id) === teamId || String(fixture.teams.away.id) === teamId)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    const played = teamFixtures.filter((fixture) => fixture.status?.isFinished)
    const next = teamFixtures.filter((fixture) => !fixture.status?.isFinished).slice(0, 5)
    sections.push(
      `## ทีม ${thaiName(row.team)}: อันดับ ${row.rank}, ${row.points} แต้ม\n` +
        `ผลทุกนัดฤดูกาลนี้:\n${played.map(fixtureLine).join("\n") || "-"}\n` +
        `ฟอร์ม 5 นัดล่าสุด: ${teamForm(teamId, fixtures)}\n` +
        `นัดถัดไป:\n${next.map(fixtureLine).join("\n") || "-"}\n` +
        teamPlayersSection(teamId, squads, boards) +
        "\n" +
        (await lineupSection(teamId, teamFixtures, allLineups)),
    )
  }

  const playerLine = (item: LeaderboardPlayer, index: number, unit: string) =>
    `${index + 1}. ${item.nameTh ? `${item.nameTh} (${item.name})` : item.name} - ${item.teamTh || teamNameTh(item.teamId, item.team)} ${item.value} ${unit}`
  if (scorers.length) sections.push("## ดาวซัลโว (ประตู)\n" + scorers.slice(0, 10).map((item, i) => playerLine(item, i, "ประตู")).join("\n"))
  if (assisters.length) sections.push("## แอสซิสต์สูงสุด\n" + assisters.slice(0, 5).map((item, i) => playerLine(item, i, "แอสซิสต์")).join("\n"))

  const headlines = (news?.value || []).slice(0, 8)
  if (headlines.length) {
    sections.push("## หัวข้อข่าวล่าสุด\n" + headlines.map((item) => `- ${item.title} (${item.source})`).join("\n"))
  }

  return { text: sections.join("\n\n"), offer, followUps: suggestions }
}

type SnapshotFacts = {
  match?: {
    halfTime?: string | null
    goals?: Array<{ minute: number | null; team: string; player: string; assist: string | null; note: string; scoreAfter: string }>
    redCards?: Array<{ minute: number | null; team: string; player: string }>
    stats?: Array<{ stat: string; home: string; away: string }>
  }
}

// In-game detail for finished matches (goals, red cards, shots, possession...) from the match
// snapshot the site stores for its match pages; built on demand if the page was never opened.
async function matchDetail(fixture: Fixture) {
  const score = `${fixture.goals.home}-${fixture.goals.away}`
  const stored = await readLastGood<{ facts?: SnapshotFacts; story?: { summary?: string } }>(`ai-snap:v3:match:${fixture.id}:finished:${score}`).catch(() => null)
  let facts = stored?.value?.facts
  if (!facts) {
    const built = await Promise.race([
      buildMatchFacts(String(fixture.id)).catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000)),
    ])
    facts = (built as SnapshotFacts | null) || undefined
  }
  const match = facts?.match
  const home = teamNameTh(fixture.teams.home.id, fixture.teams.home.name)
  const away = teamNameTh(fixture.teams.away.id, fixture.teams.away.name)
  const lines = [`### ${fixtureLine(fixture)}`]
  if (!match) return [...lines, "ไม่มีรายละเอียดเหตุการณ์และสถิติในเกมนี้"].join("\n")
  if (match.halfTime) lines.push(`ครึ่งแรก: ${match.halfTime}`)
  const goals = match.goals || []
  lines.push(
    goals.length
      ? `ประตู: ${goals.map((g) => `นาที ${g.minute ?? "?"} ${g.player} (${g.team === fixture.teams.home.name ? home : away})${g.note ? ` ${g.note}` : ""}${g.assist ? ` แอสซิสต์ ${g.assist}` : ""} → ${g.scoreAfter}`).join(", ")}`
      : "ประตู: ไม่มี",
  )
  if (match.redCards?.length) lines.push(`ใบแดง: ${match.redCards.map((c) => `นาที ${c.minute ?? "?"} ${c.player} (${c.team === fixture.teams.home.name ? home : away})`).join(", ")}`)
  // The feed sometimes repeats a stat (e.g. corners twice); keep the first of each.
  const seen = new Set<string>()
  const stats = (match.stats || []).filter((item) => !seen.has(item.stat) && seen.add(item.stat))
  if (stats.length) lines.push(`สถิติ (${home} - ${away}): ${stats.map((item) => `${item.stat} ${item.home}-${item.away}`).join(", ")}`)
  if (stored?.value?.story?.summary) lines.push(`สรุปจากหน้าแมตช์: ${stored.value.story.summary}`)
  return lines.join("\n")
}

// Post-match analysis: the latest played match of the teams asked about (their meeting when two teams are named).
async function postMatchSections(latest: string, teams: StandingRow[], fixtures: Fixture[]) {
  if (!teams.length) return []
  const ids = teams.slice(0, 2).map((row) => String(row.team.id))
  const played = fixtures
    .filter((f) => f.status?.isFinished && f.goals.home !== null)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  const involves = (f: Fixture, id: string) => String(f.teams.home.id) === id || String(f.teams.away.id) === id
  let targets: Fixture[] = []
  if (ids.length >= 2) {
    const meeting = played.find((f) => involves(f, ids[0]) && involves(f, ids[1]))
    if (meeting) targets = [meeting]
  }
  if (!targets.length) {
    // Only on post-match questions, or when the team played in the last three days.
    targets = ids
      .map((id) => played.find((f) => involves(f, id)))
      .filter((f): f is Fixture => Boolean(f) && (POST_MATCH_WORDS.test(latest) || Date.now() - new Date(f!.date).getTime() < 3 * DAY))
      .filter((f, index, list) => list.findIndex((other) => other.id === f.id) === index)
  }
  if (!targets.length) return []
  const blocks = await Promise.all(targets.map(matchDetail))
  return ["## วิเคราะห์หลังเกม (ข้อมูลในเกม ใช้อธิบายว่าทำไมผลออกมาแบบนี้)\n" + blocks.join("\n\n")]
}

const POS_TH: Record<string, string> = { GK: "GK", DF: "DF", MF: "MF", FW: "FW" }

function sideOf(lineup: StoredLineup, teamId: string) {
  return lineup.home.teamId === teamId ? lineup.home : lineup.away.teamId === teamId ? lineup.away : null
}

function xiText(lineup: StoredLineup, teamId: string) {
  const side = sideOf(lineup, teamId)
  if (!side) return "-"
  const xi = side.startXI.map((p) => `${p.name}${p.pos ? ` (${POS_TH[p.pos] || p.pos})` : ""}`).join(", ")
  return `แผน ${side.formation || "-"}: ${xi}${side.substitutes.length ? ` · สำรอง: ${side.substitutes.join(", ")}` : ""}`
}

// Line-ups: the latest match, the next one once announced, and who has started most often.
async function lineupSection(teamId: string, teamFixtures: Fixture[], stored: StoredLineup[]) {
  const lines: string[] = []
  const last = [...teamFixtures].reverse().find((f) => f.status?.isFinished)
  if (last) {
    const lineup =
      (await getStoredLineup(String(last.id))) ||
      (await Promise.race([fetchAndStoreLineup(last).catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000))]))
    lines.push(`ตัวจริงนัดล่าสุด (${fixtureLine(last)}): ${lineup ? xiText(lineup, teamId) : "ไม่มีข้อมูล"}`)
  }
  const next = teamFixtures.find((f) => !f.status?.isFinished)
  if (next) {
    const minutesToKickoff = (new Date(next.date).getTime() - Date.now()) / 60000
    // Teams are announced about an hour before kickoff.
    const announced = next.status?.isLive || minutesToKickoff < 120 ? await fetchAndStoreLineup(next).catch(() => null) : null
    lines.push(`ตัวจริงนัดถัดไป: ${announced ? xiText(announced, teamId) : "ยังไม่ประกาศ (ปกติประกาศก่อนเตะประมาณ 1 ชั่วโมง)"}`)
  }
  const starts = new Map<string, number>()
  let games = 0
  for (const lineup of stored) {
    const side = sideOf(lineup, teamId)
    if (!side || !lineup.final) continue
    games += 1
    for (const player of side.startXI) starts.set(player.name, (starts.get(player.name) || 0) + 1)
  }
  if (games) {
    const top = [...starts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14)
    lines.push(`ตัวจริงบ่อยที่สุดฤดูกาลนี้ (จาก ${games} นัดที่มีข้อมูลตัวจริง): ${top.map(([name, count]) => `${name} ${count}`).join(", ")}`)
  }
  return lines.join("\n")
}

// kind "upcoming": unlock before kickoff. kind "review": after full time, see whether the AI was right.
export type UnlockOffer = { kind: "upcoming" | "review"; fixtureId: string; home: string; away: string; kickoff: string; score?: string; coins: number }

const POST_MATCH_WORDS = /หลังเกม|สรุปเกม|สรุปผล|วิเคราะห์เกม|เกมเมื่อคืน|เมื่อคืน|เกมที่แล้ว|นัดที่แล้ว|นัดล่าสุด|เกมล่าสุด|เล่นเป็นไง|เล่นยังไง|ทำไมแพ้|ทำไมชนะ|ทำไมเสมอ|เป็นไงบ้าง|ใครยิง/i

const PREDICTION_WORDS = /ทาย|ทำนาย|ผลบอล|ใครชนะ|ชนะไหม|ชนะมั้ย|ผลจะ|predict|ai|เอไอ|ปลดล็อก|ปลดล้อค|ปลดล็อค/i

// An upcoming fixture the question is about that this user has not unlocked yet. The chat UI shows
// an unlock button for it; the unlock itself goes through /api/ai-prediction/reveal on the user's click.
// When to show the unlock button (at most one per answer):
// - upcoming fixture within 14 days the question is about (two teams, or one team + prediction words)
// - after full time (post-match question, match within 7 days): "see whether the AI was right"
// Never while one of the teams is playing, never for fixtures already unlocked, without a
// prediction, or that the user turned down ("ไว้ก่อน") earlier in this chat.
async function findUnlockOffer(question: string, asked: StandingRow[], viewer: ChatViewer, fixtures: Fixture[], declined: Set<string>): Promise<UnlockOffer | null> {
  if (viewer.unlocked === "all" || !asked.length) return null
  const unlocked = viewer.unlocked
  const ids = asked.slice(0, 2).map((row) => String(row.team.id))
  const involves = (f: Fixture, id: string) => String(f.teams.home.id) === id || String(f.teams.away.id) === id
  const about = (f: Fixture) => (ids.length >= 2 ? ids.every((id) => involves(f, id)) : involves(f, ids[0]))
  if (fixtures.some((f) => f.status?.isLive && ids.some((id) => involves(f, id)))) return null
  const now = Date.now()
  const usable = (f: Fixture | undefined) => (f && !unlocked.has(String(f.id)) && !declined.has(String(f.id)) ? f : undefined)

  let kind: UnlockOffer["kind"]
  let fixture: Fixture | undefined
  if (POST_MATCH_WORDS.test(question)) {
    kind = "review"
    fixture = usable(
      fixtures
        .filter((f) => f.status?.isFinished && f.goals.home !== null && about(f) && now - new Date(f.date).getTime() < 7 * DAY)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0],
    )
  } else {
    if (asked.length < 2 && !PREDICTION_WORDS.test(question)) return null
    kind = "upcoming"
    fixture = usable(
      fixtures
        .filter((f) => !f.status?.isFinished && !f.status?.isLive && new Date(f.date).getTime() > now && new Date(f.date).getTime() - now < 14 * DAY && about(f))
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0],
    )
  }
  if (!fixture) return null
  const prediction = await findPremierLeaguePrediction({
    fixtureDate: String(fixture.date).slice(0, 10),
    homeTeam: getDisplayTeamName(fixture.teams.home.nameEn || fixture.teams.home.name),
    awayTeam: getDisplayTeamName(fixture.teams.away.nameEn || fixture.teams.away.name),
    homeName: getDisplayTeamName(fixture.teams.home.name),
    awayName: getDisplayTeamName(fixture.teams.away.name),
  }).catch(() => null)
  if (!prediction) return null
  const date = new Date(fixture.date)
  return {
    kind,
    fixtureId: String(fixture.id),
    home: teamNameTh(fixture.teams.home.id, fixture.teams.home.name),
    away: teamNameTh(fixture.teams.away.id, fixture.teams.away.name),
    kickoff: `${dateFormatter.format(date)} ${timeFormatter.format(date)} น.`,
    ...(kind === "review" ? { score: `${fixture.goals.home}-${fixture.goals.away}` } : {}),
    coins: viewer.coins,
  }
}

export const SITE_HELP = `## วิธีใช้เว็บ FootballAI
- ผลบอลและโปรแกรม: หน้า /matches (เลือกวันที่มีแข่งได้จากแถบวันที่หรือปฏิทิน)
- ตารางคะแนน: /standings · สถิตินักเตะ: /stats · เปรียบเทียบทีม: /compare · ข่าว: /news
- ผลทำนายจาก AI: หน้า /ai-prediction ใช้ 1 เหรียญปลดล็อก 1 คู่ (สมัครใหม่ได้ฟรี 5 เหรียญ) ทุกสัปดาห์ดูฟรีได้ 1 คู่ว่า AI เอียงไปทางไหน
- ซื้อเหรียญ: หน้า /payment จ่ายผ่าน PromptPay แล้วอัปโหลดสลิป
- คอมมูนิตี้: /community โพสต์ คอมเมนต์ และห้องคุยแมตช์
- ฟุตบอลโลก 2026: /worldcup-2026`
