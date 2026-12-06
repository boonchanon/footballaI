"use client"

import { useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import useSWR from "swr"
import { ArrowLeft, ShieldAlert } from "lucide-react"

import { Footer } from "@/components/footer"
import { Navigation } from "@/components/navigation"
import { PREMIER_LEAGUE_DATA_SEASON } from "@/lib/season"
import { countryNameTh } from "@/lib/team-names-th"
import { cn } from "@/lib/utils"

const fetcher = async (url: string) => {
  const response = await fetch(url)
  const payload = await response.json()
  if (!response.ok) throw new Error(payload?.error || "ไม่สามารถโหลดข้อมูลนักเตะได้")
  return payload
}

type Num = number | null | undefined

type PlayerResponse = {
  id: string
  name: string
  nameTh?: string
  teamNameTh?: string
  number?: number | null
  photo?: string
  nationality?: string
  age?: number | null
  injured?: boolean
  team?: { id?: string; name?: string; logo?: string }
  teamRank?: number | null
  position?: string
  captainCount?: number
  seasonStatus?: "NOT_STARTED" | "NO_APPEARANCE" | "HAS_STATS"
  nationalTeam?: { name: string; appearances: number; goals: number; assists: number } | null
  statistics?: {
    games?: { appearences?: number; minutes?: number; rating?: string | null }
    goals?: { total?: number; assists?: number }
    shots?: { total?: Num }
    passes?: { total?: number; key?: Num; accuracy?: number; accuracyPercent?: Num; crosses?: number }
    tackles?: { total?: number; blocks?: number; interceptions?: number; clearances?: number }
    duels?: { total?: number; won?: number; winPercent?: Num }
    dribbles?: { attempts?: number; success?: number; successPercent?: Num }
    fouls?: { committed?: number }
    cards?: { yellow?: number; red?: number }
    penalty?: { won?: number; scored?: number; missed?: number }
    goalkeeper?: { saves?: number; insideBoxSaves?: number; goalsConceded?: number }
    possession?: { dispossessed?: number }
    meta?: { woodwork?: number }
  }
}

type LeaderboardPlayer = { id: string }

const LEADERBOARD_LABELS: Record<string, string> = {
  goals: "ดาวซัลโว",
  assists: "แอสซิสต์",
  contributions: "มีส่วนร่วมกับประตู",
  shots: "ยิงมากที่สุด",
  keyPasses: "คีย์พาส",
  penalties: "ยิงจุดโทษเข้า",
  rating: "เรตติ้งเฉลี่ย",
  tackles: "แท็กเกิล",
  saves: "เซฟ",
  appearances: "ลงสนาม",
  yellowCards: "ใบเหลือง",
}

function positionLabel(position?: string) {
  const value = String(position || "").toLowerCase()
  if (value.includes("goal")) return "ผู้รักษาประตู"
  if (value.includes("def")) return "กองหลัง"
  if (value.includes("mid")) return "กองกลาง"
  if (value.includes("for") || value.includes("attack")) return "กองหน้า"
  return ""
}

const show = (value: Num) => (typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("th-TH") : "–")
const showPercent = (value: Num) => (typeof value === "number" && Number.isFinite(value) ? `${Math.round(value)}%` : "–")
const percentOf = (part?: number, total?: number) => (total && total > 0 ? ((part || 0) / total) * 100 : null)
const per90 = (value: number | undefined, minutes: number | undefined) =>
  minutes && minutes >= 90 && typeof value === "number" ? ((value / minutes) * 90).toFixed(2) : "–"

function PlayerPhoto({ src, name, className }: { src?: string; name: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  const initials = name.split(" ").filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase()
  return (
    <span className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted font-semibold text-primary", className)}>
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={name} className="h-full w-full object-cover object-top" onError={() => setFailed(true)} />
      ) : (
        initials
      )}
    </span>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[16px] border border-border/70 bg-card px-5 py-4">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      <dl className="mt-2 divide-y divide-border/60">{children}</dl>
    </section>
  )
}

function Row({ label, value, percent }: { label: string; value: string; percent?: number | null }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="flex items-center gap-3">
        {typeof percent === "number" ? (
          <span className="hidden h-1 w-20 overflow-hidden rounded-full bg-muted sm:block">
            <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
          </span>
        ) : null}
        <span className="min-w-10 text-right text-sm font-semibold tabular-nums text-foreground">{value}</span>
      </dd>
    </div>
  )
}

function KeyStat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="px-4 py-4 text-center">
      <p className="font-score text-3xl font-semibold leading-none tabular-nums text-foreground md:text-4xl">{value}</p>
      <p className="mt-1.5 text-xs text-muted-foreground">{label}</p>
      {hint ? <p className="text-[10px] text-muted-foreground/80">{hint}</p> : null}
    </div>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <Navigation />
      <main className="container mx-auto max-w-[1000px] px-4 py-8 sm:px-6 md:py-12">{children}</main>
      <Footer />
    </div>
  )
}

export default function PlayerDetailPage() {
  const params = useParams()
  const playerId = params.id as string
  const { data, isLoading, error } = useSWR<{ data: PlayerResponse | null }>(`/api/football/players/${playerId}`, fetcher, {
    revalidateOnFocus: false,
  })
  const { data: boards } = useSWR<{ data: Record<string, LeaderboardPlayer[]> }>("/api/football/player-stats", fetcher, { revalidateOnFocus: false })
  const player = data?.data ?? null

  if (isLoading) {
    return (
      <Shell>
        <div className="h-4 w-28 animate-pulse rounded bg-muted" />
        <div className="mt-8 flex items-center gap-5">
          <div className="h-24 w-24 animate-pulse rounded-full bg-muted" />
          <div className="space-y-2">
            <div className="h-7 w-56 animate-pulse rounded bg-muted" />
            <div className="h-4 w-40 animate-pulse rounded bg-muted" />
          </div>
        </div>
        <div className="mt-8 h-24 animate-pulse rounded-[16px] bg-muted/60" />
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="h-64 animate-pulse rounded-[16px] bg-muted/60" />
          <div className="h-64 animate-pulse rounded-[16px] bg-muted/60" />
        </div>
      </Shell>
    )
  }

  if (error || !player) {
    return (
      <Shell>
        <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
          <ShieldAlert className="h-8 w-8 text-muted-foreground" />
          <h1 className="mt-3 text-xl font-semibold">ไม่พบข้อมูลนักเตะ</h1>
          <Link href="/players" className="mt-4 text-sm text-primary hover:underline">
            กลับไปหน้าสถิตินักเตะ
          </Link>
        </div>
      </Shell>
    )
  }

  const stats = player.statistics || {}
  const games = stats.games || {}
  const goals = stats.goals || {}
  const passes = stats.passes || {}
  const tackles = stats.tackles || {}
  const duels = stats.duels || {}
  const dribbles = stats.dribbles || {}
  const cards = stats.cards || {}
  const penalty = stats.penalty || {}
  const keeper = stats.goalkeeper || {}
  const minutes = games.minutes || 0
  const isGoalkeeper = String(player.position || "").toLowerCase().includes("goal")
  const hasStats = player.seasonStatus !== "NOT_STARTED" && (games.appearences || 0) > 0
  const position = positionLabel(player.position)

  const rankings = Object.entries(boards?.data || {})
    .map(([key, list]) => ({ key, rank: (list || []).findIndex((entry) => entry.id === player.id) + 1 }))
    .filter((entry) => entry.rank > 0 && LEADERBOARD_LABELS[entry.key])
    .sort((left, right) => left.rank - right.rank)

  const facts = [
    position,
    player.number ? `เบอร์ ${player.number}` : "",
    player.age ? `อายุ ${player.age} ปี` : "",
    countryNameTh(player.nationality),
  ].filter(Boolean)

  return (
    <Shell>
      <Link href="/players" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" />
        สถิตินักเตะ
      </Link>

      <header className="mt-6 flex flex-col gap-5 sm:flex-row sm:items-center">
        <PlayerPhoto src={player.photo} name={player.name} className="h-24 w-24 text-2xl md:h-28 md:w-28" />
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-display leading-tight text-foreground md:text-4xl">{player.nameTh || player.name}</h1>
          {player.nameTh ? <p className="text-sm text-muted-foreground">{player.name}</p> : null}
          {player.team?.name ? (
            <Link
              href={player.team.id ? `/teams/${player.team.id}` : "/teams"}
              className="mt-1.5 inline-flex items-center gap-2 text-sm font-medium text-foreground/80 hover:text-primary"
            >
              {player.team.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={player.team.logo} alt={player.team.name} className="h-5 w-5 object-contain" />
              ) : null}
              {player.teamNameTh || player.team.name}
              {player.teamRank ? <span className="text-xs font-normal text-muted-foreground">· อันดับ {player.teamRank} ในตาราง</span> : null}
            </Link>
          ) : null}
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {facts.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
            {player.captainCount ? <span>กัปตัน {player.captainCount} นัด</span> : null}
            <span className={player.injured ? "font-semibold text-destructive" : "text-primary"}>{player.injured ? "บาดเจ็บ" : "พร้อมลงเล่น"}</span>
          </p>
        </div>
        {games.rating && hasStats ? (
          <div className="sm:text-right">
            <p className="font-score text-4xl font-semibold leading-none text-primary">{Number(games.rating).toFixed(2)}</p>
            <p className="mt-1 text-xs text-muted-foreground">เรตติ้งเฉลี่ย</p>
          </div>
        ) : null}
      </header>

      {rankings.length ? (
        <div className="mt-5 flex flex-wrap gap-2">
          {rankings.map((entry) => (
            <Link
              key={entry.key}
              href="/players"
              className="rounded-full border border-primary/25 bg-primary/5 px-3 py-1 text-xs text-primary hover:bg-primary/10"
            >
              อันดับ {entry.rank} {LEADERBOARD_LABELS[entry.key]}
            </Link>
          ))}
        </div>
      ) : null}

      {!hasStats ? (
        <p className="mt-8 rounded-[16px] border border-dashed border-border px-5 py-10 text-center text-sm text-muted-foreground">
          ยังไม่ได้ลงสนามในพรีเมียร์ลีกฤดูกาล {PREMIER_LEAGUE_DATA_SEASON.labelLong}
        </p>
      ) : (
        <>
          <div className="mt-8 grid grid-cols-2 divide-border/60 rounded-[16px] border border-border/70 bg-card sm:grid-cols-4 sm:divide-x [&>*:nth-child(-n+2)]:border-b [&>*:nth-child(-n+2)]:border-border/60 sm:[&>*:nth-child(-n+2)]:border-b-0">
            <KeyStat label="ลงเล่น" value={show(games.appearences)} hint={minutes ? `${minutes.toLocaleString("th-TH")} นาที` : undefined} />
            {isGoalkeeper ? (
              <>
                <KeyStat label="เซฟ" value={show(keeper.saves)} />
                <KeyStat label="เสียประตู" value={show(keeper.goalsConceded)} />
                <KeyStat
                  label="เซฟสำเร็จ"
                  value={showPercent(percentOf(keeper.saves, (keeper.saves || 0) + (keeper.goalsConceded || 0)))}
                  hint="เซฟ ÷ (เซฟ + เสียประตู)"
                />
              </>
            ) : (
              <>
                <KeyStat label="ประตู" value={show(goals.total)} hint={`${per90(goals.total, minutes)} ต่อ 90 นาที`} />
                <KeyStat label="แอสซิสต์" value={show(goals.assists)} hint={`${per90(goals.assists, minutes)} ต่อ 90 นาที`} />
                <KeyStat
                  label="นาทีต่อการมีส่วนร่วม"
                  value={(goals.total || 0) + (goals.assists || 0) > 0 ? show(Math.round(minutes / ((goals.total || 0) + (goals.assists || 0)))) : "–"}
                  hint="ประตู + แอสซิสต์"
                />
              </>
            )}
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {isGoalkeeper ? (
              <Section title="ผู้รักษาประตู">
                <Row label="เซฟทั้งหมด" value={show(keeper.saves)} />
                <Row label="เซฟในกรอบเขตโทษ" value={show(keeper.insideBoxSaves)} percent={percentOf(keeper.insideBoxSaves, keeper.saves)} />
                <Row label="เสียประตู" value={show(keeper.goalsConceded)} />
                <Row label="เสียประตูต่อนัด" value={games.appearences ? ((keeper.goalsConceded || 0) / games.appearences).toFixed(2) : "–"} />
                <Row label="เคลียร์บอล" value={show(tackles.clearances)} />
              </Section>
            ) : (
              <Section title="เกมรุก">
                <Row label="ประตู" value={show(goals.total)} />
                <Row label="แอสซิสต์" value={show(goals.assists)} />
                <Row label="ยิงทั้งหมด" value={show(stats.shots?.total)} />
                <Row label="ยิงจุดโทษเข้า / พลาด" value={`${show(penalty.scored)} / ${show(penalty.missed)}`} />
                <Row label="เลี้ยงผ่านสำเร็จ" value={`${show(dribbles.success)} / ${show(dribbles.attempts)}`} percent={dribbles.successPercent} />
                <Row label="ชนเสา/คาน" value={show(stats.meta?.woodwork)} />
              </Section>
            )}

            <Section title="การจ่ายบอล">
              <Row label="จ่ายบอลทั้งหมด" value={show(passes.total)} />
              <Row label="จ่ายสำเร็จ" value={show(passes.accuracy)} />
              <Row label="ความแม่นยำ" value={showPercent(passes.accuracyPercent)} percent={passes.accuracyPercent} />
              <Row label="คีย์พาส" value={show(passes.key)} />
              <Row label="ครอส" value={show(passes.crosses)} />
            </Section>

            <Section title="เกมรับและการดวล">
              <Row label="แท็กเกิล" value={show(tackles.total)} />
              <Row label="ตัดบอล" value={show(tackles.interceptions)} />
              <Row label="บล็อก" value={show(tackles.blocks)} />
              {!isGoalkeeper ? <Row label="เคลียร์บอล" value={show(tackles.clearances)} /> : null}
              <Row label="ดวลชนะ" value={`${show(duels.won)} / ${show(duels.total)}`} percent={duels.winPercent} />
              <Row label="เสียบอล" value={show(stats.possession?.dispossessed)} />
            </Section>

            <Section title="วินัย">
              <Row label="ใบเหลือง" value={show(cards.yellow)} />
              <Row label="ใบแดง" value={show(cards.red)} />
              <Row label="ทำฟาวล์" value={show(stats.fouls?.committed)} />
              <Row label="ได้จุดโทษ" value={show(penalty.won)} />
            </Section>
          </div>
        </>
      )}

      {player.nationalTeam ? (
        <p className="mt-4 rounded-[16px] border border-border/70 bg-card px-5 py-3 text-sm text-muted-foreground">
          ทีมชาติ{countryNameTh(player.nationalTeam.name)}: {player.nationalTeam.appearances} นัด · {player.nationalTeam.goals} ประตู · {player.nationalTeam.assists} แอสซิสต์
          <span className="text-xs"> (ไม่นับรวมในสถิติด้านบน)</span>
        </p>
      ) : null}

      <p className="mt-8 text-center text-[11px] text-muted-foreground">
        สถิติพรีเมียร์ลีกฤดูกาล {PREMIER_LEAGUE_DATA_SEASON.labelLong} จาก AllSportsAPI · "–" คือแหล่งข้อมูลไม่ได้บันทึกค่านี้ · ชื่อภาษาไทยถอดเสียงโดย AI
      </p>
    </Shell>
  )
}
