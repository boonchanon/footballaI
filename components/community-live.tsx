"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"
import useSWR from "swr"
import { Flame, Loader2, MessagesSquare, Newspaper, Play, Shield, Trophy } from "lucide-react"

import { fetchJson } from "@/lib/api-client"
import { teamNameTh } from "@/lib/team-names-th"
import { cn } from "@/lib/utils"

const THAI_TIME_ZONE = "Asia/Bangkok"
const fetcher = (url: string) => fetch(url).then((res) => res.json())

export type LiveFixture = {
  id: string | number
  date: string
  teams: { home: { id?: string | number; name: string; logo?: string }; away: { id?: string | number; name: string; logo?: string } }
  goals: { home: number | null; away: number | null }
  status: { isLive?: boolean; isFinished?: boolean; elapsed?: number | null }
}

type HighlightItem = { matchId: string; video: { videoId: string; title: string; channelName: string; publishedAt?: string } }

type PollSummary = { fixtureId: string; counts: { home: number; draw: number; away: number }; total: number; myChoice: "home" | "draw" | "away" | null }

const dayFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: THAI_TIME_ZONE, weekday: "short", day: "numeric", month: "short" })
const timeFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: THAI_TIME_ZONE, hour: "2-digit", minute: "2-digit" })
const dateKeyFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: THAI_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" })

function relativeDay(value: string) {
  const key = dateKeyFormatter.format(new Date(value))
  if (key === dateKeyFormatter.format(new Date())) return "วันนี้"
  if (key === dateKeyFormatter.format(new Date(Date.now() + 86400000))) return "พรุ่งนี้"
  if (key === dateKeyFormatter.format(new Date(Date.now() - 86400000))) return "เมื่อวาน"
  return dayFormatter.format(new Date(value))
}

function countdown(value: string, now: number) {
  const diff = new Date(value).getTime() - now
  if (diff <= 0) return "ใกล้เริ่มแล้ว"
  const minutes = Math.floor(diff / 60000)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  if (days > 0) return `อีก ${days} วัน ${hours} ชม.`
  if (hours > 0) return `อีก ${hours} ชม. ${minutes % 60} น.`
  return `อีก ${minutes % 60} นาที`
}

function matchPageHref(fixture: LiveFixture) {
  return `/matches?date=${dateKeyFormatter.format(new Date(fixture.date))}&match=${fixture.id}`
}

function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(timer)
  }, [intervalMs])
  return now
}

// ---------- data ----------

export function useCommunityFixtures() {
  const { data: seasonData } = useSWR<{ data: LiveFixture[] }>("/api/football/fixtures?type=all&limit=380", fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 5 * 60 * 1000,
  })
  const { data: liveData } = useSWR<{ data: LiveFixture[] }>("/api/football/fixtures?type=live", fetcher, { refreshInterval: 60000 })
  return useMemo(() => {
    const byId = new Map<string, LiveFixture>()
    for (const fixture of Array.isArray(seasonData?.data) ? seasonData.data : []) byId.set(String(fixture.id), fixture)
    for (const fixture of Array.isArray(liveData?.data) ? liveData.data : []) byId.set(String(fixture.id), { ...byId.get(String(fixture.id)), ...fixture })
    return Array.from(byId.values()).sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime())
  }, [seasonData, liveData])
}

function normalizeTeam(value: string) {
  return value.trim().toLowerCase().replace(/[\s._-]+/g, " ")
}

// Profiles store the favourite team as free text ("Chelsea", "man city"), so match loosely.
export function useTeamLookup(fixtures: LiveFixture[]) {
  return useMemo(() => {
    const teams = new Map<string, { name: string; logo?: string }>()
    for (const fixture of fixtures) {
      for (const side of [fixture.teams.home, fixture.teams.away]) {
        if (side?.name && !teams.has(normalizeTeam(side.name))) teams.set(normalizeTeam(side.name), { name: side.name, logo: side.logo })
      }
    }
    const list = Array.from(teams.values())
    return (value?: string | null) => {
      const wanted = normalizeTeam(String(value || ""))
      if (!wanted) return null
      return (
        teams.get(wanted) ||
        list.find((team) => normalizeTeam(team.name).includes(wanted) || wanted.includes(normalizeTeam(team.name))) ||
        null
      )
    }
  }, [fixtures])
}

// ---------- small pieces ----------

export function TeamCrest({ src, name, className }: { src?: string; name: string; className?: string }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-card p-1", className)} title={name}>
      {src ? <img src={src} alt={name} className="h-full w-full object-contain" loading="lazy" /> : <Shield className="h-1/2 w-1/2 text-muted-foreground" />}
    </span>
  )
}

function LiveBadge({ elapsed }: { elapsed?: number | null }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold text-white">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
      LIVE{elapsed ? ` ${elapsed}'` : ""}
    </span>
  )
}

// ---------- hot matches strip ----------

function pickHotMatches(fixtures: LiveFixture[], now: number) {
  const live = fixtures.filter((fixture) => fixture.status?.isLive)
  const soon = fixtures.filter((fixture) => {
    const kickoff = new Date(fixture.date).getTime()
    return !fixture.status?.isLive && !fixture.status?.isFinished && kickoff > now - 2 * 3600000 && kickoff < now + 48 * 3600000
  })
  const justFinished = fixtures
    .filter((fixture) => fixture.status?.isFinished && new Date(fixture.date).getTime() > now - 18 * 3600000)
    .reverse()
  let picked = [...live, ...soon]
  if (picked.length < 4) {
    const upcoming = fixtures.filter((fixture) => !fixture.status?.isFinished && !fixture.status?.isLive && new Date(fixture.date).getTime() > now)
    picked = [...picked, ...upcoming.filter((fixture) => !picked.includes(fixture)).slice(0, 4 - picked.length)]
  }
  return [...picked, ...justFinished].slice(0, 10)
}

function HotMatchCard({ fixture, now }: { fixture: LiveFixture; now: number }) {
  const live = Boolean(fixture.status?.isLive)
  const finished = Boolean(fixture.status?.isFinished)
  const showScore = live || finished
  return (
    <Link
      href={`/community/matches/${fixture.id}`}
      className={cn(
        "group flex w-[220px] shrink-0 snap-start flex-col rounded-[16px] border bg-card p-3 transition hover:-translate-y-0.5 hover:shadow-lg",
        live ? "border-red-500/50 shadow-[0_0_0_1px_rgba(239,68,68,0.15)]" : "border-border hover:border-primary/40",
      )}
    >
      <div className="flex items-center justify-between text-[11px]">
        {live ? (
          <LiveBadge elapsed={fixture.status?.elapsed} />
        ) : finished ? (
          <span className="rounded-full bg-muted px-2 py-0.5 font-semibold text-muted-foreground">จบแล้ว</span>
        ) : (
          <span className="font-semibold text-muted-foreground">
            {relativeDay(fixture.date)} {timeFormatter.format(new Date(fixture.date))}
          </span>
        )}
        {!live && !finished ? <span className="font-bold text-primary">{countdown(fixture.date, now)}</span> : null}
      </div>
      <div className="mt-3 space-y-2">
        {(["home", "away"] as const).map((side) => (
          <div key={side} className="flex items-center gap-2">
            <TeamCrest src={fixture.teams[side].logo} name={fixture.teams[side].name} className="h-7 w-7" />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{teamNameTh(fixture.teams[side].id, fixture.teams[side].name)}</span>
            {showScore ? <span className="text-base font-black tabular-nums text-foreground">{fixture.goals[side] ?? 0}</span> : null}
          </div>
        ))}
      </div>
      <span
        className={cn(
          "mt-3 inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition",
          live ? "bg-red-500 text-white" : "bg-primary/10 text-primary group-hover:bg-primary group-hover:text-primary-foreground",
        )}
      >
        <MessagesSquare className="h-3.5 w-3.5" />
        {finished ? "คุยหลังเกม" : "เข้าห้องคุย"}
      </span>
    </Link>
  )
}

// ---------- daily poll ----------

function MatchPoll({ fixture, now, onRequireLogin }: { fixture: LiveFixture; now: number; onRequireLogin: () => boolean }) {
  const key = `/api/community/match-poll?fixtureId=${fixture.id}`
  const { data, mutate } = useSWR<PollSummary>(key, (url: string) => fetchJson<PollSummary>(url.replace(/^\/api/, "")), { refreshInterval: 30000 })
  const [voting, setVoting] = useState<string | null>(null)
  const [error, setError] = useState("")
  const closed = new Date(fixture.date).getTime() <= now || Boolean(fixture.status?.isLive || fixture.status?.isFinished)
  const showResults = Boolean(data?.myChoice) || closed

  async function vote(choice: "home" | "draw" | "away") {
    if (closed || !onRequireLogin()) return
    setVoting(choice)
    setError("")
    try {
      const result = await fetchJson<PollSummary>("/community/match-poll", { method: "POST", body: JSON.stringify({ fixtureId: String(fixture.id), choice }) })
      await mutate(result, false)
    } catch (err) {
      setError(err instanceof Error ? err.message : "โหวตไม่สำเร็จ")
    } finally {
      setVoting(null)
    }
  }

  const options = [
    { id: "home" as const, label: teamNameTh(fixture.teams.home.id, fixture.teams.home.name), logo: fixture.teams.home.logo },
    { id: "draw" as const, label: "เสมอ", logo: undefined },
    { id: "away" as const, label: teamNameTh(fixture.teams.away.id, fixture.teams.away.name), logo: fixture.teams.away.logo },
  ]

  return (
    <div className="rounded-[16px] border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/15 text-primary">
            <Trophy className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-black text-foreground">โหวตประจำวัน · {relativeDay(fixture.date)}ใครชนะ?</p>
            <p className="text-[11px] text-muted-foreground">
              {teamNameTh(fixture.teams.home.id, fixture.teams.home.name)} vs {teamNameTh(fixture.teams.away.id, fixture.teams.away.name)} · {timeFormatter.format(new Date(fixture.date))} น.
            </p>
          </div>
        </div>
        <span className="text-[11px] font-semibold text-muted-foreground">
          {data?.total ? `${data.total.toLocaleString("th-TH")} คนโหวต` : "เป็นคนแรกที่โหวต!"} · {closed ? "ปิดโหวตแล้ว" : `ปิดโหวต${countdown(fixture.date, now).replace("อีก ", "ในอีก ")}`}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {options.map((option) => {
          const count = data?.counts?.[option.id] || 0
          const percent = data?.total ? Math.round((count / data.total) * 100) : 0
          const mine = data?.myChoice === option.id
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => void vote(option.id)}
              disabled={closed || Boolean(voting)}
              className={cn(
                "relative flex min-h-[76px] flex-col items-center justify-center gap-1 overflow-hidden rounded-[12px] border bg-background/70 px-2 py-2 text-center transition disabled:cursor-default",
                mine ? "border-primary ring-1 ring-primary" : "border-border hover:border-primary/50",
              )}
            >
              {showResults ? <span className="absolute inset-x-0 bottom-0 bg-primary/15 transition-all" style={{ height: `${percent}%` }} /> : null}
              <span className="relative flex h-7 items-center justify-center">
                {voting === option.id ? (
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                ) : option.id === "draw" ? (
                  <span className="text-lg">🤝</span>
                ) : (
                  <TeamCrest src={option.logo} name={option.label} className="h-7 w-7" />
                )}
              </span>
              <span className="relative line-clamp-1 text-[11px] font-semibold text-foreground">{option.label}</span>
              {showResults ? <span className="relative text-sm font-black tabular-nums text-primary">{percent}%</span> : null}
            </button>
          )
        })}
      </div>
      {error ? <p className="mt-2 text-xs text-red-500">{error}</p> : null}
      {data?.myChoice && !closed ? <p className="mt-2 text-[11px] text-muted-foreground">คุณโหวตแล้ว · แตะตัวเลือกอื่นเพื่อเปลี่ยนได้ก่อนเตะ</p> : null}
    </div>
  )
}

export function CommunityHotMatches({ fixtures, onRequireLogin }: { fixtures: LiveFixture[]; onRequireLogin: () => boolean }) {
  const now = useNow()
  const hot = useMemo(() => pickHotMatches(fixtures, now), [fixtures, now])
  const pollFixture = useMemo(
    () =>
      fixtures.find((fixture) => !fixture.status?.isLive && !fixture.status?.isFinished && new Date(fixture.date).getTime() > now) || null,
    [fixtures, now],
  )
  const liveCount = hot.filter((fixture) => fixture.status?.isLive).length

  if (!fixtures.length) {
    return <div className="h-[200px] animate-pulse rounded-[20px] border border-border bg-card/70" />
  }
  if (!hot.length && !pollFixture) return null

  return (
    <section className="space-y-3 rounded-[20px] border border-border bg-card/60 p-3 sm:p-4">
      {hot.length ? (
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-base font-black text-foreground">
              <Flame className="h-4 w-4 text-orange-500" />
              แมตช์ร้อนตอนนี้
              {liveCount ? <span className="ml-1 rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-bold text-red-500">{liveCount} กำลังแข่ง</span> : null}
            </h2>
            <Link href="/community/matches" className="text-xs font-semibold text-primary hover:underline">
              ห้องคุยทั้งหมด
            </Link>
          </div>
          <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
            {hot.map((fixture) => (
              <HotMatchCard key={fixture.id} fixture={fixture} now={now} />
            ))}
          </div>
        </div>
      ) : null}
      {pollFixture ? <MatchPoll fixture={pollFixture} now={now} onRequireLogin={onRequireLogin} /> : null}
    </section>
  )
}

// ---------- highlight card in the feed ----------

export function useRecentHighlights() {
  const { data } = useSWR<{ data: HighlightItem[] }>("/api/football/highlights/recent", fetcher, { revalidateOnFocus: false })
  return Array.isArray(data?.data) ? data.data : []
}

export function CommunityHighlightCard({ item, fixtures }: { item: HighlightItem; fixtures: LiveFixture[] }) {
  const [playing, setPlaying] = useState(false)
  const fixture = fixtures.find((entry) => String(entry.id) === item.matchId)
  return (
    <div className="overflow-hidden rounded-[20px] border border-border bg-card">
      <div className="flex items-center justify-between gap-2 px-4 pt-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/10 px-2.5 py-1 text-[11px] font-bold text-red-500">
          <Play className="h-3 w-3 fill-current" />
          ไฮไลต์ล่าสุด
        </span>
        <span className="truncate text-[11px] text-muted-foreground">จากช่องทางการ {item.video.channelName}</span>
      </div>
      {fixture ? (
        <div className="flex items-center justify-center gap-3 px-4 pt-3">
          <TeamCrest src={fixture.teams.home.logo} name={fixture.teams.home.name} className="h-8 w-8" />
          <span className="text-lg font-black tabular-nums text-foreground">
            {fixture.goals.home ?? "-"} - {fixture.goals.away ?? "-"}
          </span>
          <TeamCrest src={fixture.teams.away.logo} name={fixture.teams.away.name} className="h-8 w-8" />
        </div>
      ) : null}
      <p className="line-clamp-2 px-4 pt-2 text-center text-sm font-semibold text-foreground">{item.video.title}</p>
      <div className="relative mx-4 mt-3 aspect-video overflow-hidden rounded-[14px] bg-black sm:mx-auto sm:w-[calc(100%-2rem)] sm:max-w-[600px]">
        {playing ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${item.video.videoId}?autoplay=1&rel=0`}
            title={item.video.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="absolute inset-0 h-full w-full"
          />
        ) : (
          <button type="button" onClick={() => setPlaying(true)} className="group absolute inset-0" aria-label="เล่นไฮไลต์">
            <img src={`https://i.ytimg.com/vi/${item.video.videoId}/hqdefault.jpg`} alt={item.video.title} className="h-full w-full object-cover opacity-90 transition group-hover:opacity-100" loading="lazy" />
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white shadow-xl transition group-hover:scale-110">
                <Play className="ml-1 h-6 w-6 fill-current" />
              </span>
            </span>
          </button>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        {fixture ? (
          <Link href={`/community/matches/${fixture.id}`} className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline">
            <MessagesSquare className="h-3.5 w-3.5" />
            ไปคุยในห้องแมตช์นี้
          </Link>
        ) : (
          <span />
        )}
        {fixture ? (
          <Link href={matchPageHref(fixture)} className="text-xs font-semibold text-muted-foreground hover:text-foreground">
            ดูสถิติแมตช์
          </Link>
        ) : null}
      </div>
    </div>
  )
}

// "[Highlights] Premier League 2026/27 : A vs B (6-12-69)" -> "A vs B"
function highlightLabel(title: string) {
  return title
    .replace(/^\[[^\]]*\]\s*/, "")
    .replace(/^premier league[^:]*:\s*/i, "")
    .replace(/\s*\([\d-]+\)\s*$/, "")
    .trim()
}

// Sidebar list of recent highlights: one player on top, the rest as rows that switch the player.
export function CommunityHighlightsPanel({ items, fixtures, limit = 5 }: { items: HighlightItem[]; fixtures: LiveFixture[]; limit?: number }) {
  const clips = items.slice(0, limit)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const active = clips.find((item) => item.video.videoId === activeId) || clips[0]
  if (!active) return null
  const fixtureOf = (item: HighlightItem) => fixtures.find((entry) => String(entry.id) === item.matchId)
  const activeFixture = fixtureOf(active)

  return (
    <section className="overflow-hidden rounded-[20px] border border-border bg-card shadow-[var(--shadow-surface)]">
      <header className="flex items-center justify-between gap-2 px-4 pb-2.5 pt-4">
        <h2 className="inline-flex items-center gap-2 text-base font-semibold text-foreground">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-white">
            <Play className="ml-0.5 h-3 w-3 fill-current" />
          </span>
          ไฮไลต์ล่าสุด
        </h2>
        <span className="text-[11px] text-muted-foreground">{active.video.channelName}</span>
      </header>

      <div className="relative mx-3 aspect-video overflow-hidden rounded-[14px] bg-black">
        {playing ? (
          <iframe
            key={active.video.videoId}
            src={`https://www.youtube-nocookie.com/embed/${active.video.videoId}?autoplay=1&rel=0`}
            title={active.video.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="absolute inset-0 h-full w-full"
          />
        ) : (
          <button type="button" onClick={() => setPlaying(true)} className="group absolute inset-0" aria-label={`เล่นไฮไลต์ ${highlightLabel(active.video.title)}`}>
            <img src={`https://i.ytimg.com/vi/${active.video.videoId}/hqdefault.jpg`} alt="" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
            <span className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-600 text-white shadow-xl transition group-hover:scale-110">
                <Play className="ml-0.5 h-5 w-5 fill-current" />
              </span>
            </span>
          </button>
        )}
      </div>

      <div className="px-4 pt-2.5">
        {activeFixture ? (
          <div className="flex items-center gap-2">
            <TeamCrest src={activeFixture.teams.home.logo} name={activeFixture.teams.home.name} className="h-6 w-6" />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
              {teamNameTh(activeFixture.teams.home.id, activeFixture.teams.home.name)}
            </span>
            <span className="font-score text-lg font-semibold tabular-nums text-foreground">
              {activeFixture.goals.home ?? "-"}–{activeFixture.goals.away ?? "-"}
            </span>
            <span className="min-w-0 flex-1 truncate text-right text-sm font-semibold text-foreground">
              {teamNameTh(activeFixture.teams.away.id, activeFixture.teams.away.name)}
            </span>
            <TeamCrest src={activeFixture.teams.away.logo} name={activeFixture.teams.away.name} className="h-6 w-6" />
          </div>
        ) : (
          <p className="line-clamp-2 text-sm font-semibold text-foreground">{highlightLabel(active.video.title)}</p>
        )}
        {activeFixture ? (
          <div className="mt-1.5 flex items-center justify-between text-[11px]">
            <Link href={`/community/matches/${activeFixture.id}`} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
              <MessagesSquare className="h-3 w-3" />
              คุยในห้องแมตช์
            </Link>
            <Link href={matchPageHref(activeFixture)} className="text-muted-foreground hover:text-foreground">
              ดูสถิติแมตช์
            </Link>
          </div>
        ) : null}
      </div>

      <ul className="mt-2 divide-y divide-border/60 border-t border-border/60">
        {clips
          .filter((item) => item !== active)
          .map((item) => {
            const fixture = fixtureOf(item)
            return (
              <li key={item.video.videoId}>
                <button
                  type="button"
                  onClick={() => {
                    setActiveId(item.video.videoId)
                    setPlaying(true)
                  }}
                  className="group flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-muted/50"
                >
                  <span className="relative h-12 w-20 shrink-0 overflow-hidden rounded-[8px] bg-black">
                    <img src={`https://i.ytimg.com/vi/${item.video.videoId}/mqdefault.jpg`} alt="" loading="lazy" className="h-full w-full object-cover" />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 transition group-hover:opacity-100">
                      <Play className="h-4 w-4 fill-white text-white" />
                    </span>
                  </span>
                  {fixture ? (
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <TeamCrest src={fixture.teams.home.logo} name={fixture.teams.home.name} className="h-4 w-4 border-0 p-0" />
                        <span className="font-score text-sm font-semibold tabular-nums text-foreground">
                          {fixture.goals.home ?? "-"}–{fixture.goals.away ?? "-"}
                        </span>
                        <TeamCrest src={fixture.teams.away.logo} name={fixture.teams.away.name} className="h-4 w-4 border-0 p-0" />
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {teamNameTh(fixture.teams.home.id, fixture.teams.home.name)} vs {teamNameTh(fixture.teams.away.id, fixture.teams.away.name)}
                      </span>
                    </span>
                  ) : (
                    <span className="line-clamp-2 min-w-0 flex-1 text-xs font-medium text-foreground">{highlightLabel(item.video.title)}</span>
                  )}
                </button>
              </li>
            )
          })}
      </ul>
    </section>
  )
}

type NewsArticle = { id: string; title: string; titleEn?: string; url: string; image?: string; source?: string; timeAgo?: string }

function NewsThumb({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className="relative flex h-14 w-[72px] shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-muted">
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
      ) : (
        <Newspaper className="h-5 w-5 text-muted-foreground" />
      )}
    </span>
  )
}

// Small Premier League headlines for the sidebar (Thai, translated by the news API).
export function CommunityNewsPanel({ limit = 5 }: { limit?: number }) {
  const { data, isLoading } = useSWR<{ articles?: NewsArticle[] }>("/api/news?topic=premier-league", fetcher, { revalidateOnFocus: false })
  const articles = (data?.articles || []).filter((article) => article.url && (article.titleEn || article.title)).slice(0, limit)
  if (!isLoading && !articles.length) return null

  return (
    <section className="overflow-hidden rounded-[20px] border border-border bg-card shadow-[var(--shadow-surface)]">
      <header className="flex items-center justify-between gap-2 px-4 pb-1.5 pt-4">
        <h2 className="inline-flex items-center gap-2 text-base font-semibold text-foreground">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Newspaper className="h-3.5 w-3.5" />
          </span>
          ข่าวพรีเมียร์ลีก
        </h2>
        <Link href="/news" className="text-xs font-semibold text-primary hover:underline">
          ดูทั้งหมด
        </Link>
      </header>
      <ul className="divide-y divide-border/60">
        {isLoading
          ? Array.from({ length: 3 }).map((_, index) => (
              <li key={index} className="flex gap-3 px-3 py-2.5">
                <span className="h-14 w-[72px] animate-pulse rounded-[8px] bg-muted" />
                <span className="flex-1 space-y-1.5 pt-1">
                  <span className="block h-3 animate-pulse rounded bg-muted" />
                  <span className="block h-3 w-2/3 animate-pulse rounded bg-muted" />
                </span>
              </li>
            ))
          : articles.map((article) => (
              <li key={article.id}>
                <a href={article.url} target="_blank" rel="noopener noreferrer" className="group flex gap-3 px-3 py-2.5 transition hover:bg-muted/50">
                  <NewsThumb src={article.image} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-[13px] font-medium leading-snug text-foreground group-hover:text-primary">
                      {article.title || article.titleEn}
                    </span>
                    <span className="mt-1 block truncate text-[11px] text-muted-foreground">
                      {[article.source, article.timeAgo].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </a>
              </li>
            ))}
      </ul>
    </section>
  )
}

// ---------- reactions ----------

export const REACTIONS = [
  { id: "like", emoji: "❤️", label: "ถูกใจ" },
  { id: "goal", emoji: "⚽", label: "โกล!" },
  { id: "fire", emoji: "🔥", label: "ไฟลุก" },
  { id: "laugh", emoji: "😂", label: "ขำ" },
  { id: "sad", emoji: "😭", label: "เศร้า" },
] as const
export type ReactionId = (typeof REACTIONS)[number]["id"]

export function topReactions(counts?: Partial<Record<string, number>> | null, limit = 3) {
  return REACTIONS.filter((reaction) => (counts?.[reaction.id] || 0) > 0)
    .sort((left, right) => (counts?.[right.id] || 0) - (counts?.[left.id] || 0))
    .slice(0, limit)
}

// Tap = like / unlike. Hover (desktop) or long-press (mobile) opens the emoji picker.
export function ReactionButton({
  myReaction,
  busy,
  onReact,
  className,
}: {
  myReaction?: string | null
  busy?: boolean
  onReact: (reaction: ReactionId | null) => void
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const pressTimer = useRef<number | null>(null)
  const longPressed = useRef(false)
  const hideTimer = useRef<number | null>(null)
  const current = REACTIONS.find((reaction) => reaction.id === myReaction) || null

  function clearTimers() {
    if (pressTimer.current) window.clearTimeout(pressTimer.current)
    if (hideTimer.current) window.clearTimeout(hideTimer.current)
    pressTimer.current = null
    hideTimer.current = null
  }

  useEffect(() => clearTimers, [])

  return (
    <div
      className="relative"
      onMouseEnter={() => {
        clearTimers()
        pressTimer.current = window.setTimeout(() => setOpen(true), 350)
      }}
      onMouseLeave={() => {
        clearTimers()
        hideTimer.current = window.setTimeout(() => setOpen(false), 250)
      }}
    >
      {open ? (
        <>
          <div className="fixed inset-0 z-30 md:hidden" onClick={() => setOpen(false)} />
          <div className="absolute bottom-full left-0 z-40 mb-2 flex items-center gap-0.5 rounded-full border border-border bg-popover px-2 py-1.5 shadow-2xl">
            {REACTIONS.map((reaction) => (
              <button
                key={reaction.id}
                type="button"
                title={reaction.label}
                onClick={() => {
                  setOpen(false)
                  onReact(reaction.id === myReaction ? null : reaction.id)
                }}
                className={cn(
                  "flex h-10 w-10 items-center justify-center rounded-full text-2xl transition hover:-translate-y-1 hover:scale-125",
                  reaction.id === myReaction && "bg-primary/15",
                )}
              >
                {reaction.emoji}
              </button>
            ))}
          </div>
        </>
      ) : null}
      <button
        type="button"
        disabled={busy}
        onPointerDown={(event) => {
          if (event.pointerType === "mouse") return
          longPressed.current = false
          clearTimers()
          pressTimer.current = window.setTimeout(() => {
            longPressed.current = true
            setOpen(true)
          }, 450)
        }}
        onPointerUp={() => {
          if (pressTimer.current) window.clearTimeout(pressTimer.current)
        }}
        onContextMenu={(event) => event.preventDefault()}
        onClick={() => {
          if (longPressed.current) {
            longPressed.current = false
            return
          }
          setOpen(false)
          onReact(current ? null : "like")
        }}
        className={cn(className, current && "text-primary")}
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : current ? (
          <span className="text-base leading-none">{current.emoji}</span>
        ) : (
          <span className="text-base leading-none grayscale">🤍</span>
        )}
        <span className={cn(current && "font-bold")}>{current ? current.label : "ถูกใจ"}</span>
      </button>
    </div>
  )
}

// ---------- Premier League Shorts (Monomax) as stories ----------

type PremierLeagueShort = { videoId: string; title: string; publishedAt: string; channelName: string }
const WATCHED_SHORTS_KEY = "footballai_watched_shorts"

function readWatchedShorts() {
  try {
    const value = JSON.parse(window.localStorage.getItem(WATCHED_SHORTS_KEY) || "[]")
    return new Set<string>(Array.isArray(value) ? value.map(String) : [])
  } catch {
    return new Set<string>()
  }
}

function shortAge(publishedAt: string) {
  const hours = Math.floor((Date.now() - new Date(publishedAt).getTime()) / 3600000)
  if (!Number.isFinite(hours) || hours < 1) return "เมื่อสักครู่"
  if (hours < 24) return `${hours} ชม.ที่แล้ว`
  return `${Math.floor(hours / 24)} วันที่แล้ว`
}

export function PremierLeagueShortsStories() {
  const { data } = useSWR<{ data: PremierLeagueShort[] }>("/api/football/shorts", fetcher, { revalidateOnFocus: false, refreshInterval: 15 * 60 * 1000 })
  const shorts = Array.isArray(data?.data) ? data.data : []
  const [openIndex, setOpenIndex] = useState<number | null>(null)
  const [watched, setWatched] = useState<Set<string>>(new Set())

  useEffect(() => setWatched(readWatchedShorts()), [])

  useEffect(() => {
    if (openIndex === null || !shorts[openIndex]) return
    const id = shorts[openIndex].videoId
    setWatched((current) => {
      if (current.has(id)) return current
      const next = new Set(current).add(id)
      try {
        window.localStorage.setItem(WATCHED_SHORTS_KEY, JSON.stringify(Array.from(next).slice(-200)))
      } catch {}
      return next
    })
  }, [openIndex, shorts])

  useEffect(() => {
    if (openIndex === null) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setOpenIndex(null)
      if (event.key === "ArrowRight") setOpenIndex((index) => (index === null ? index : Math.min(shorts.length - 1, index + 1)))
      if (event.key === "ArrowLeft") setOpenIndex((index) => (index === null ? index : Math.max(0, index - 1)))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [openIndex, shorts.length])

  if (!shorts.length) return null
  const active = openIndex !== null ? shorts[openIndex] : null

  return (
    <>
      {shorts.map((short, index) => {
        const seen = watched.has(short.videoId)
        return (
          <button key={short.videoId} type="button" onClick={() => setOpenIndex(index)} className="flex min-w-[68px] flex-col items-center gap-2" title={short.title}>
            <span
              className={cn(
                "relative block h-14 w-14 rounded-full p-[2px]",
                seen ? "bg-border" : "bg-gradient-to-tr from-red-600 via-orange-500 to-primary",
              )}
            >
              <span className="block h-full w-full overflow-hidden rounded-full border-2 border-card bg-black">
                <img src={`https://i.ytimg.com/vi/${short.videoId}/hqdefault.jpg`} alt="" className="h-full w-full scale-150 object-cover" loading="lazy" />
              </span>
              <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-card bg-red-600 text-white">
                <Play className="ml-px h-2.5 w-2.5 fill-current" />
              </span>
            </span>
            <span className={cn("max-w-[68px] truncate text-[11px] font-medium", seen ? "text-muted-foreground" : "text-foreground")}>{short.title}</span>
          </button>
        )
      })}

      {active && openIndex !== null ? (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm" onClick={() => setOpenIndex(null)} role="dialog" aria-modal="true" aria-label="Premier League Shorts">
          <div className="relative flex w-full max-w-[420px] flex-col" onClick={(event) => event.stopPropagation()}>
            <div className="mb-2 flex gap-1">
              {shorts.map((short, index) => (
                <span key={short.videoId} className={cn("h-1 flex-1 rounded-full", index <= openIndex ? "bg-white" : "bg-white/25")} />
              ))}
            </div>
            <div className="mb-2 flex items-center gap-2 text-white">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-600 text-xs font-black">MAX</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{active.channelName} · พรีเมียร์ลีก</p>
                <p className="truncate text-[11px] text-white/70">
                  {shortAge(active.publishedAt)} · {openIndex + 1}/{shorts.length}
                </p>
              </div>
              <button type="button" onClick={() => setOpenIndex(null)} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-xl leading-none hover:bg-white/25" aria-label="ปิด">
                ×
              </button>
            </div>
            <div className="relative mx-auto aspect-[9/16] w-full max-h-[78vh] overflow-hidden rounded-2xl bg-black" style={{ maxWidth: "calc(78vh * 9 / 16)" }}>
              <iframe
                key={active.videoId}
                src={`https://www.youtube-nocookie.com/embed/${active.videoId}?autoplay=1&playsinline=1&rel=0&modestbranding=1`}
                title={active.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="absolute inset-0 h-full w-full"
              />
            </div>
            <p className="mt-2 line-clamp-2 text-sm font-semibold text-white">{active.title}</p>
            <div className="mt-1 flex items-center justify-between text-[11px] text-white/70">
              <span>คลิปจากช่องทางการ {active.channelName} (ผู้ถือลิขสิทธิ์ในไทย)</span>
              <a href={`https://www.youtube.com/shorts/${active.videoId}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-white hover:underline">
                ดูบน YouTube ↗
              </a>
            </div>
            <button
              type="button"
              onClick={() => setOpenIndex(Math.max(0, openIndex - 1))}
              disabled={openIndex === 0}
              className="absolute -left-2 top-1/2 flex h-11 w-11 -translate-x-full -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-xl text-white hover:bg-white/25 disabled:opacity-30 max-sm:left-2 max-sm:translate-x-0 max-sm:bg-black/50"
              aria-label="คลิปก่อนหน้า"
            >
              ←
            </button>
            <button
              type="button"
              onClick={() => (openIndex < shorts.length - 1 ? setOpenIndex(openIndex + 1) : setOpenIndex(null))}
              className="absolute -right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 translate-x-full items-center justify-center rounded-full bg-white/15 text-xl text-white hover:bg-white/25 max-sm:right-2 max-sm:translate-x-0 max-sm:bg-black/50"
              aria-label="คลิปถัดไป"
            >
              →
            </button>
          </div>
        </div>
      ) : null}
    </>
  )
}
