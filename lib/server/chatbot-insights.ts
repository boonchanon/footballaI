import { teamNameTh } from "@/lib/team-names-th"

// Chatbot extras computed on the server, so the model only reports numbers and never does the
// arithmetic itself: match previews, "what if" table scenarios and follow-up question chips.

export type InsightFixture = {
  id: string | number
  date: string
  teams: { home: { id?: string | number; name: string }; away: { id?: string | number; name: string } }
  goals: { home: number | null; away: number | null }
  status: { isLive?: boolean; isFinished?: boolean }
}

export type InsightRow = {
  rank: number
  points: number
  goalsDiff: number
  team: { id: string; name: string }
  all: { played: number; win: number; draw: number; lose: number; goals: { for: number; against: number } }
}

export type SquadLike = { name: string; teamId: string; goals: number; assists: number }
export type LineupLike = { final: boolean; home: { teamId: string; startXI: Array<{ name: string }> }; away: { teamId: string; startXI: Array<{ name: string }> } }

const SEASON_GAMES = 38
const DAY = 24 * 60 * 60 * 1000
const TZ = "Asia/Bangkok"
const dateFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

// Short names fans use, for chips and compact lines.
const SHORT: Record<string, string> = { "80": "แมนซิตี้", "102": "แมนยู", "164": "สเปอร์ส", "3100": "นิวคาสเซิล", "3103": "ลีดส์", "3089": "ฟอเรสต์", "3429": "พาเลซ", "3088": "วิลลา" }

export function shortName(row: { team: { id: string; name: string } }) {
  return SHORT[String(row.team.id)] || teamNameTh(row.team.id, row.team.name)
}

const idOf = (side: { id?: string | number }) => String(side.id ?? "")
const involves = (f: InsightFixture, id: string) => idOf(f.teams.home) === id || idOf(f.teams.away) === id
const played = (f: InsightFixture) => Boolean(f.status?.isFinished) && f.goals.home !== null && f.goals.away !== null

export const PREVIEW_WORDS = /พรีวิว|ก่อนเกม|วิเคราะห์ก่อน|น่าดู|preview|จะเป็นยังไง|จะออกมายังไง|ใครเต็ง|เต็ง|ใครได้เปรียบ|ได้เปรียบ/i
export const WHAT_IF_WORDS = /ถ้า|สมมติ|ต้องเก็บ|กี่แต้ม|ลุ้นแชมป์|แชมป์|ตกชั้น|หนีตก|ท็อปโฟร์|ท็อป\s*4|top\s*4|ยุโรป|ขึ้นนำ|แซง|ขึ้นอันดับ|อันดับไหน|ตารางเปลี่ยน/i

// ---------- table maths ----------

type Change = { points: number; gd: number; gf: number }

function applyResult(changes: Map<string, Change>, homeId: string, awayId: string, result: "H" | "D" | "A") {
  const add = (id: string, points: number, gd: number, gf: number) => {
    const current = changes.get(id) || { points: 0, gd: 0, gf: 0 }
    changes.set(id, { points: current.points + points, gd: current.gd + gd, gf: current.gf + gf })
  }
  // Wins are counted as 1-0 for goal difference; a draw as 1-1.
  if (result === "H") (add(homeId, 3, 1, 1), add(awayId, 0, -1, 0))
  else if (result === "A") (add(homeId, 0, -1, 0), add(awayId, 3, 1, 1))
  else (add(homeId, 1, 0, 1), add(awayId, 1, 0, 1))
}

function ranked(rows: InsightRow[], changes: Map<string, Change>) {
  return rows
    .map((row) => {
      const change = changes.get(String(row.team.id)) || { points: 0, gd: 0, gf: 0 }
      return { id: String(row.team.id), points: row.points + change.points, gd: row.goalsDiff + change.gd, gf: row.all.goals.for + change.gf }
    })
    .sort((a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf)
    .map((item, index) => ({ ...item, rank: index + 1 }))
}

function nextFixture(fixtures: InsightFixture[], teamId: string) {
  return fixtures
    .filter((f) => !f.status?.isFinished && involves(f, teamId))
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0]
}

const RESULT_TEXT = (fixture: InsightFixture, result: "H" | "D" | "A", rowOf: (id: string) => InsightRow | undefined) => {
  const home = rowOf(idOf(fixture.teams.home))
  const away = rowOf(idOf(fixture.teams.away))
  const h = home ? shortName(home) : fixture.teams.home.name
  const a = away ? shortName(away) : fixture.teams.away.name
  return result === "H" ? `${h} ชนะ ${a}` : result === "A" ? `${a} ชนะ ${h}` : `${h} เสมอ ${a}`
}

// Every combination of the next results of the teams asked about, with the resulting places.
function scenarioLines(targets: InsightRow[], rows: InsightRow[], fixtures: InsightFixture[]) {
  const rowOf = (id: string) => rows.find((row) => String(row.team.id) === id)
  const nexts = [...new Map(targets.map((row) => nextFixture(fixtures, String(row.team.id))).filter(Boolean).map((f) => [String(f!.id), f!])).values()]
  if (!nexts.length) return []
  const outcomes: Array<Array<"H" | "D" | "A">> = nexts.reduce<Array<Array<"H" | "D" | "A">>>(
    (combos) => combos.flatMap((combo) => (["H", "D", "A"] as const).map((result) => [...combo, result])),
    [[]],
  )
  return outcomes.map((combo) => {
    const changes = new Map<string, Change>()
    combo.forEach((result, index) => applyResult(changes, idOf(nexts[index].teams.home), idOf(nexts[index].teams.away), result))
    const table = ranked(rows, changes)
    const places = targets
      .map((row) => {
        const after = table.find((item) => item.id === String(row.team.id))!
        return `${shortName(row)} อันดับ ${after.rank} (${after.points} แต้ม, ผลต่างประตู ${after.gd > 0 ? "+" : ""}${after.gd})`
      })
      .join(", ")
    const top = table[0]
    const topRow = rowOf(top.id)
    const tie = table[1] && table[1].points === top.points ? " (แต้มเท่ากับอันดับ 2 ตัดสินด้วยผลต่างประตู)" : ""
    return `- ถ้า ${combo.map((result, index) => RESULT_TEXT(nexts[index], result, rowOf)).join(" และ ")} → ${places} · จ่าฝูง: ${topRow ? shortName(topRow) : top.id}${tie}`
  })
}

export function whatIfSection(latest: string, asked: InsightRow[], rows: InsightRow[], fixtures: InsightFixture[], supposed: Map<string, "W" | "D" | "L"> = new Map()) {
  if (!WHAT_IF_WORDS.test(latest) || rows.length < 18) return null
  const targets = (asked.length ? asked : rows.slice(0, 2)).slice(0, 2)
  const ppg = (row: InsightRow) => (row.all.played ? row.points / row.all.played : 0)
  const projected = (row: InsightRow) => Math.round(ppg(row) * SEASON_GAMES)
  const at = (rank: number) => rows.find((row) => row.rank === rank)
  const leader = at(1)!
  const fourth = at(4)
  const safe = at(17)
  const lines = [
    "## คำนวณสถานการณ์ (ระบบคำนวณแล้ว ให้ใช้ตัวเลขนี้ตรงๆ ห้ามคำนวณใหม่เอง)",
    `ฤดูกาลมี ${SEASON_GAMES} นัด · คาดการณ์แต้มจบฤดูกาล = แต้มเฉลี่ยต่อนัดตอนนี้ × ${SEASON_GAMES}`,
    `จ่าฝูงตอนนี้: ${shortName(leader)} ${leader.points} แต้ม (คาดจบที่ ${projected(leader)} แต้ม)`,
    ...(fourth ? [`อันดับ 4 (โซนแชมเปียนส์ลีก): ${shortName(fourth)} ${fourth.points} แต้ม (คาดจบที่ ${projected(fourth)} แต้ม)`] : []),
    ...(safe ? [`อันดับ 17 (อันดับสุดท้ายที่รอดตกชั้น): ${shortName(safe)} ${safe.points} แต้ม (คาดจบที่ ${projected(safe)} แต้ม)`] : []),
  ]
  const second = at(2)
  const gap = (row: InsightRow, other: InsightRow | undefined, label: string) => {
    if (!other || other === row) return ""
    const diff = row.points - other.points
    return diff > 0 ? ` · นำ${label} ${diff} แต้ม` : diff < 0 ? ` · ตาม${label} ${-diff} แต้ม` : ` · แต้มเท่า${label}`
  }
  for (const row of targets) {
    const remaining = SEASON_GAMES - row.all.played
    const target = row.rank === 1 && second ? { label: "แต้มคาดจบของอันดับ 2", value: projected(second) } : row.rank <= 6 ? { label: "แต้มคาดจบของจ่าฝูง", value: projected(leader) } : row.rank >= 14 && safe ? { label: "แต้มคาดจบของอันดับ 17", value: projected(safe) } : fourth ? { label: "แต้มคาดจบของอันดับ 4", value: projected(fourth) } : null
    const need = target ? Math.max(0, target.value + 1 - row.points) : 0
    lines.push(
      `${shortName(row)}: อันดับ ${row.rank}, ${row.points} แต้ม จาก ${row.all.played} นัด เหลือ ${remaining} นัด เก็บได้สูงสุด ${row.points + remaining * 3} แต้ม` +
        gap(row, leader, "จ่าฝูง") +
        gap(row, fourth, "อันดับ 4") +
        gap(row, safe, "อันดับ 17") +
        (target && remaining
          ? ` · ถ้าจะแซง${target.label} (${target.value}) ต้องเก็บอีกประมาณ ${need} แต้มจาก ${remaining} นัด (เฉลี่ย ${(need / remaining).toFixed(2)} แต้มต่อนัด, ตอนนี้ทำได้ ${ppg(row).toFixed(2)})`
          : ""),
    )
  }
  // The exact case the user described, worked out so the model only has to report it.
  // Every next fixture of the teams asked about needs a supposed result from one of its teams
  // ("แมนยูชนะพาเลซ" covers both teams of that match).
  // Two teams that meet within three weeks: the question is about that match.
  const meeting =
    targets.length === 2
      ? fixtures
          .filter((f) => !f.status?.isFinished && involves(f, String(targets[0].team.id)) && involves(f, String(targets[1].team.id)) && new Date(f.date).getTime() - Date.now() < 21 * DAY)
          .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0]
      : undefined
  const nextOf = targets.map((row) => ({ row, fixture: meeting || nextFixture(fixtures, String(row.team.id)) })).filter((item) => item.fixture)
  const byFixture = new Map<string, { fixture: InsightFixture; row: InsightRow; wanted: "W" | "D" | "L" }>()
  for (const { row, fixture } of nextOf) {
    const wanted = supposed.get(String(row.team.id))
    if (wanted && !byFixture.has(String(fixture!.id))) byFixture.set(String(fixture!.id), { fixture: fixture!, row, wanted })
  }
  const covered = nextOf.length > 0 && nextOf.every(({ fixture }) => byFixture.has(String(fixture!.id)))
  if (covered) {
    const changes = new Map<string, Change>()
    const described: string[] = []
    for (const { fixture, row, wanted } of byFixture.values()) {
      const isHome = idOf(fixture.teams.home) === String(row.team.id)
      const result: "H" | "D" | "A" = wanted === "D" ? "D" : (wanted === "W") === isHome ? "H" : "A"
      applyResult(changes, idOf(fixture.teams.home), idOf(fixture.teams.away), result)
      described.push(RESULT_TEXT(fixture, result, (id) => rows.find((item) => String(item.team.id) === id)))
    }
    if (described.length) {
      const table = ranked(rows, changes)
      const rowOf = (id: string) => rows.find((item) => String(item.team.id) === id)
      const top = table.slice(0, 4).map((item) => `${item.rank}. ${shortName(rowOf(item.id)!)} ${item.points} แต้ม (ผลต่างประตู ${item.gd > 0 ? "+" : ""}${item.gd})`).join(", ")
      const places = targets.map((row) => {
        const after = table.find((item) => item.id === String(row.team.id))!
        return `${shortName(row)} อันดับ ${after.rank} (${after.points} แต้ม)`
      })
      lines.push(
        `### กรณีที่ผู้ใช้ถาม (ใช้ข้อนี้ตอบ): ${described.join(" และ ")}`,
        `ผล: ${places.join(", ")} · จ่าฝูงจะเป็น ${shortName(rowOf(table[0].id)!)}${table[1].points === table[0].points ? " (แต้มเท่ากัน ตัดสินด้วยผลต่างประตู สมมติชนะ/แพ้ 1-0)" : ""}`,
        `4 อันดับแรกหลังจากนั้น: ${top}`,
      )
      return lines.join("\n")
    }
  }
  const scenarios = scenarioLines(targets, rows, fixtures)
  if (scenarios.length) lines.push("ผลนัดถัดไป (สมมติชนะ 1-0 / เสมอ 1-1 ทีมอื่นผลเท่าเดิม):", ...scenarios)
  return lines.join("\n")
}

// ---------- preview ----------

function formOf(teamId: string, fixtures: InsightFixture[], before: number) {
  const games = fixtures
    .filter((f) => played(f) && involves(f, teamId) && new Date(f.date).getTime() < before)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 5)
  let points = 0
  const letters = games.map((f) => {
    const home = idOf(f.teams.home) === teamId
    const own = Number(home ? f.goals.home : f.goals.away)
    const other = Number(home ? f.goals.away : f.goals.home)
    if (own > other) return (points += 3), "ช"
    if (own === other) return (points += 1), "ส"
    return "พ"
  })
  const count = (letter: string) => letters.filter((item) => item === letter).length
  return `${letters.join("-") || "-"} = ชนะ ${count("ช")} เสมอ ${count("ส")} แพ้ ${count("พ")} (${points} จาก ${games.length * 3} แต้ม)`
}

function venueRecord(teamId: string, fixtures: InsightFixture[], side: "home" | "away") {
  const games = fixtures.filter((f) => played(f) && idOf(f.teams[side]) === teamId)
  let w = 0, d = 0, l = 0, gf = 0, ga = 0
  for (const f of games) {
    const own = Number(side === "home" ? f.goals.home : f.goals.away)
    const other = Number(side === "home" ? f.goals.away : f.goals.home)
    gf += own
    ga += other
    if (own > other) w += 1
    else if (own === other) d += 1
    else l += 1
  }
  return `${side === "home" ? "ในบ้าน" : "นอกบ้าน"} ${games.length} นัด: ชนะ ${w} เสมอ ${d} แพ้ ${l} ได้ ${gf} เสีย ${ga}`
}

export function previewTarget(latest: string, asked: InsightRow[], fixtures: InsightFixture[], postMatch: boolean) {
  if (!asked.length || postMatch) return null
  const ids = asked.slice(0, 2).map((row) => String(row.team.id))
  const now = Date.now()
  const upcoming = fixtures
    .filter((f) => !f.status?.isFinished && !f.status?.isLive && new Date(f.date).getTime() > now && new Date(f.date).getTime() - now < 14 * DAY)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
  if (ids.length >= 2) return upcoming.find((f) => involves(f, ids[0]) && involves(f, ids[1])) || null
  return PREVIEW_WORDS.test(latest) ? upcoming.find((f) => involves(f, ids[0])) || null : null
}

export function previewSection(fixture: InsightFixture, rows: InsightRow[], fixtures: InsightFixture[], squads: SquadLike[] | null, lineups: LineupLike[]) {
  const kickoff = new Date(fixture.date).getTime()
  const homeId = idOf(fixture.teams.home)
  const awayId = idOf(fixture.teams.away)
  const homeRow = rows.find((row) => String(row.team.id) === homeId)
  const awayRow = rows.find((row) => String(row.team.id) === awayId)
  if (!homeRow || !awayRow) return null
  const side = (row: InsightRow, venue: "home" | "away") => {
    const id = String(row.team.id)
    const perGame = (value: number) => (row.all.played ? (value / row.all.played).toFixed(1) : "0")
    const scorers = (squads || [])
      .filter((p) => p.teamId === id && p.goals > 0)
      .sort((a, b) => b.goals - a.goals)
      .slice(0, 3)
      .map((p) => `${p.name} ${p.goals}`)
      .join(", ")
    const starts = new Map<string, number>()
    let games = 0
    for (const lineup of lineups) {
      const xi = lineup.final ? (lineup.home.teamId === id ? lineup.home : lineup.away.teamId === id ? lineup.away : null) : null
      if (!xi) continue
      games += 1
      for (const player of xi.startXI) starts.set(player.name, (starts.get(player.name) || 0) + 1)
    }
    const regulars = [...starts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 11).map(([name]) => name).join(", ")
    return [
      `${venue === "home" ? "เจ้าบ้าน" : "ทีมเยือน"} ${shortName(row)}: อันดับ ${row.rank}, ${row.points} แต้ม, ผลต่างประตู ${row.goalsDiff > 0 ? "+" : ""}${row.goalsDiff}`,
      `  ฟอร์ม 5 นัด (ล่าสุดก่อน): ${formOf(id, fixtures, kickoff)}`,
      `  ${venueRecord(id, fixtures, venue)}`,
      `  ยิงเฉลี่ย ${perGame(row.all.goals.for)} เสียเฉลี่ย ${perGame(row.all.goals.against)} ต่อนัด`,
      ...(scorers ? [`  ตัวยิงหลัก: ${scorers}`] : []),
      ...(regulars ? [`  ตัวจริงที่ลงบ่อยสุด (จาก ${games} นัด ไม่ใช่รายชื่อที่ประกาศ): ${regulars}`] : []),
    ].join("\n")
  }
  const meetings = fixtures
    .filter((f) => played(f) && f.id !== fixture.id && involves(f, homeId) && involves(f, awayId))
    .map((f) => `${f.teams.home.name} ${f.goals.home}-${f.goals.away} ${f.teams.away.name}`)
  const stakes = scenarioLines([homeRow, awayRow], rows, [fixture, ...fixtures.filter((f) => f.id !== fixture.id)]).slice(0, 3)
  return [
    `## พรีวิว ${shortName(homeRow)} vs ${shortName(awayRow)} (${dateFormatter.format(new Date(fixture.date))} น.)`,
    "ข้อมูลประกอบพรีวิว (ห้ามทายผลหรือบอกว่าใครจะชนะ):",
    side(homeRow, "home"),
    side(awayRow, "away"),
    `เจอกันฤดูกาลนี้: ${meetings.join(" | ") || "ยังไม่เคยเจอ"}`,
    `ห่างกัน ${Math.abs(homeRow.points - awayRow.points)} แต้ม`,
    ...(stakes.length ? ["ความหมายต่อตาราง:", ...stakes] : []),
  ].join("\n")
}

// ---------- follow-up chips ----------

const similar = (a: string, b: string) => a.replace(/\s/g, "") === b.replace(/\s/g, "")

export function followUps(input: {
  latest: string
  asked: InsightRow[]
  favorites: InsightRow[]
  rows: InsightRow[]
  fixtures: InsightFixture[]
  postMatch: boolean
}) {
  const { latest, asked, favorites, rows, fixtures, postMatch } = input
  const chips: string[] = []
  const teams = asked.length ? asked : []
  if (teams.length >= 2) {
    const [a, b] = teams
    const now = Date.now()
    const meetSoon = fixtures.some((f) => !f.status?.isFinished && involves(f, String(a.team.id)) && involves(f, String(b.team.id)) && new Date(f.date).getTime() - now < 14 * DAY)
    if (meetSoon) chips.push(`พรีวิว ${shortName(a)} vs ${shortName(b)}`)
    chips.push(`ถ้า ${shortName(a)} ชนะ ${shortName(b)} ตารางเปลี่ยนยังไง`, `ตัวยิงหลักของ ${shortName(a)} กับ ${shortName(b)}`)
  } else if (teams.length === 1) {
    const team = teams[0]
    const name = shortName(team)
    const next = nextFixture(fixtures, String(team.team.id))
    const opponentId = next ? (idOf(next.teams.home) === String(team.team.id) ? idOf(next.teams.away) : idOf(next.teams.home)) : ""
    const opponent = rows.find((row) => String(row.team.id) === opponentId)
    if (postMatch) chips.push(`ตัวจริง${name}นัดล่าสุด`)
    if (opponent) chips.push(`พรีวิว ${name} vs ${shortName(opponent)}`)
    chips.push(`ถ้า${name}ชนะนัดหน้า จะขึ้นอันดับไหน`, `ดาวซัลโวของ${name}`, `ตัวจริง${name}นัดล่าสุด`)
  } else {
    const favorite = favorites[0]
    if (favorite) chips.push(`${shortName(favorite)}นัดหน้าเจอใคร`)
    chips.push("ใครลุ้นแชมป์บ้าง", "ตารางคะแนนตอนนี้", "ใครยิงเยอะสุด")
  }
  if (PREVIEW_WORDS.test(latest)) chips.splice(0, chips.length, ...chips.filter((chip) => !chip.startsWith("พรีวิว")))
  return [...new Set(chips)].filter((chip) => !similar(chip, latest)).slice(0, 3)
}
