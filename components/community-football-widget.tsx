"use client"

import Link from "next/link"
import { useCallback, useEffect, useMemo, useState } from "react"
import useEmblaCarousel from "embla-carousel-react"
import useSWR from "swr"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { TeamCrest, type LiveFixture } from "@/components/community-live"
import { teamNameTh } from "@/lib/team-names-th"
import { cn } from "@/lib/utils"

// Sidebar widget for the community feed: latest results, a compact table and top scorers in one
// card, swiped (or switched with the tabs) instead of stacking three more panels.

const fetcher = (url: string) => fetch(url).then((res) => res.json())
const TZ = "Asia/Bangkok"
const dayFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" })
const timeFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })
const dateKeyFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" })

type StandingRow = {
  rank: number
  points: number
  goalsDiff: number
  team: { id: string; name: string; logo?: string }
  all: { played: number; win: number; draw: number; lose: number; goals: { for: number; against: number } }
}

type ScorerRow = {
  teamName?: string
  player: { id: string; name: string; photo?: string }
  statistics: Array<{ goals?: { total?: number | null } }>
}

const SLIDES = [
  { id: "results", label: "ผลบอล" },
  { id: "table", label: "ตารางคะแนน" },
  { id: "stats", label: "ดาวซัลโว" },
] as const

function shortTeam(team: { id?: string | number; name: string }) {
  return teamNameTh(team.id, team.name)
}

function matchHref(fixture: LiveFixture) {
  return `/matches?date=${dateKeyFormatter.format(new Date(fixture.date))}&match=${fixture.id}`
}

function zoneClass(rank: number) {
  if (rank <= 4) return "bg-primary"
  if (rank === 5) return "bg-sky-500"
  if (rank >= 18) return "bg-red-500"
  return "bg-transparent"
}

// Stacked like a score app: one line per team, so full Thai team names fit the narrow sidebar.
function ResultRow({ fixture }: { fixture: LiveFixture }) {
  const live = Boolean(fixture.status?.isLive)
  const finished = Boolean(fixture.status?.isFinished)
  const played = live || finished
  const home = fixture.goals.home ?? 0
  const away = fixture.goals.away ?? 0
  const sides = [
    { team: fixture.teams.home, score: home, won: finished && home > away },
    { team: fixture.teams.away, score: away, won: finished && away > home },
  ]
  return (
    <Link
      href={matchHref(fixture)}
      className="flex items-center gap-3 rounded-[10px] px-2 py-1 transition hover:bg-accent-soft"
    >
      <span className="min-w-0 flex-1 space-y-0.5">
        {sides.map((side) => (
          <span key={side.team.name} className="flex items-center gap-2">
            <TeamCrest src={side.team.logo} name={side.team.name} className="h-5 w-5 border-0 p-0" />
            <span className={cn("min-w-0 flex-1 truncate text-[13px]", side.won ? "font-bold text-foreground" : "text-foreground/80")}>
              {shortTeam(side.team)}
            </span>
            {played ? (
              <span className={cn("font-score text-[15px] tabular-nums", side.won ? "font-bold text-foreground" : "text-muted-foreground")}>
                {side.score}
              </span>
            ) : null}
          </span>
        ))}
      </span>
      <span
        className={cn(
          "w-11 shrink-0 border-l border-border pl-2 text-center text-[11px] font-semibold",
          live ? "text-red-500" : "text-muted-foreground",
        )}
      >
        {live ? `${fixture.status?.elapsed ?? ""}'` : finished ? "จบ" : timeFormatter.format(new Date(fixture.date))}
      </span>
    </Link>
  )
}

function SlideFooter({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="mt-auto flex items-center justify-center gap-1 pt-2 text-xs font-semibold text-primary hover:underline">
      {label}
      <ChevronRight className="h-3.5 w-3.5" />
    </Link>
  )
}

function ResultsSlide({ fixtures }: { fixtures: LiveFixture[] }) {
  const { live, recent, next } = useMemo(() => {
    const now = Date.now()
    const live = fixtures.filter((fixture) => fixture.status?.isLive)
    const recent = fixtures
      .filter((fixture) => fixture.status?.isFinished)
      .sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime())
      .slice(0, Math.max(0, 4 - live.length))
    const next = fixtures.find((fixture) => !fixture.status?.isLive && !fixture.status?.isFinished && new Date(fixture.date).getTime() > now)
    return { live, recent, next }
  }, [fixtures])

  if (!fixtures.length) return <SlideSkeleton rows={5} />

  return (
    <div className="flex h-full flex-col">
      {live.length ? (
        <>
          <p className="flex items-center gap-1.5 px-2 pb-1 text-[11px] font-bold text-red-500">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />
            กำลังแข่ง
          </p>
          {live.map((fixture) => <ResultRow key={fixture.id} fixture={fixture} />)}
        </>
      ) : null}
      {recent.length ? (
        <>
          <p className="px-2 pb-1 pt-1 text-[11px] font-semibold text-muted-foreground">
            ผลล่าสุด · {dayFormatter.format(new Date(recent[0].date))}
          </p>
          {recent.map((fixture) => <ResultRow key={fixture.id} fixture={fixture} />)}
        </>
      ) : null}
      {next ? (
        <div className="mt-2 rounded-[12px] border border-primary/20 bg-primary/5 px-1 pb-1 pt-2">
          <p className="px-2 text-[11px] font-semibold text-primary">นัดถัดไป · {dayFormatter.format(new Date(next.date))}</p>
          <ResultRow fixture={next} />
        </div>
      ) : null}
      <SlideFooter href="/matches" label="ดูโปรแกรมและผลทั้งหมด" />
    </div>
  )
}

function TableSlide({ rows }: { rows: StandingRow[] }) {
  if (!rows.length) return <SlideSkeleton rows={8} />
  return (
    <div className="flex h-full flex-col">
      <div className="grid grid-cols-[18px_minmax(0,1fr)_26px_30px_32px] items-center gap-1.5 px-2 pb-1 text-[10px] font-semibold uppercase text-muted-foreground">
        <span>#</span>
        <span>ทีม</span>
        <span className="text-center">แข่ง</span>
        <span className="text-center">+/-</span>
        <span className="text-right">แต้ม</span>
      </div>
      {rows.slice(0, 8).map((row) => (
        <Link
          key={row.team.id}
          href="/standings"
          className="relative grid grid-cols-[18px_minmax(0,1fr)_26px_30px_32px] items-center gap-1.5 rounded-[8px] px-2 py-[5px] text-[13px] transition hover:bg-accent-soft"
        >
          <span className={cn("absolute inset-y-1.5 left-0 w-[3px] rounded-full", zoneClass(row.rank))} aria-hidden />
          <span className="font-score font-semibold tabular-nums text-muted-foreground">{row.rank}</span>
          <span className="flex min-w-0 items-center gap-1.5">
            <TeamCrest src={row.team.logo} name={row.team.name} className="h-5 w-5 border-0 p-0" />
            <span className="truncate text-foreground">{shortTeam(row.team)}</span>
          </span>
          <span className="text-center font-score tabular-nums text-muted-foreground">{row.all.played}</span>
          <span className="text-center font-score tabular-nums text-muted-foreground">
            {row.goalsDiff > 0 ? `+${row.goalsDiff}` : row.goalsDiff}
          </span>
          <span className="text-right font-score text-[15px] font-bold tabular-nums text-foreground">{row.points}</span>
        </Link>
      ))}
      <div className="mt-1.5 flex items-center gap-3 px-2 text-[10px] text-muted-foreground">
        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-primary" />UCL</span>
        <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-500" />UEL</span>
      </div>
      <SlideFooter href="/standings" label="ดูตารางคะแนนเต็ม" />
    </div>
  )
}

function StatsSlide({ scorers, rows }: { scorers: ScorerRow[]; rows: StandingRow[] }) {
  const top = scorers.slice(0, 5).map((item) => ({
    id: item.player.id,
    name: item.player.name,
    photo: item.player.photo,
    team: item.teamName ? teamNameTh(undefined, item.teamName) : "",
    goals: Number(item.statistics?.[0]?.goals?.total || 0),
  }))
  const leaderGoals = Math.max(1, ...top.map((item) => item.goals))
  const bestAttack = rows.length ? rows.reduce((best, row) => (row.all.goals.for > best.all.goals.for ? row : best)) : null
  const bestDefence = rows.length ? rows.reduce((best, row) => (row.all.goals.against < best.all.goals.against ? row : best)) : null

  if (!top.length && !rows.length) return <SlideSkeleton rows={5} />

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-0.5">
        {top.map((player, index) => (
          <Link key={player.id} href={`/players/${player.id}`} className="flex items-center gap-2.5 rounded-[10px] px-2 py-1 transition hover:bg-accent-soft">
            <span className="w-3 font-score text-xs font-semibold tabular-nums text-muted-foreground">{index + 1}</span>
            <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full border border-border bg-muted">
              <span className="absolute inset-0 flex items-center justify-center text-xs font-bold text-muted-foreground">{player.name.charAt(0)}</span>
              {player.photo ? (
                <img
                  src={player.photo}
                  alt=""
                  className="relative h-full w-full object-cover"
                  loading="lazy"
                  onError={(event) => {
                    event.currentTarget.style.display = "none"
                  }}
                />
              ) : null}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[13px] font-semibold text-foreground">{player.name}</span>
                <span className="font-score text-base font-bold tabular-nums text-foreground">{player.goals}</span>
              </span>
              <span className="mt-0.5 flex items-center gap-2">
                <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                  <span
                    className={cn("block h-full rounded-full", index === 0 ? "bg-brand-accent" : "bg-primary/60")}
                    style={{ width: `${(player.goals / leaderGoals) * 100}%` }}
                  />
                </span>
                <span className="w-[72px] truncate text-right text-[10px] text-muted-foreground">{player.team}</span>
              </span>
            </span>
          </Link>
        ))}
      </div>

      {bestAttack && bestDefence ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          {[
            { label: "ยิงมากสุด", row: bestAttack, value: bestAttack.all.goals.for, unit: "ประตู" },
            { label: "เสียน้อยสุด", row: bestDefence, value: bestDefence.all.goals.against, unit: "ประตู" },
          ].map((item) => (
            <div key={item.label} className="rounded-[12px] bg-muted/70 px-2.5 py-2">
              <p className="text-[10px] font-semibold text-muted-foreground">{item.label}</p>
              <div className="mt-1 flex items-center gap-1.5">
                <TeamCrest src={item.row.team.logo} name={item.row.team.name} className="h-5 w-5 border-0 p-0" />
                <span className="truncate text-xs font-semibold text-foreground">{shortTeam(item.row.team)}</span>
              </div>
              <p className="mt-0.5 font-score text-lg font-bold leading-none tabular-nums text-foreground">
                {item.value} <span className="font-sans text-[10px] font-normal text-muted-foreground">{item.unit}</span>
              </p>
            </div>
          ))}
        </div>
      ) : null}
      <SlideFooter href="/stats" label="ดูสถิติทั้งหมด" />
    </div>
  )
}

function SlideSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-2 px-2 pt-1">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-7 animate-pulse rounded-md bg-muted" />
      ))}
    </div>
  )
}

export function CommunityFootballWidget({ fixtures, className }: { fixtures: LiveFixture[]; className?: string }) {
  const { data: standingsData } = useSWR<{ data: StandingRow[] }>("/api/football/standings", fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 5 * 60 * 1000,
  })
  const { data: scorersData } = useSWR<{ data: ScorerRow[] }>("/api/football/topscorers", fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 5 * 60 * 1000,
  })
  const rows = Array.isArray(standingsData?.data) ? standingsData.data : []
  const scorers = Array.isArray(scorersData?.data) ? scorersData.data : []

  const [emblaRef, emblaApi] = useEmblaCarousel({ align: "start", containScroll: "trimSnaps" })
  const [selected, setSelected] = useState(0)

  const onSelect = useCallback(() => {
    if (emblaApi) setSelected(emblaApi.selectedScrollSnap())
  }, [emblaApi])

  useEffect(() => {
    if (!emblaApi) return
    onSelect()
    emblaApi.on("select", onSelect)
    emblaApi.on("reInit", onSelect)
    return () => {
      emblaApi.off("select", onSelect)
      emblaApi.off("reInit", onSelect)
    }
  }, [emblaApi, onSelect])

  return (
    <section
      className={cn("overflow-hidden rounded-[12px] border border-border bg-card shadow-[0_8px_22px_rgba(0,0,0,0.12)]", className)}
      aria-roledescription="carousel"
      aria-label="ผลบอล ตารางคะแนน และสถิติพรีเมียร์ลีก"
    >
      <header className="relative overflow-hidden bg-primary px-4 dark:bg-[#123d22] pb-3 pt-3.5 text-white">
        <div className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-brand-accent/25 blur-2xl" />
        <div className="relative flex items-center justify-between">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-brand-accent">Premier League</p>
            <h2 className="text-base font-bold leading-tight">สนามบอลวันนี้</h2>
          </div>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => emblaApi?.scrollPrev()}
              disabled={selected === 0}
              aria-label="ก่อนหน้า"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/12 transition hover:bg-white/25 disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => emblaApi?.scrollNext()}
              disabled={selected === SLIDES.length - 1}
              aria-label="ถัดไป"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/12 transition hover:bg-white/25 disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="relative mt-3 grid grid-cols-3 gap-1 rounded-full bg-black/20 p-1" role="tablist">
          {SLIDES.map((slide, index) => (
            <button
              key={slide.id}
              type="button"
              role="tab"
              aria-selected={selected === index}
              onClick={() => emblaApi?.scrollTo(index)}
              className={cn(
                "rounded-full py-1 text-[12px] font-semibold transition",
                selected === index ? "bg-brand-accent text-brand-accent-foreground shadow" : "text-white/75 hover:text-white",
              )}
            >
              {slide.label}
            </button>
          ))}
        </div>
      </header>

      <div ref={emblaRef} className="overflow-hidden">
        <div className="flex">
          {[
            <ResultsSlide key="results" fixtures={fixtures} />,
            <TableSlide key="table" rows={rows} />,
            <StatsSlide key="stats" scorers={scorers} rows={rows} />,
          ].map((slide, index) => (
            <div
              key={SLIDES[index].id}
              role="tabpanel"
              aria-label={SLIDES[index].label}
              className="h-[392px] min-w-0 shrink-0 grow-0 basis-full px-2 pb-3 pt-2.5"
            >
              {slide}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
