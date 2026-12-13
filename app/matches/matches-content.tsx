"use client"

import { useEffect, useMemo, useState, type ReactNode } from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import useSWR from "swr"
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MapPin,
  Play,
  PlayCircle,
  RefreshCw,
  Shield,
  Sparkles,
  Trophy,
} from "lucide-react"

import { AiStoryCard } from "@/components/ai-snapshot-card"
import { Footer } from "@/components/footer"
import { Navigation } from "@/components/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { PREMIER_LEAGUE_DATA_SEASON } from "@/lib/season"
import { cn } from "@/lib/utils"

const fetcher = (url: string) => fetch(url).then((res) => res.json())
const FIXTURES_REFRESH_INTERVAL_MS = 15000
const MATCH_DETAILS_REFRESH_INTERVAL_MS = 30000
const THAI_TIME_ZONE = "Asia/Bangkok"

type MatchStatus = "live" | "finished" | "upcoming"
type MatchFilter = "all" | MatchStatus
type DetailTab = "overview" | "events" | "statistics" | "lineups" | "standings"

type MatchItem = {
  id: string
  round: number
  homeTeam: string
  awayTeam: string
  homeId: string
  awayId: string
  homeLogo: string
  awayLogo: string
  homeScore: number | null
  awayScore: number | null
  dateLabel: string
  timeLabel: string
  isoDate: string
  dateKey: string
  status: MatchStatus
  statusShort: string
  elapsed: number | null
  venue: string
}

type MatchEvent = {
  time?: { elapsed?: number | null }
  team?: { id?: string | number | null; name?: string | null }
  player?: { name?: string | null }
  assist?: { name?: string | null }
  type?: string | null
  detail?: string | null
}

type MatchStatistic = {
  type: string
  home: string | null
  away: string | null
}

type LineupSide = {
  formation?: string
  coach?: { name?: string }
  startXI?: Array<{ player?: { id?: number; name?: string; number?: number; pos?: string } }>
  substitutes?: Array<{ player?: { id?: number; name?: string; number?: number; pos?: string } }>
}

type LiveStreamSnapshot = {
  generatedAt?: string
  fixtures?: {
    live?: any[]
    upcoming?: any[]
    finished?: any[]
  }
  matchId?: string | null
  events?: MatchEvent[]
  lineups?: LineupSide[]
}

const fullDateFormatter = new Intl.DateTimeFormat("th-TH", {
  timeZone: THAI_TIME_ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
})

// Thai short weekday names differ between Node's ICU ("ศุกร์") and browsers ("ศ."), which broke
// hydration of the date strip. Use a fixed list keyed by the weekday in Thai time.
const THAI_WEEKDAYS: Record<string, string> = { Sun: "อาทิตย์", Mon: "จันทร์", Tue: "อังคาร", Wed: "พุธ", Thu: "พฤหัส", Fri: "ศุกร์", Sat: "เสาร์" }
const englishWeekdayFormatter = new Intl.DateTimeFormat("en-US", { timeZone: THAI_TIME_ZONE, weekday: "short" })
const shortWeekdayFormatter = { format: (date: Date) => THAI_WEEKDAYS[englishWeekdayFormatter.format(date)] || "" }

const shortDayMonthFormatter = new Intl.DateTimeFormat("th-TH", {
  timeZone: THAI_TIME_ZONE,
  day: "numeric",
  month: "short",
})

const timeFormatter = new Intl.DateTimeFormat("th-TH", {
  timeZone: THAI_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
})

function getThaiDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: THAI_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date)

  const year = parts.find((part) => part.type === "year")?.value || "1970"
  const month = parts.find((part) => part.type === "month")?.value || "01"
  const day = parts.find((part) => part.type === "day")?.value || "01"

  return { year, month, day }
}

function startOfDay(date: Date) {
  const { year, month, day } = getThaiDateParts(date)
  return new Date(Number(year), Number(month) - 1, Number(day))
}

function addDays(date: Date, amount: number) {
  const next = new Date(date)
  next.setDate(next.getDate() + amount)
  return next
}

function parseDateKey(key: string) {
  const [year, month, day] = key.split("-").map(Number)
  if (!year || !month || !day) return null
  return new Date(year, month - 1, day)
}

function buildDateKey(date: Date) {
  const { year, month, day } = getThaiDateParts(date)
  return `${year}-${month}-${day}`
}

function buildFixtureWindow(centerDate: Date) {
  return {
    from: buildDateKey(addDays(centerDate, -3)),
    to: buildDateKey(addDays(centerDate, 3)),
  }
}

function buildDateLabel(targetDate: Date, now: Date) {
  const currentKey = buildDateKey(now)
  const targetKey = buildDateKey(targetDate)
  const current = parseDateKey(currentKey)
  const target = parseDateKey(targetKey)
  if (!current || !target) return fullDateFormatter.format(targetDate)
  const diffDays = Math.round((target.getTime() - current.getTime()) / 86400000)

  if (diffDays === 0) return "วันนี้"
  if (diffDays === 1) return "พรุ่งนี้"
  if (diffDays === -1) return "เมื่อวาน"
  return fullDateFormatter.format(targetDate)
}

function buildStatusLabel(status: MatchStatus) {
  if (status === "live") return "LIVE"
  if (status === "finished") return "Finished"
  return "ยังไม่แข่ง"
}

function buildStatusTone(status: MatchStatus) {
  if (status === "live") return "bg-red-500 text-white"
  if (status === "finished") return "bg-primary/15 text-primary"
  return "bg-muted text-muted-foreground"
}

function normalizeStatusShort(statusShort?: string) {
  return String(statusShort || "").trim().toLowerCase()
}

function buildMatchStatusLabel(status: MatchStatus, statusShort?: string) {
  const normalized = normalizeStatusShort(statusShort)

  if (status === "finished") return "จบ"
  if (status === "upcoming") return "ยังไม่แข่ง"

  if (normalized === "1" || normalized === "1h") return "ครึ่งแรก"
  if (normalized === "ht" || normalized.includes("half")) return "พักครึ่ง"
  if (normalized === "2" || normalized === "2h") return "ครึ่งหลัง"
  if (normalized === "et" || normalized === "aet") return "ต่อเวลา"
  if (normalized.includes("pen")) return "จุดโทษ"
  if (/^\d+$/.test(normalized) && Number(normalized) > 2) return `${normalized}'`

  return "LIVE"
}

function buildMatchStatusTone(status: MatchStatus, statusShort?: string) {
  const normalized = normalizeStatusShort(statusShort)
  if (status === "live") {
    if (normalized === "ht" || normalized.includes("half")) return "bg-amber-500 text-black"
    return "bg-red-500 text-white"
  }

  if (status === "finished") return "bg-primary/15 text-primary"
  return "bg-muted text-muted-foreground"
}

function formatScore(match: MatchItem) {
  if (match.status === "upcoming") return "vs"
  return `${match.homeScore ?? 0} - ${match.awayScore ?? 0}`
}

function normalizeEventType(type?: string | null) {
  const value = String(type || "").toLowerCase()
  if (value.includes("goal")) return "⚽"
  if (value.includes("card")) return "▰"
  if (value.includes("subst")) return "↔"
  return "•"
}

function getEventTeamSide(event: MatchEvent, match: MatchItem) {
  const eventTeamId = String(event.team?.id || "")
  const eventTeamName = String(event.team?.name || "")
  if (eventTeamId && eventTeamId === match.homeId) return "home"
  if (eventTeamId && eventTeamId === match.awayId) return "away"
  if (eventTeamName && eventTeamName === match.homeTeam) return "home"
  if (eventTeamName && eventTeamName === match.awayTeam) return "away"
  return "neutral"
}

// Maps a provider fixture to the shape this page renders; null when the date is unusable.
function toMatchItem(fixture: any, now: Date): MatchItem | null {
  const fixtureDate = new Date(fixture.date)
  if (Number.isNaN(fixtureDate.getTime())) return null
  return {
    id: String(fixture.id ?? ""),
    round: fixture.roundNumber || 1,
    homeTeam: fixture.teams?.home?.name || "Home",
    awayTeam: fixture.teams?.away?.name || "Away",
    homeId: String(fixture.teams?.home?.id || ""),
    awayId: String(fixture.teams?.away?.id || ""),
    homeLogo: fixture.teams?.home?.logo || "",
    awayLogo: fixture.teams?.away?.logo || "",
    homeScore: fixture.goals?.home ?? null,
    awayScore: fixture.goals?.away ?? null,
    dateLabel: buildDateLabel(fixtureDate, now),
    timeLabel: timeFormatter.format(fixtureDate),
    isoDate: fixture.date,
    dateKey: buildDateKey(fixtureDate),
    status: fixture.status?.isLive ? "live" : fixture.status?.isFinished ? "finished" : "upcoming",
    statusShort: String(fixture.status?.short || ""),
    elapsed: Number.isFinite(Number(fixture.status?.elapsed)) ? Number(fixture.status.elapsed) : null,
    venue: fixture.venue?.name || "สนามแข่งขัน",
  } satisfies MatchItem
}

export default function MatchesContent() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [selectedDateKey, setSelectedDateKey] = useState("")
  const [selectedMatchId, setSelectedMatchId] = useState("")
  const [matchFilter, setMatchFilter] = useState<MatchFilter>("all")
  const [activeTab, setActiveTab] = useState<DetailTab>("overview")
  const [streamSnapshot, setStreamSnapshot] = useState<LiveStreamSnapshot | null>(null)
  const [streamConnected, setStreamConnected] = useState(false)
  const requestedDateKey = searchParams.get("date")
  const initialWindowDate = parseDateKey(requestedDateKey || "") || new Date()
  const windowCenterDate = parseDateKey(selectedDateKey) || initialWindowDate
  const fixtureWindow = buildFixtureWindow(windowCenterDate)
  const upcomingFixturesUrl = `/api/football/fixtures?type=upcoming&from=${fixtureWindow.from}&to=${fixtureWindow.to}`
  const finishedFixturesUrl = `/api/football/fixtures?type=finished&from=${fixtureWindow.from}&to=${fixtureWindow.to}`
  const liveStreamUrl = `/api/football/live/stream?from=${fixtureWindow.from}&to=${fixtureWindow.to}`

  const { data: liveData, isLoading: liveLoading, mutate: mutateLive, error: liveError } = useSWR("/api/football/fixtures?type=live", fetcher, {
    revalidateOnFocus: false,
    refreshInterval: streamConnected ? 0 : FIXTURES_REFRESH_INTERVAL_MS,
    dedupingInterval: FIXTURES_REFRESH_INTERVAL_MS,
  })
  const { data: upcomingData, isLoading: upcomingLoading, mutate: mutateUpcoming, error: upcomingError } = useSWR(upcomingFixturesUrl, fetcher, {
    revalidateOnFocus: false,
    refreshInterval: streamConnected ? 0 : FIXTURES_REFRESH_INTERVAL_MS,
    dedupingInterval: FIXTURES_REFRESH_INTERVAL_MS,
  })
  const { data: finishedData, isLoading: finishedLoading, mutate: mutateFinished, error: finishedError } = useSWR(finishedFixturesUrl, fetcher, {
    revalidateOnFocus: false,
    refreshInterval: streamConnected ? 0 : FIXTURES_REFRESH_INTERVAL_MS * 2,
    dedupingInterval: FIXTURES_REFRESH_INTERVAL_MS,
  })
  const isLoading = liveLoading || upcomingLoading || finishedLoading
  const error = liveError || upcomingError || finishedError
  const mutateFixtures = () => Promise.all([mutateLive(), mutateUpcoming(), mutateFinished()])
  // Whole season, so recent form and next match are not limited to the dates loaded above.
  const { data: seasonData } = useSWR("/api/football/fixtures?type=all&limit=380", fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 300000,
  })
  const { data: standingsData } = useSWR("/api/football/standings", fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 300000,
  })

  // Fixture lists only: match details come from their own SWR calls below, so picking a match
  // does not tear the stream down and open a new one.
  useEffect(() => {
    const eventSource = new EventSource(liveStreamUrl)

    eventSource.addEventListener("snapshot", (event) => {
      try {
        setStreamSnapshot(JSON.parse((event as MessageEvent).data))
        setStreamConnected(true)
      } catch {}
    })
    // While the stream is down, SWR polling takes over again.
    eventSource.onerror = () => setStreamConnected(false)

    return () => {
      eventSource.close()
    }
  }, [liveStreamUrl])

  const allFixtures: MatchItem[] = useMemo(() => {
    const now = new Date()
    const fixtureSources = [
      ...(Array.isArray(streamSnapshot?.fixtures?.live) ? streamSnapshot.fixtures.live : []),
      ...(Array.isArray(streamSnapshot?.fixtures?.upcoming) ? streamSnapshot.fixtures.upcoming : []),
      ...(Array.isArray(streamSnapshot?.fixtures?.finished) ? streamSnapshot.fixtures.finished : []),
      ...(Array.isArray(liveData?.data) ? liveData.data : []),
      ...(Array.isArray(upcomingData?.data) ? upcomingData.data : []),
      ...(Array.isArray(finishedData?.data) ? finishedData.data : []),
    ]
    const dedupedFixtures = Array.from(new Map(fixtureSources.map((fixture: any) => [String(fixture?.id ?? ""), fixture])).values())

    return dedupedFixtures.map((fixture: any) => toMatchItem(fixture, now))
      .filter(Boolean) as MatchItem[]
  }, [finishedData, liveData, streamSnapshot, upcomingData])

  const seasonFixtures: MatchItem[] = useMemo(() => {
    const now = new Date()
    const byId = new Map<string, MatchItem>()
    for (const fixture of Array.isArray(seasonData?.data) ? seasonData.data : []) {
      const item = toMatchItem(fixture, now)
      if (item) byId.set(item.id, item)
    }
    // The windowed/live data is fresher, so it overrides the season list.
    for (const item of allFixtures) byId.set(item.id, item)
    return Array.from(byId.values())
  }, [allFixtures, seasonData])

  const liveMatches = useMemo(() => allFixtures.filter((match) => match.status === "live"), [allFixtures])
  const hasLiveMatches = liveMatches.length > 0
  const fallbackDateKey = useMemo(() => {
    if (hasLiveMatches) return ""

    const upcomingMatch = allFixtures
      .filter((match) => match.status === "upcoming")
      .sort((left, right) => new Date(left.isoDate).getTime() - new Date(right.isoDate).getTime())[0]
    if (upcomingMatch) return upcomingMatch.dateKey

    const latestFinishedMatch = allFixtures
      .filter((match) => match.status === "finished")
      .sort((left, right) => new Date(right.isoDate).getTime() - new Date(left.isoDate).getTime())[0]
    return latestFinishedMatch?.dateKey || ""
  }, [allFixtures, hasLiveMatches])

  // Built from the whole season (fresher windowed data already overrides it), so a newly picked
  // day shows its matches at once instead of an empty list while its window loads.
  const matchesByDate = useMemo(() => {
    const grouped = new Map<string, MatchItem[]>()
    for (const match of seasonFixtures) {
      const list = grouped.get(match.dateKey) || []
      list.push(match)
      grouped.set(match.dateKey, list)
    }
    for (const [key, value] of grouped) {
      grouped.set(
        key,
        value.sort((a, b) => new Date(a.isoDate).getTime() - new Date(b.isoDate).getTime()),
      )
    }
    return grouped
  }, [seasonFixtures])

  useEffect(() => {
    const dateFromUrl = searchParams.get("date")
    const matchFromUrl = searchParams.get("match")
    if (dateFromUrl && parseDateKey(dateFromUrl)) setSelectedDateKey(dateFromUrl)
    if (matchFromUrl) setSelectedMatchId(matchFromUrl)
  }, [searchParams])

  useEffect(() => {
    if (!allFixtures.length) return

    if (hasLiveMatches) {
      const firstLiveDateKey = liveMatches[0]?.dateKey || buildDateKey(new Date())
      if (selectedDateKey !== firstLiveDateKey) {
        setSelectedDateKey(firstLiveDateKey)
      }
      return
    }

    if (selectedDateKey) return
    const todayKey = buildDateKey(new Date())
    const today = matchesByDate.has(todayKey) ? todayKey : ""
    const nextFixture = allFixtures.find((match) => new Date(match.isoDate) >= startOfDay(new Date()))
    setSelectedDateKey(today || nextFixture?.dateKey || fallbackDateKey || allFixtures[0]?.dateKey || todayKey)
  }, [allFixtures, fallbackDateKey, hasLiveMatches, liveMatches, matchesByDate, selectedDateKey])

  const effectiveDateKey = hasLiveMatches ? selectedDateKey || liveMatches[0]?.dateKey || fallbackDateKey : selectedDateKey || fallbackDateKey
  const selectedDate = parseDateKey(effectiveDateKey) || new Date()
  const selectedDateMatches = matchesByDate.get(effectiveDateKey) || []
  const filteredMatches = selectedDateMatches.filter((match) => matchFilter === "all" || match.status === matchFilter)

  useEffect(() => {
    if (!effectiveDateKey) return
    const params = new URLSearchParams(searchParams.toString())
    params.set("date", effectiveDateKey)
    if (selectedMatchId) params.set("match", selectedMatchId)
    else params.delete("match")
    const next = `${pathname}?${params.toString()}`
    const current = `${pathname}${searchParams.toString() ? `?${searchParams.toString()}` : ""}`
    if (next !== current) window.history.replaceState(window.history.state, "", next)
  }, [effectiveDateKey, pathname, searchParams, selectedMatchId])

  useEffect(() => {
    if (!selectedDateMatches.length) {
      setSelectedMatchId("")
      return
    }
    if (selectedMatchId && selectedDateMatches.some((match) => match.id === selectedMatchId)) return
    const preferred =
      selectedDateMatches.find((match) => match.status === "live") ||
      selectedDateMatches.find((match) => match.status === "upcoming") ||
      selectedDateMatches[0]
    setSelectedMatchId(preferred.id)
  }, [selectedDateMatches, selectedMatchId])

  const selectedMatch = selectedDateMatches.find((match) => match.id === selectedMatchId) || selectedDateMatches[0] || null
  const standings = standingsData?.data || []

  const { data: eventsData, isLoading: eventsLoading } = useSWR(
    selectedMatch ? `/api/football/events/${selectedMatch.id}` : null,
    fetcher,
    {
      revalidateOnFocus: false,
      refreshInterval: selectedMatch?.status === "live" ? MATCH_DETAILS_REFRESH_INTERVAL_MS : 0,
      dedupingInterval: selectedMatch?.status === "live" ? MATCH_DETAILS_REFRESH_INTERVAL_MS : 300000,
    },
  )
  const { data: lineupsData, isLoading: lineupsLoading } = useSWR(
    selectedMatch ? `/api/football/lineups/${selectedMatch.id}` : null,
    fetcher,
    {
      revalidateOnFocus: false,
      refreshInterval: selectedMatch?.status === "live" ? MATCH_DETAILS_REFRESH_INTERVAL_MS : 0,
      dedupingInterval: selectedMatch?.status === "live" ? MATCH_DETAILS_REFRESH_INTERVAL_MS : 300000,
    },
  )
  const { data: statisticsData, isLoading: statisticsLoading } = useSWR(
    selectedMatch ? `/api/football/statistics/${selectedMatch.id}` : null,
    fetcher,
    {
      revalidateOnFocus: false,
      refreshInterval: selectedMatch?.status === "live" ? MATCH_DETAILS_REFRESH_INTERVAL_MS : 0,
      dedupingInterval: selectedMatch?.status === "live" ? MATCH_DETAILS_REFRESH_INTERVAL_MS : 300000,
    },
  )

  const events: MatchEvent[] = Array.isArray(eventsData?.data) ? eventsData.data : []
  const statistics: MatchStatistic[] = Array.isArray(statisticsData?.data) ? statisticsData.data : []
  const lineups: LineupSide[] = Array.isArray(lineupsData?.data) ? lineupsData.data : []
  const detailTabs: Array<{ key: DetailTab; label: string }> = [
    { key: "overview", label: "ภาพรวม" },
    { key: "events", label: "ไทม์ไลน์" },
    { key: "statistics", label: "สถิติ" },
    { key: "lineups", label: "ไลน์อัพ" },
    { key: "standings", label: "ตารางคะแนน" },
  ]

  useEffect(() => {
    if (detailTabs.some((item) => item.key === activeTab)) return
    setActiveTab("overview")
  }, [activeTab, detailTabs])

  // Match days of the whole season (sorted), so the strip and arrows skip days without games.
  const matchDayCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const match of seasonFixtures) counts.set(match.dateKey, (counts.get(match.dateKey) || 0) + 1)
    for (const [key, list] of matchesByDate) counts.set(key, Math.max(counts.get(key) || 0, list.length))
    return counts
  }, [matchesByDate, seasonFixtures])
  const matchDays = useMemo(() => Array.from(matchDayCounts.keys()).sort(), [matchDayCounts])

  const dateTabs = useMemo(() => {
    if (!matchDays.length) return []
    // Seven match days around the selected one (or around where it would sit if it has no games).
    let center = matchDays.findIndex((key) => key >= effectiveDateKey)
    if (center < 0) center = matchDays.length - 1
    const start = Math.max(0, Math.min(center - 3, matchDays.length - 7))
    return matchDays.slice(start, start + 7).map((key) => {
      const date = parseDateKey(key) || new Date()
      return {
        key,
        date,
        day: shortWeekdayFormatter.format(date),
        label: shortDayMonthFormatter.format(date),
        matches: matchDayCounts.get(key) || 0,
      }
    })
  }, [effectiveDateKey, matchDayCounts, matchDays])

  const previousMatchDay = [...matchDays].reverse().find((key) => key < effectiveDateKey)
  const nextMatchDay = matchDays.find((key) => key > effectiveDateKey)

  const selectedDateTitle = fullDateFormatter.format(selectedDate)
  const liveCount = selectedDateMatches.filter((match) => match.status === "live").length
  const upcomingCount = selectedDateMatches.filter((match) => match.status === "upcoming").length
  const finishedCount = selectedDateMatches.filter((match) => match.status === "finished").length

  const changeDate = (date: Date) => {
    setSelectedDateKey(buildDateKey(date))
    setSelectedMatchId("")
    setActiveTab("overview")
  }

  const selectMatch = (match: MatchItem) => {
    setSelectedDateKey(match.dateKey)
    setSelectedMatchId(match.id)
    setActiveTab("overview")
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navigation />

      <main className="mx-auto max-w-[1540px] px-3 pb-10 pt-24 sm:px-4 md:px-6 lg:px-8 xl:pt-20">
        <header className="mb-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-start">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[20px] border border-border bg-card text-primary shadow-[0_0_28px_rgba(184,255,0,0.08)] md:h-20 md:w-20 md:rounded-[24px]">
              <Trophy className="h-8 w-8 md:h-10 md:w-10" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">Premier League</p>
              <h1 className="text-2xl font-black leading-tight tracking-normal text-foreground sm:text-3xl md:text-5xl">โปรแกรมพรีเมียร์ลีก</h1>
              <p className="mt-1 text-sm leading-6 text-muted-foreground md:mt-2 md:text-base">โปรแกรมและผลการแข่งขัน ฤดูกาล {PREMIER_LEAGUE_DATA_SEASON.labelLong}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-center xl:justify-end">
            <Button variant="outline" className="h-11 rounded-[14px] border-border bg-card px-3 text-foreground hover:bg-accent-soft sm:h-12 sm:px-4">
              <CalendarDays className="mr-2 h-4 w-4" />
              {PREMIER_LEAGUE_DATA_SEASON.labelShort}
              <ChevronDown className="ml-2 h-4 w-4 text-muted-foreground" />
            </Button>
            <Button onClick={() => void mutateFixtures()} disabled={isLoading} className="h-11 rounded-[14px] bg-primary px-3 font-bold text-primary-foreground hover:bg-primary/90 sm:h-12 sm:px-5">
              <RefreshCw className={cn("mr-2 h-4 w-4", isLoading && "animate-spin")} />
              รีเฟรชข้อมูล
            </Button>
          </div>
        </header>

        <section className="mb-5 flex flex-col gap-3 xl:flex-row xl:items-center">
          <div className="flex min-w-0 flex-1 items-center rounded-[14px] border border-border bg-card p-1 sm:p-2 lg:p-1">
            <button
              type="button"
              onClick={() => previousMatchDay && changeDate(parseDateKey(previousMatchDay) || selectedDate)}
              disabled={!previousMatchDay}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] bg-muted text-foreground transition-colors hover:bg-accent-soft disabled:opacity-40"
              aria-label="วันที่มีแข่งก่อนหน้า"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto px-1 [scrollbar-width:none] lg:grid lg:grid-cols-7 lg:overflow-hidden [&::-webkit-scrollbar]:hidden">
              {dateTabs.map((item) => {
                const active = item.key === effectiveDateKey
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => changeDate(item.date)}
                    className={cn(
                      "min-h-[58px] min-w-[86px] rounded-[10px] px-2 text-center transition-all sm:min-w-[104px] lg:min-w-0",
                      active
                        ? "bg-primary text-primary-foreground shadow-[0_12px_28px_rgba(184,255,0,0.18)]"
                        : "text-muted-foreground hover:bg-accent-soft hover:text-foreground",
                    )}
                    aria-pressed={active}
                  >
                    <span className="block text-xs font-semibold">{item.day}</span>
                    <span className="mt-1 block text-sm font-bold leading-tight">{item.label}</span>
                    <span className="mt-1 block text-[10px] leading-tight opacity-70">{item.matches} แมตช์</span>
                  </button>
                )
              })}
            </div>
            <button
              type="button"
              onClick={() => nextMatchDay && changeDate(parseDateKey(nextMatchDay) || selectedDate)}
              disabled={!nextMatchDay}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] bg-muted text-foreground transition-colors hover:bg-accent-soft disabled:opacity-40"
              aria-label="วันที่มีแข่งถัดไป"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="h-12 w-full rounded-[14px] border-border bg-card px-5 text-foreground hover:bg-accent-soft xl:h-14 xl:w-auto">
                <CalendarDays className="mr-2 h-4 w-4" />
                ปฏิทิน
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-auto rounded-[18px] border-border bg-popover p-2 text-popover-foreground">
              <Calendar
                mode="single"
                selected={selectedDate}
                onSelect={(date) => date && changeDate(date)}
                disabled={(date) => matchDays.length > 0 && !matchDayCounts.has(buildDateKey(date))}
                className="rounded-[14px]"
              />
            </PopoverContent>
          </Popover>
        </section>

        {error || liveData?.source === "error" || upcomingData?.source === "error" || finishedData?.source === "error" ? (
          <section className="mb-5 rounded-[18px] border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            โหลดโปรแกรมไม่สำเร็จจากผู้ให้บริการ กรุณาลองรีเฟรชอีกครั้ง
          </section>
        ) : null}

        {isLoading && selectedDateMatches.length === 0 ? (
          <section className="flex min-h-[560px] items-center justify-center rounded-[18px] border border-border bg-card">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <span className="ml-3 text-muted-foreground">กำลังโหลดโปรแกรมการแข่งขัน...</span>
          </section>
        ) : (
          <section className="grid gap-4 xl:grid-cols-[380px_minmax(0,1fr)]">
            <aside className="rounded-[16px] border border-border bg-card p-3">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold">การแข่งขันวัน{selectedDateTitle}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">{selectedDateMatches.length} แมตช์จากข้อมูล provider</p>
                </div>
                <Badge className="border-0 bg-primary/15 text-primary">{selectedDateMatches.length} แมตช์</Badge>
              </div>

              <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
                {[
                  ["all", "ทั้งหมด", selectedDateMatches.length],
                  ["live", "สด", liveCount],
                  ["upcoming", "ยังไม่แข่ง", upcomingCount],
                  ["finished", "จบแล้ว", finishedCount],
                ].map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMatchFilter(key as MatchFilter)}
                    className={cn(
                      "h-9 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors",
                      matchFilter === key ? "border-primary bg-primary text-primary-foreground" : "border-border bg-muted text-muted-foreground hover:bg-accent-soft hover:text-foreground",
                    )}
                  >
                    {label}
                    <span className="ml-1.5 tabular-nums opacity-70">{count}</span>
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                {filteredMatches.length > 0 ? (
                  filteredMatches.map((match) => <MatchRow key={match.id} match={match} active={selectedMatch?.id === match.id} onSelect={() => selectMatch(match)} />)
                ) : (
                  <div className="flex min-h-[240px] flex-col items-center justify-center rounded-[14px] border border-dashed border-border bg-muted/45 p-6 text-center">
                    <CalendarDays className="mb-3 h-10 w-10 text-muted-foreground/50" />
                    <p className="font-semibold">ไม่มีแมตช์ในช่วงที่เลือก</p>
                    <p className="mt-1 text-sm text-muted-foreground">ลองเปลี่ยนวันหรือเลือกตัวกรองอื่น</p>
                  </div>
                )}
              </div>
            </aside>

            <section className="min-w-0 rounded-[16px] border border-border bg-card">
              {selectedMatch ? (
                <>
                  <SelectedMatchHeader match={selectedMatch} events={events} />

                  <div className="border-b border-border px-3 md:px-6">
                    <div className="flex gap-7 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      {detailTabs.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => setActiveTab(item.key)}
                          className={cn(
                            "relative h-11 shrink-0 text-sm font-bold transition-colors",
                            activeTab === item.key ? "text-primary" : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {item.label}
                          {activeTab === item.key ? <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-primary" /> : null}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-3 md:p-4">
                    {activeTab === "overview" ? (
                      <OverviewPanel
                        match={selectedMatch}
                        allFixtures={seasonFixtures}
                        events={events}
                        eventsLoading={eventsLoading}
                      />
                    ) : null}
                    {activeTab === "events" ? <EventsPanel match={selectedMatch} events={events} /> : null}
                    {activeTab === "statistics" ? <StatisticsPanel match={selectedMatch} events={events} eventsLoading={eventsLoading} statistics={statistics} statisticsLoading={statisticsLoading} /> : null}
                    {activeTab === "lineups" ? <LineupsPanel match={selectedMatch} lineups={lineups} events={events} loading={lineupsLoading} /> : null}
                    {activeTab === "standings" ? <StandingsPanel standings={standings} selectedMatch={selectedMatch} /> : null}
                  </div>
                </>
              ) : (
                <div className="flex min-h-[560px] flex-col items-center justify-center p-8 text-center">
                  <Trophy className="mb-4 h-12 w-12 text-muted-foreground/40" />
                  <p className="text-lg font-bold">เลือกวันที่มีการแข่งขันเพื่อดูรายละเอียด</p>
                  <p className="mt-2 max-w-md text-sm text-muted-foreground">วันนี้ยังไม่มีข้อมูลแมตช์จาก provider หน้า detail จึงยังไม่แสดงคู่แข่งขัน</p>
                </div>
              )}
            </section>
          </section>
        )}
      </main>

      <Footer />
    </div>
  )
}

function TeamLogo({ src, name, size = "md", className }: { src?: string; name: string; size?: "sm" | "md" | "lg"; className?: string }) {
  const dimensions = size === "lg" ? "h-20 w-20" : size === "sm" ? "h-9 w-9" : "h-12 w-12"
  const imageSize = size === "lg" ? 64 : size === "sm" ? 30 : 42

  return (
    <div className={cn("flex shrink-0 items-center justify-center rounded-full border border-border bg-muted p-2", dimensions, className)}>
      {src ? <Image src={src} alt={name} width={imageSize} height={imageSize} className="h-full w-full object-contain" /> : <Shield className="h-1/2 w-1/2 text-muted-foreground" />}
    </div>
  )
}

function MatchRow({ match, active, onSelect }: { match: MatchItem; active: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "w-full rounded-[13px] border p-3 text-left transition-all",
        active ? "border-primary bg-primary/10 shadow-[0_0_0_1px_rgba(184,255,0,0.15)]" : "border-border bg-muted/35 hover:border-border-strong hover:bg-accent-soft",
      )}
    >
      <div className="grid grid-cols-[54px_1fr_auto] items-center gap-3">
        <div className="text-[13px]">
          <p className="font-semibold text-foreground">{match.timeLabel}</p>
          <Badge className={cn("mt-2 border-0 text-[10px]", buildMatchStatusTone(match.status, match.statusShort))}>{buildMatchStatusLabel(match.status, match.statusShort)}</Badge>
          {match.status === "live" && match.elapsed ? <p className="mt-1 text-xs text-primary">{match.elapsed}'</p> : null}
        </div>

        <div className="min-w-0 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <TeamLogo src={match.homeLogo} name={match.homeTeam} size="sm" />
              <span className="truncate font-semibold">{match.homeTeam}</span>
            </div>
            <span className="text-base font-black">{match.status === "upcoming" ? "vs" : match.homeScore ?? 0}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <TeamLogo src={match.awayLogo} name={match.awayTeam} size="sm" />
              <span className="truncate font-semibold">{match.awayTeam}</span>
            </div>
            <span className="text-base font-black">{match.status === "upcoming" ? "" : match.awayScore ?? 0}</span>
          </div>
        </div>

        <ChevronRight className={cn("h-5 w-5", active ? "text-primary" : "text-muted-foreground")} />
      </div>
      <div className="mt-2.5 flex items-center gap-2 text-xs text-muted-foreground">
        <MapPin className="h-3.5 w-3.5" />
        <span className="truncate">{match.venue}</span>
      </div>
    </button>
  )
}

function SelectedMatchHeader({ match, events }: { match: MatchItem; events: MatchEvent[] }) {
  const goals = events
    .filter((event) => String(event.type || "").toLowerCase().includes("goal"))
    .map((event) => ({ event, side: getEventTeamSide(event, match) }))
  const homeGoals = goals.filter((item) => item.side === "home").map((item) => item.event)
  const awayGoals = goals.filter((item) => item.side === "away").map((item) => item.event)
  const upcoming = match.status === "upcoming"
  const kickoff = new Date(match.isoDate)
  const fullDate = Number.isNaN(kickoff.getTime())
    ? match.dateLabel
    : new Intl.DateTimeFormat("th-TH", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(kickoff)

  return (
    <div className="relative overflow-hidden border-b border-border">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_-20%,hsl(var(--primary)/0.22),transparent_60%)]" />
      <div className="relative z-10 px-4 pb-4 pt-4 md:px-8 md:pb-6 md:pt-5">
        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5 font-semibold">
            <Trophy className="h-3.5 w-3.5 text-primary" />
            Premier League · นัดที่ {match.round}
          </span>
          <Badge className={cn("border-0 px-2.5 text-[11px]", buildMatchStatusTone(match.status, match.statusShort))}>
            {match.status === "finished" ? "จบการแข่งขัน" : buildMatchStatusLabel(match.status, match.statusShort)}
            {match.status === "live" && match.elapsed ? ` · ${match.elapsed}'` : ""}
          </Badge>
        </div>

        <div className="mt-5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2 sm:gap-6">
          <HeaderTeam name={match.homeTeam} logo={match.homeLogo} role="เหย้า" goals={homeGoals} align="end" />

          <div className="flex min-w-[96px] flex-col items-center pt-2 text-center sm:min-w-[150px] sm:pt-4">
            {upcoming ? (
              <>
                <div className="text-3xl font-black tabular-nums sm:text-5xl">{match.timeLabel}</div>
                <p className="mt-1 text-xs text-muted-foreground sm:text-sm">{match.dateLabel}</p>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 text-4xl font-black tabular-nums sm:gap-3 sm:text-6xl">
                  <span>{match.homeScore ?? 0}</span>
                  <span className="text-2xl text-muted-foreground/60 sm:text-4xl">-</span>
                  <span>{match.awayScore ?? 0}</span>
                </div>
                {match.status === "live" ? (
                  <p className="mt-1 flex items-center gap-1.5 text-xs font-bold text-red-500 sm:text-sm">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                    กำลังแข่ง
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground sm:text-sm">{match.dateLabel}</p>
                )}
              </>
            )}
          </div>

          <HeaderTeam name={match.awayTeam} logo={match.awayLogo} role="เยือน" goals={awayGoals} align="start" />
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5 rounded-full border border-border bg-card/80 px-3 py-1.5">
            <CalendarDays className="h-3.5 w-3.5" />
            {fullDate} · {match.timeLabel} น.
          </span>
          <span className="flex min-w-0 items-center gap-1.5 rounded-full border border-border bg-card/80 px-3 py-1.5">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{match.venue}</span>
          </span>
        </div>
      </div>
    </div>
  )
}

function formatGoalNote(event: MatchEvent) {
  const detail = String(event.detail || "").toLowerCase()
  if (detail.includes("own")) return " (ทำเข้าประตูตัวเอง)"
  if (detail.includes("pen")) return " (จุดโทษ)"
  return ""
}

function HeaderTeam({ name, logo, role, goals, align }: { name: string; logo: string; role: string; goals: MatchEvent[]; align: "start" | "end" }) {
  return (
    <div className="flex min-w-0 flex-col items-center text-center">
      <TeamLogo src={logo} name={name} size="lg" className="h-16 w-16 bg-card p-2.5 shadow-sm sm:h-20 sm:w-20" />
      <h2 className="mt-2 line-clamp-2 text-sm font-black leading-tight sm:text-lg">{name}</h2>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{role}</p>
      {goals.length > 0 ? (
        <ul className={cn("mt-2 w-full space-y-0.5 text-[11px] leading-5 text-muted-foreground sm:text-xs", align === "end" ? "sm:text-right" : "sm:text-left")}>
          {goals.map((event, index) => (
            <li key={`${event.player?.name}-${index}`} className="truncate">
              <span className="text-foreground">{event.player?.name || "ประตู"}</span>
              {formatGoalNote(event)} {event.time?.elapsed ? `${event.time.elapsed}'` : ""}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function OverviewPanel({
  match,
  allFixtures,
  events,
  eventsLoading,
}: {
  match: MatchItem
  allFixtures: MatchItem[]
  events: MatchEvent[]
  eventsLoading: boolean
}) {
  const eventStats = buildEventStatRows(match, events)
  const recentForms = buildRecentForms(match, allFixtures)
  const nextMatches = [
    { teamId: match.homeId, team: match.homeTeam, logo: match.homeLogo, match: findNextMatchForTeam(match, allFixtures, match.homeId) },
    { teamId: match.awayId, team: match.awayTeam, logo: match.awayLogo, match: findNextMatchForTeam(match, allFixtures, match.awayId) },
  ]

  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-3">
        <AiStoryCard
          url={`/api/football/ai-snapshot/match/${match.id}`}
          title={match.status === "finished" ? "AI สรุปหลังเกม" : match.status === "live" ? "AI เล่าเกม" : "AI พรีวิวก่อนเกม"}
        />
        {match.status === "finished" ? <HighlightCard match={match} /> : null}

        <section className="rounded-[14px] border border-border bg-muted/35 p-4">
          <h3 className="text-base font-black">เหตุการณ์สำคัญ</h3>
          <div className="mt-4">
            {eventsLoading ? (
              <div className="flex min-h-[120px] items-center justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
              </div>
            ) : events.length > 0 ? (
              <KeyEventsTimeline match={match} events={events} />
            ) : (
              <p className="rounded-[12px] border border-dashed border-border bg-card/70 px-4 py-6 text-center text-sm text-muted-foreground">
                {match.status === "upcoming" ? "ประตู ใบเหลือง-แดง และการเปลี่ยนตัวจะขึ้นที่นี่เมื่อเริ่มแข่ง" : "ยังไม่มีข้อมูลเหตุการณ์ของแมตช์นี้"}
              </p>
            )}
          </div>
          {eventStats.length > 0 ? (
            <div className="mt-5 space-y-4 border-t border-border pt-4">
              {eventStats.map((row) => (
                <EventStatBar key={row.label} row={row} />
              ))}
            </div>
          ) : null}
        </section>

        <section className="rounded-[14px] border border-border bg-muted/35 p-4">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-base font-black">ฟอร์ม 5 นัดล่าสุด</h3>
            <span className="text-xs text-muted-foreground">เก่า → ล่าสุด</span>
          </div>
          <div className="mt-4 space-y-4">
            <FormRow team={match.homeTeam} logo={match.homeLogo} form={recentForms.home} />
            <div className="border-t border-border" />
            <FormRow team={match.awayTeam} logo={match.awayLogo} form={recentForms.away} />
          </div>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-green-600" />ชนะ</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-yellow-500" />เสมอ</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-red-600" />แพ้</span>
          </div>
        </section>
      </div>

      <aside className="space-y-3">
        <AiPredictionPendingCard match={match} />

        <section className="rounded-[14px] border border-border bg-muted/35 p-4">
          <h3 className="text-base font-black">แมตช์ถัดไป</h3>
          <div className="mt-3 divide-y divide-border">
            {nextMatches.map((item) => (
              <NextMatchCard key={item.team} teamId={item.teamId} team={item.team} logo={item.logo} match={item.match} />
            ))}
          </div>
        </section>
      </aside>
    </div>
  )
}

type HighlightVideo = { videoId: string; title: string; channelName: string; publishedAt: string }

// Official highlight clip, embedded from the rights holder's YouTube channel (never re-hosted).
// The player only loads after a tap, so the page stays light and YouTube sets no cookies before then.
function HighlightCard({ match }: { match: MatchItem }) {
  const [playing, setPlaying] = useState(false)
  const { data, isLoading } = useSWR<{ data: HighlightVideo | null }>(`/api/football/highlights/${match.id}`, fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 600000,
  })
  useEffect(() => setPlaying(false), [match.id])
  const video = data?.data
  const hoursSinceKickoff = (Date.now() - new Date(match.isoDate).getTime()) / 3600000

  if (isLoading) {
    return <div className="aspect-video w-full animate-pulse rounded-[14px] border border-border bg-muted/50" />
  }

  if (!video) {
    // Clips appear a few hours after full time; older matches without one simply show nothing.
    if (hoursSinceKickoff > 72) return null
    return (
      <div className="flex items-center gap-3 rounded-[14px] border border-dashed border-border bg-muted/35 px-4 py-3 text-sm text-muted-foreground">
        <PlayCircle className="h-5 w-5 shrink-0 text-primary" />
        ไฮไลต์จากช่องทางการจะขึ้นที่นี่หลังจบเกมไม่นาน
      </div>
    )
  }

  return (
    <section className="overflow-hidden rounded-[14px] border border-border bg-card">
      <div className="relative aspect-video w-full bg-black">
        {playing ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${video.videoId}?autoplay=1&rel=0&modestbranding=1`}
            title={video.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            className="absolute inset-0 h-full w-full"
          />
        ) : (
          <button type="button" onClick={() => setPlaying(true)} className="group absolute inset-0 h-full w-full" aria-label={`เล่นไฮไลต์ ${match.homeTeam} vs ${match.awayTeam}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`} alt="" className="h-full w-full object-cover opacity-90 transition group-hover:opacity-100" />
            <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
            <span className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-red-600 text-white shadow-lg transition group-hover:scale-110 sm:h-16 sm:w-16">
              <Play className="ml-1 h-6 w-6 fill-current sm:h-7 sm:w-7" />
            </span>
            <span className="absolute bottom-3 left-4 right-4 text-left">
              <span className="mb-1 inline-block rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-white">ไฮไลต์</span>
              <span className="block truncate text-sm font-bold text-white sm:text-base">
                {match.homeTeam} {match.homeScore ?? 0}-{match.awayScore ?? 0} {match.awayTeam}
              </span>
            </span>
          </button>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs text-muted-foreground">
        <span className="min-w-0 truncate">คลิปจากช่อง {video.channelName} (ผู้ถือลิขสิทธิ์)</span>
        <a href={`https://www.youtube.com/watch?v=${video.videoId}`} target="_blank" rel="noopener noreferrer" className="shrink-0 font-semibold text-primary hover:underline">
          ดูบน YouTube
        </a>
      </div>
    </section>
  )
}

function EventIcon({ event }: { event: MatchEvent }) {
  const type = String(event.type || "").toLowerCase()
  const detail = String(event.detail || "").toLowerCase()
  if (type.includes("goal")) return <span className="text-sm leading-none">⚽</span>
  if (detail.includes("red") || (type.includes("card") && detail.includes("second")))
    return <span className="inline-block h-3.5 w-2.5 rounded-[2px] bg-red-600" />
  if (type.includes("card") || detail.includes("yellow")) return <span className="inline-block h-3.5 w-2.5 rounded-[2px] bg-yellow-400" />
  if (type.includes("subst")) return <RefreshCw className="h-3.5 w-3.5 text-primary" />
  return <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" />
}

function describeEvent(event: MatchEvent) {
  const type = String(event.type || "").toLowerCase()
  const player = event.player?.name || ""
  const assist = event.assist?.name || ""
  if (type.includes("subst")) return { main: assist || player || "เปลี่ยนตัว", sub: assist && player ? `ออก: ${player}` : "" }
  if (type.includes("goal")) return { main: `${player || "ประตู"}${formatGoalNote(event)}`, sub: assist ? `แอสซิสต์: ${assist}` : "" }
  return { main: player || event.detail || "เหตุการณ์", sub: "" }
}

function KeyEventsTimeline({ match, events }: { match: MatchItem; events: MatchEvent[] }) {
  const sorted = [...events].sort((left, right) => (left.time?.elapsed ?? 0) - (right.time?.elapsed ?? 0))
  return (
    <ol className="relative space-y-1.5 before:absolute before:inset-y-1 before:left-1/2 before:w-px before:-translate-x-1/2 before:bg-border">
      {sorted.map((event, index) => {
        const side = getEventTeamSide(event, match)
        const { main, sub } = describeEvent(event)
        const content = (
          <div className={cn("flex min-w-0 items-center gap-2", side === "home" ? "flex-row-reverse text-right" : "text-left")}>
            <span className="flex w-4 shrink-0 justify-center"><EventIcon event={event} /></span>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold">{main}</p>
              {sub ? <p className="truncate text-[11px] text-muted-foreground">{sub}</p> : null}
            </div>
          </div>
        )
        return (
          <li key={`${event.time?.elapsed}-${event.player?.name}-${index}`} className="relative grid grid-cols-[minmax(0,1fr)_44px_minmax(0,1fr)] items-center gap-2">
            <div className="min-w-0">{side !== "away" ? content : null}</div>
            <span className="z-10 mx-auto rounded-full border border-border bg-card px-2 py-0.5 text-[11px] font-bold tabular-nums">
              {event.time?.elapsed != null ? `${event.time.elapsed}'` : "-"}
            </span>
            <div className="min-w-0">{side === "away" ? content : null}</div>
          </li>
        )
      })}
    </ol>
  )
}

function AiPredictionPendingCard({ match }: { match: MatchItem }) {
  const finished = match.status === "finished"
  return (
    <Link
      href={`/ai-prediction?match=${encodeURIComponent(match.id)}`}
      className="group block rounded-[14px] border border-primary/25 bg-primary/10 p-4 transition hover:border-primary/50 hover:bg-primary/15"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-base font-black">
            <Sparkles className="h-4 w-4 text-primary" />
            AI ทำนายผล
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {finished ? "ดูว่า AI ทายคู่นี้ไว้ถูกหรือไม่" : "ดูว่า AI คิดว่าใครจะชนะคู่นี้"}
          </p>
        </div>
        <ChevronRight className="mt-0.5 h-5 w-5 shrink-0 text-primary transition group-hover:translate-x-0.5" />
      </div>
      <div className="mt-4 rounded-[12px] border border-border bg-card/70 p-3 text-sm leading-6">
        <p className="font-semibold">
          {match.homeTeam} vs {match.awayTeam}
        </p>
        <p className="mt-1 text-muted-foreground">โอกาสชนะ เสมอ แพ้ และสกอร์ที่ AI คาด</p>
      </div>
      <span className="mt-3 flex h-10 w-full items-center justify-center rounded-[10px] bg-primary text-sm font-bold text-primary-foreground">
        ดูผลทำนายของคู่นี้
      </span>
    </Link>
  )
}

function buildEventStatRows(match: MatchItem, events: MatchEvent[]) {
  if (!events.length) return []

  const rows = [
    { label: "ประตู", home: 0, away: 0 },
    { label: "ใบเหลือง", home: 0, away: 0 },
    { label: "ใบแดง", home: 0, away: 0 },
    { label: "เปลี่ยนตัว", home: 0, away: 0 },
  ]

  for (const event of events) {
    const side = getEventTeamSide(event, match)
    if (side === "neutral") continue
    const type = String(event.type || "").toLowerCase()
    const detail = String(event.detail || "").toLowerCase()
    const target =
      type.includes("goal")
        ? rows[0]
        : detail.includes("red")
          ? rows[2]
          : type.includes("card") || detail.includes("yellow")
            ? rows[1]
            : type.includes("subst")
              ? rows[3]
              : null

    if (!target) continue
    target[side] += 1
  }

  return rows.filter((row) => row.home > 0 || row.away > 0)
}

function EventStatBar({ row }: { row: { label: string; home: number; away: number } }) {
  const total = Math.max(row.home + row.away, 1)
  const homePercent = Math.round((row.home / total) * 100)
  const awayPercent = 100 - homePercent

  return (
    <div>
      <div className="mb-2 grid grid-cols-[52px_1fr_52px] items-center gap-4 text-sm">
        <span className="text-lg font-black">{row.home}</span>
        <span className="text-center font-semibold text-muted-foreground">{row.label}</span>
        <span className="text-right text-lg font-black">{row.away}</span>
      </div>
      <div className="grid grid-cols-[1fr_1fr] overflow-hidden rounded-full bg-muted">
        <div className="flex justify-end bg-primary/20">
          <div className="h-2 rounded-full bg-primary" style={{ width: `${Math.max(homePercent, row.home ? 12 : 0)}%` }} />
        </div>
        <div className="bg-foreground/10">
          <div className="h-2 rounded-full bg-foreground/70" style={{ width: `${Math.max(awayPercent, row.away ? 12 : 0)}%` }} />
        </div>
      </div>
    </div>
  )
}

function getTeamResult(match: MatchItem, teamId: string) {
  if (match.status !== "finished" || match.homeScore == null || match.awayScore == null) return null
  const isHome = match.homeId === teamId
  const teamScore = isHome ? match.homeScore : match.awayScore
  const opponentScore = isHome ? match.awayScore : match.homeScore
  if (teamScore > opponentScore) return "W"
  if (teamScore < opponentScore) return "L"
  return "D"
}

type FormEntry = {
  id: string
  result: "W" | "D" | "L"
  score: string
  opponent: string
  opponentLogo: string
  home: boolean
  dateKey: string
}

function buildRecentForms(match: MatchItem, fixtures: MatchItem[]) {
  const matchTime = new Date(match.isoDate).getTime()
  const collect = (teamId: string): FormEntry[] =>
    fixtures
      .filter((fixture) => fixture.id !== match.id && fixture.status === "finished" && (fixture.homeId === teamId || fixture.awayId === teamId))
      .filter((fixture) => new Date(fixture.isoDate).getTime() < matchTime)
      .sort((left, right) => new Date(right.isoDate).getTime() - new Date(left.isoDate).getTime())
      .slice(0, 5)
      .reverse()
      .flatMap((fixture) => {
        const result = getTeamResult(fixture, teamId)
        if (!result) return []
        const home = fixture.homeId === teamId
        return [
          {
            id: fixture.id,
            result,
            // Team's own goals first, so a green "2-0" always reads as a win.
            score: home ? `${fixture.homeScore}-${fixture.awayScore}` : `${fixture.awayScore}-${fixture.homeScore}`,
            opponent: home ? fixture.awayTeam : fixture.homeTeam,
            opponentLogo: home ? fixture.awayLogo : fixture.homeLogo,
            home,
            dateKey: fixture.dateKey,
          },
        ]
      })

  return {
    home: collect(match.homeId),
    away: collect(match.awayId),
  }
}

function FormRow({ team, logo, form }: { team: string; logo: string; form: FormEntry[] }) {
  return (
    <div>
      <div className="flex items-center gap-2.5">
        <TeamLogo src={logo} name={team} size="sm" className="h-8 w-8 p-1.5" />
        <p className="truncate text-sm font-bold">{team}</p>
      </div>
      {form.length > 0 ? (
        <div className="mt-3 grid grid-cols-5 gap-1.5 sm:gap-2">
          {form.map((item) => (
            <Link
              key={item.id}
              href={`/matches?date=${item.dateKey}&match=${item.id}`}
              title={`${item.home ? "เหย้า" : "เยือน"} พบ ${item.opponent} ${item.score}`}
              className="flex flex-col items-center gap-1.5 rounded-[10px] border border-border bg-card px-1 py-2 transition hover:border-primary/40"
            >
              <TeamLogo src={item.opponentLogo} name={item.opponent} size="sm" className="h-7 w-7 border-0 bg-transparent p-0" />
              <span
                className={cn(
                  "w-full max-w-[52px] rounded-[6px] py-0.5 text-center text-[11px] font-black tabular-nums text-white",
                  item.result === "W" ? "bg-green-600" : item.result === "D" ? "bg-yellow-500 text-slate-950" : "bg-red-600",
                )}
              >
                {item.score}
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">ยังไม่มีนัดที่แข่งจบในฤดูกาลนี้</p>
      )}
    </div>
  )
}

function findNextMatchForTeam(match: MatchItem, fixtures: MatchItem[], teamId: string) {
  const selectedTime = new Date(match.isoDate).getTime()
  return (
    fixtures
      .filter((fixture) => fixture.id !== match.id && fixture.status === "upcoming")
      .filter((fixture) => fixture.homeId === teamId || fixture.awayId === teamId)
      .filter((fixture) => new Date(fixture.isoDate).getTime() > selectedTime)
      .sort((left, right) => new Date(left.isoDate).getTime() - new Date(right.isoDate).getTime())[0] || null
  )
}

function NextMatchCard({ teamId, team, logo, match }: { teamId: string; team: string; logo: string; match: MatchItem | null }) {
  if (!match) {
    return (
      <div className="flex items-center gap-3 py-3">
        <TeamLogo src={logo} name={team} size="sm" className="h-8 w-8 p-1.5" />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">{team}</p>
          <p className="text-xs text-muted-foreground">ยังไม่มีโปรแกรมนัดถัดไป</p>
        </div>
      </div>
    )
  }

  const home = match.homeId === teamId
  const opponent = home ? match.awayTeam : match.homeTeam
  const opponentLogo = home ? match.awayLogo : match.homeLogo

  return (
    <Link href={`/matches?date=${match.dateKey}&match=${match.id}`} className="group flex items-center gap-3 py-3">
      <div className="relative shrink-0">
        <TeamLogo src={logo} name={team} size="sm" className="h-8 w-8 p-1.5" />
        <TeamLogo src={opponentLogo} name={opponent} size="sm" className="absolute -bottom-1 -right-2 h-6 w-6 bg-card p-1" />
      </div>
      <div className="ml-1 min-w-0 flex-1">
        <p className="truncate text-sm font-bold">
          {team} <span className="font-normal text-muted-foreground">พบ</span> {opponent}
        </p>
        <p className="text-xs text-muted-foreground">
          {home ? "เหย้า" : "เยือน"} · {match.dateLabel} {match.timeLabel} น.
        </p>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary" />
    </Link>
  )
}

function PanelTeamsHeader({ match, title }: { match: MatchItem; title: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-b border-border px-4 py-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-2">
        <TeamLogo src={match.homeLogo} name={match.homeTeam} size="sm" />
        <span className="truncate text-sm font-bold">{match.homeTeam}</span>
      </div>
      <span className="text-xs font-semibold text-muted-foreground">{title}</span>
      <div className="flex min-w-0 items-center justify-end gap-2">
        <span className="truncate text-right text-sm font-bold">{match.awayTeam}</span>
        <TeamLogo src={match.awayLogo} name={match.awayTeam} size="sm" />
      </div>
    </div>
  )
}

function eventKind(event: MatchEvent) {
  const type = String(event.type || "").toLowerCase()
  const detail = String(event.detail || "").toLowerCase()
  if (type.includes("goal")) return "goal"
  if (detail.includes("red") || (type.includes("card") && detail.includes("second"))) return "red"
  if (type.includes("card") || detail.includes("yellow")) return "yellow"
  if (type.includes("subst")) return "sub"
  return "other"
}

function TimelineDivider({ label, score }: { label: string; score?: string }) {
  return (
    <li className="relative z-10 flex justify-center py-1">
      <span className="inline-flex items-center gap-2 rounded-full border border-border bg-muted px-3 py-1 text-[11px] font-bold text-muted-foreground">
        {label}
        {score ? <span className="font-score text-sm tabular-nums text-foreground">{score}</span> : null}
      </span>
    </li>
  )
}

function TimelineEvent({ event, side, score }: { event: MatchEvent; side: "home" | "away" | "neutral"; score: string | null }) {
  const kind = eventKind(event)
  const player = event.player?.name || ""
  const assist = event.assist?.name || ""
  const title =
    kind === "sub" ? assist || player || "เปลี่ยนตัว" : kind === "goal" ? `${player || "ประตู"}` : player || event.detail || "เหตุการณ์"
  const note =
    kind === "goal"
      ? [formatGoalNote(event).replace(/[()\s]/g, "") || "", assist ? `แอสซิสต์ ${assist}` : ""].filter(Boolean).join(" · ")
      : kind === "sub"
        ? assist && player ? `ออก ${player}` : "เปลี่ยนตัว"
        : kind === "yellow"
          ? "ใบเหลือง"
          : kind === "red"
            ? "ใบแดง"
            : String(event.detail || event.type || "")
  const icon =
    kind === "goal" ? (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-[13px] text-primary-foreground">⚽</span>
    ) : kind === "yellow" || kind === "red" ? (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted">
        <span className={cn("h-3.5 w-2.5 rounded-[2px]", kind === "red" ? "bg-red-600" : "bg-yellow-400")} />
      </span>
    ) : kind === "sub" ? (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-primary">
        <RefreshCw className="h-3.5 w-3.5" />
      </span>
    ) : (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted">
        <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" />
      </span>
    )
  const away = side === "away"
  const content = (
    <div
      className={cn(
        "inline-flex max-w-full min-w-0 items-center gap-2.5 rounded-[12px] px-2.5 py-2 sm:px-3",
        away ? "flex-row" : "flex-row-reverse text-right",
        kind === "goal" ? "bg-primary/8 ring-1 ring-primary/15" : "",
      )}
    >
      {icon}
      <div className="min-w-0">
        {kind === "goal" && score ? <p className="font-score text-lg font-bold leading-none tabular-nums text-primary">{score}</p> : null}
        <p className={cn("text-sm leading-5 [overflow-wrap:anywhere]", kind === "goal" ? "font-bold" : "font-semibold")}>
          {kind === "sub" ? <span className="mr-1 text-green-600">▲</span> : null}
          {title}
        </p>
        {note ? (
          <p className="text-xs leading-4 text-muted-foreground [overflow-wrap:anywhere]">
            {kind === "sub" ? <span className="mr-1 text-red-600">▼</span> : null}
            {note}
          </p>
        ) : null}
      </div>
    </div>
  )
  return (
    <li className="relative grid grid-cols-[minmax(0,1fr)_48px_minmax(0,1fr)] items-center gap-1.5 sm:gap-3">
      <div className="flex min-w-0 justify-end">{!away ? content : null}</div>
      <span
        className={cn(
          "z-10 mx-auto rounded-full border px-2 py-0.5 text-[11px] font-bold tabular-nums",
          kind === "goal" ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground",
        )}
      >
        {event.time?.elapsed != null ? `${event.time.elapsed}'` : "-"}
      </span>
      <div className="flex min-w-0 justify-start">{away ? content : null}</div>
    </li>
  )
}

function EventsPanel({ match, events }: { match: MatchItem; events: MatchEvent[] }) {
  if (!events.length) {
    return (
      <EmptyDetailState
        title="ยังไม่มีไทม์ไลน์ของแมตช์นี้"
        description="ประตู ใบเหลือง-แดง และการเปลี่ยนตัว จะขึ้นที่นี่เมื่อมีข้อมูลจากผู้ให้บริการ"
      />
    )
  }

  const sorted = [...events].sort((left, right) => (left.time?.elapsed ?? 0) - (right.time?.elapsed ?? 0))
  let home = 0
  let away = 0
  let halfTimeShown = false
  const rows: ReactNode[] = []
  sorted.forEach((event, index) => {
    const minute = event.time?.elapsed ?? 0
    if (!halfTimeShown && minute > 45) {
      halfTimeShown = true
      rows.push(<TimelineDivider key="ht" label="พักครึ่ง" score={`${home} - ${away}`} />)
    }
    const side = getEventTeamSide(event, match)
    let score: string | null = null
    if (eventKind(event) === "goal") {
      if (side === "home") home += 1
      else if (side === "away") away += 1
      score = `${home}-${away}`
    }
    rows.push(<TimelineEvent key={`${minute}-${event.player?.name}-${index}`} event={event} side={side} score={score} />)
  })
  const finished = match.status === "finished"
  if (!halfTimeShown && finished) rows.push(<TimelineDivider key="ht" label="พักครึ่ง" score={`${home} - ${away}`} />)

  return (
    <div className="overflow-hidden rounded-[16px] border border-border bg-card">
      <PanelTeamsHeader match={match} title="ไทม์ไลน์" />
      <ol className="relative space-y-2 px-2 py-4 before:absolute before:inset-y-4 before:left-1/2 before:w-px before:-translate-x-1/2 before:bg-border sm:px-4">
        <TimelineDivider label="เริ่มเกม" />
        {rows}
        {finished ? <TimelineDivider label="จบเกม" score={formatScore(match)} /> : null}
      </ol>
    </div>
  )
}

// Provider statistic names → Thai label and group. Unknown names are kept under "อื่นๆ".
const STAT_DEFS: Record<string, { label: string; group: string; order: number }> = {
  "Shots Total": { label: "ยิงทั้งหมด", group: "การยิง", order: 1 },
  "Shots On Goal": { label: "ยิงเข้ากรอบ", group: "การยิง", order: 2 },
  "Shots Off Goal": { label: "ยิงไม่เข้ากรอบ", group: "การยิง", order: 3 },
  "Shots Blocked": { label: "ถูกบล็อก", group: "การยิง", order: 4 },
  "Shots Inside Box": { label: "ยิงในกรอบเขตโทษ", group: "การยิง", order: 5 },
  "Shots Outside Box": { label: "ยิงนอกกรอบเขตโทษ", group: "การยิง", order: 6 },
  Saves: { label: "เซฟของผู้รักษาประตู", group: "การยิง", order: 7 },
  Attacks: { label: "เกมบุก", group: "เกมบุก", order: 1 },
  "Dangerous Attacks": { label: "บุกอันตราย", group: "เกมบุก", order: 2 },
  Corners: { label: "เตะมุม", group: "เกมบุก", order: 3 },
  Offsides: { label: "ล้ำหน้า", group: "เกมบุก", order: 4 },
  "Passes Total": { label: "จ่ายบอลทั้งหมด", group: "การจ่ายบอล", order: 1 },
  "Passes Accurate": { label: "จ่ายบอลสำเร็จ", group: "การจ่ายบอล", order: 2 },
  "Passes %": { label: "ความแม่นยำการจ่าย", group: "การจ่ายบอล", order: 3 },
  Fouls: { label: "ฟาวล์", group: "วินัยและลูกตั้งเตะ", order: 1 },
  "Yellow Cards": { label: "ใบเหลือง", group: "วินัยและลูกตั้งเตะ", order: 2 },
  "Red Cards": { label: "ใบแดง", group: "วินัยและลูกตั้งเตะ", order: 3 },
  "Free Kick": { label: "ฟรีคิก", group: "วินัยและลูกตั้งเตะ", order: 4 },
  "Throw In": { label: "ทุ่ม", group: "วินัยและลูกตั้งเตะ", order: 5 },
  "Goal Kick": { label: "เตะจากประตู", group: "วินัยและลูกตั้งเตะ", order: 6 },
  Substitution: { label: "เปลี่ยนตัว", group: "วินัยและลูกตั้งเตะ", order: 7 },
}
const STAT_GROUPS = ["การยิง", "เกมบุก", "การจ่ายบอล", "วินัยและลูกตั้งเตะ", "อื่นๆ"]
// Same figure under another name; dropped when the main one is present.
const STAT_ALIASES: Record<string, string> = { "On Target": "Shots On Goal", "Off Target": "Shots Off Goal" }

function statNumber(value: string | null) {
  const parsed = Number.parseFloat(String(value ?? "").replace("%", ""))
  return Number.isFinite(parsed) ? parsed : 0
}

function buildStatGroups(statistics: MatchStatistic[]) {
  const byType = new Map<string, MatchStatistic>()
  for (const row of statistics) {
    // The provider sometimes repeats a stat (a partial count, then the full one): keep the larger.
    const previous = byType.get(row.type)
    if (!previous || statNumber(row.home) + statNumber(row.away) >= statNumber(previous.home) + statNumber(previous.away)) byType.set(row.type, row)
  }
  for (const [alias, main] of Object.entries(STAT_ALIASES)) {
    if (byType.has(alias) && byType.has(main)) byType.delete(alias)
  }
  const total = byType.get("Passes Total")
  const accurate = byType.get("Passes Accurate")
  if (total && accurate && !byType.has("Passes %")) {
    const pct = (ok: string | null, all: string | null) => (statNumber(all) ? `${Math.round((statNumber(ok) / statNumber(all)) * 100)}%` : null)
    byType.set("Passes %", { type: "Passes %", home: pct(accurate.home, total.home), away: pct(accurate.away, total.away) })
  }
  const possession = byType.get("Ball Possession") || null
  byType.delete("Ball Possession")

  const groups = new Map<string, Array<{ label: string; home: string | null; away: string | null; order: number }>>()
  for (const row of byType.values()) {
    const def = STAT_DEFS[row.type] || STAT_DEFS[STAT_ALIASES[row.type] || ""]
    const group = def?.group || "อื่นๆ"
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push({ label: def?.label || row.type, home: row.home, away: row.away, order: def?.order ?? 99 })
  }
  return {
    possession,
    groups: STAT_GROUPS.filter((name) => groups.has(name)).map((name) => ({
      name,
      rows: groups.get(name)!.sort((left, right) => left.order - right.order),
    })),
  }
}

function StatCompareRow({ label, home, away }: { label: string; home: string | null; away: string | null }) {
  const homeValue = statNumber(home)
  const awayValue = statNumber(away)
  const max = Math.max(homeValue, awayValue, 1)
  const homeLeads = homeValue > awayValue
  const awayLeads = awayValue > homeValue
  return (
    <div className="py-2.5">
      <div className="grid grid-cols-[56px_1fr_56px] items-center gap-2 text-sm">
        <span
          className={cn(
            "justify-self-start rounded-full px-2 py-0.5 font-score text-base font-bold tabular-nums",
            homeLeads ? "bg-primary text-primary-foreground" : "text-foreground",
          )}
        >
          {home ?? "-"}
        </span>
        <span className="text-center text-[13px] font-medium text-muted-foreground">{label}</span>
        <span
          className={cn(
            "justify-self-end rounded-full px-2 py-0.5 font-score text-base font-bold tabular-nums",
            awayLeads ? "bg-foreground text-background" : "text-foreground",
          )}
        >
          {away ?? "-"}
        </span>
      </div>
      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
        <div className="flex h-1.5 justify-end overflow-hidden rounded-full bg-muted">
          <div className={cn("h-full rounded-full", homeLeads ? "bg-primary" : "bg-primary/35")} style={{ width: `${(homeValue / max) * 100}%` }} />
        </div>
        <div className="flex h-1.5 overflow-hidden rounded-full bg-muted">
          <div className={cn("h-full rounded-full", awayLeads ? "bg-foreground/80" : "bg-foreground/25")} style={{ width: `${(awayValue / max) * 100}%` }} />
        </div>
      </div>
    </div>
  )
}

function StatisticsPanel({
  match,
  events,
  eventsLoading,
  statistics,
  statisticsLoading,
}: {
  match: MatchItem
  events: MatchEvent[]
  eventsLoading: boolean
  statistics: MatchStatistic[]
  statisticsLoading: boolean
}) {
  const eventStats = buildEventStatRows(match, events)
  const providerStats = statistics.filter((row) => row.type)

  if (eventsLoading || statisticsLoading) {
    return (
      <div className="flex min-h-[260px] items-center justify-center rounded-[14px] border border-border bg-muted/35">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
      </div>
    )
  }

  if (!providerStats.length && !eventStats.length) {
    return (
      <EmptyDetailState
        title="ยังไม่มีสถิติของแมตช์นี้"
        description="เราแสดงเฉพาะสถิติจริงจากผู้ให้บริการ ไม่สร้างตัวเลขขึ้นเอง"
      />
    )
  }

  const { possession, groups } = providerStats.length
    ? buildStatGroups(providerStats)
    : { possession: null, groups: [{ name: "จากเหตุการณ์ในเกม", rows: eventStats.map((row) => ({ label: row.label, home: String(row.home), away: String(row.away), order: 0 })) }] }
  const homePossession = possession ? statNumber(possession.home) : 0
  const awayPossession = possession ? statNumber(possession.away) : 0
  const possessionTotal = homePossession + awayPossession || 1

  return (
    <div className="overflow-hidden rounded-[16px] border border-border bg-card">
      <PanelTeamsHeader match={match} title="สถิติการแข่งขัน" />

      {possession ? (
        <div className="border-b border-border px-4 py-5 sm:px-6">
          <p className="text-center text-xs font-semibold text-muted-foreground">ครองบอล</p>
          <div className="mt-2 flex items-end justify-between">
            <span className={cn("font-score text-3xl font-bold tabular-nums", homePossession >= awayPossession ? "text-primary" : "text-foreground/70")}>
              {possession.home}
            </span>
            <span className={cn("font-score text-3xl font-bold tabular-nums", awayPossession > homePossession ? "text-foreground" : "text-foreground/60")}>
              {possession.away}
            </span>
          </div>
          <div className="mt-2 flex h-3 gap-1 overflow-hidden rounded-full">
            <div className="h-full rounded-l-full bg-primary" style={{ width: `${(homePossession / possessionTotal) * 100}%` }} />
            <div className="h-full flex-1 rounded-r-full bg-foreground/75" />
          </div>
        </div>
      ) : null}

      <div className="divide-y divide-border">
        {groups.map((group) => (
          <section key={group.name} className="px-4 py-4 sm:px-6">
            <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-primary">{group.name}</h3>
            {group.rows.map((row) => (
              <StatCompareRow key={row.label} label={row.label} home={row.home} away={row.away} />
            ))}
          </section>
        ))}
      </div>
      <p className="border-t border-border px-4 py-3 text-center text-[11px] text-muted-foreground sm:px-6">ข้อมูลจากผู้ให้บริการสถิติ อาจอัปเดตช้ากว่าการแข่งขันจริงเล็กน้อย</p>
    </div>
  )
}

type LineupPlayer = { id?: number; name?: string; number?: number; pos?: string }

type PlayerMarks = { goals: number; yellow: boolean; red: boolean; subOut?: number; subIn?: number; replaced?: string; replacedBy?: string }

// Events and lineups spell names differently ("J. P. van Hecke" vs "Jan Paul van Hecke"),
// so players are matched on their accent-free surname.
function playerKey(name?: string | null) {
  const surname = shortPlayerName(String(name || "")).trim()
  if (!surname || surname === "-") return ""
  return surname.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
}

// Goals, cards and substitutions per player name, so the pitch and bench can show them.
function buildPlayerMarks(events: MatchEvent[]) {
  const marks = new Map<string, PlayerMarks>()
  const get = (name?: string | null) => {
    const key = playerKey(name)
    if (!key) return null
    if (!marks.has(key)) marks.set(key, { goals: 0, yellow: false, red: false })
    return marks.get(key)!
  }
  for (const event of events) {
    const type = String(event.type || "").toLowerCase()
    const detail = String(event.detail || "").toLowerCase()
    const minute = event.time?.elapsed ?? undefined
    if (type.includes("goal") && !detail.includes("own")) {
      const mark = get(event.player?.name)
      if (mark) mark.goals += 1
    } else if (type.includes("card")) {
      const mark = get(event.player?.name)
      if (mark) {
        if (detail.includes("red") || detail.includes("second")) mark.red = true
        else mark.yellow = true
      }
    } else if (type.includes("subst")) {
      // Provider convention: player = the one going off, assist = the one coming on.
      const out = get(event.player?.name)
      const incoming = get(event.assist?.name)
      if (out) {
        out.subOut = minute
        if (event.assist?.name) out.replacedBy = event.assist.name
      }
      if (incoming) {
        incoming.subIn = minute
        if (event.player?.name) incoming.replaced = event.player.name
      }
    }
  }
  return marks
}

// Splits the starting XI into lines (GK, then each formation line) in provider order,
// which runs from the player's right to left within each line.
function buildFormationLines(data?: LineupSide) {
  const players = (data?.startXI || []).map((item) => item.player || {}).slice(0, 11)
  if (!players.length) return []
  const keeperIndex = players.findIndex((player) => String(player.pos || "").toUpperCase() === "GK")
  const keeper = keeperIndex >= 0 ? players[keeperIndex] : players[0]
  const outfield = players.filter((player) => player !== keeper)
  const shape = String(data?.formation || "")
    .split("-")
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0)
  const counts = shape.reduce((sum, value) => sum + value, 0) === outfield.length ? shape : [4, 4, Math.max(outfield.length - 8, 0)].filter(Boolean)
  const lines: LineupPlayer[][] = [[keeper]]
  let cursor = 0
  for (const count of counts) {
    lines.push(outfield.slice(cursor, cursor + count))
    cursor += count
  }
  return lines
}

function shortPlayerName(name?: string) {
  const parts = String(name || "").trim().split(/\s+/)
  if (parts.length <= 1) return parts[0] || "-"
  // Keep "van Dijk" / "De Bruyne" style surnames together.
  const tail = parts.slice(1).findIndex((part) => /^[a-zà-ÿ]/.test(part))
  return tail >= 0 ? parts.slice(tail + 1).join(" ") : parts[parts.length - 1]
}

function PitchPlayer({ player, marks, x, y, side }: { player: LineupPlayer; marks?: PlayerMarks; x: number; y: number; side: "home" | "away" }) {
  return (
    <div className="absolute flex w-[68px] -translate-x-1/2 -translate-y-1/2 flex-col items-center sm:w-[84px]" style={{ left: `${x}%`, top: `${y}%` }}>
      <div className="relative">
        <span
          className={cn(
            "flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-black shadow-md sm:h-9 sm:w-9 sm:text-sm",
            side === "home" ? "border-white bg-primary text-primary-foreground" : "border-white bg-slate-900 text-white",
          )}
        >
          {player.number ?? "-"}
        </span>
        {marks?.goals ? (
          <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-white px-0.5 text-[9px] leading-none shadow">
            ⚽{marks.goals > 1 ? <span className="ml-px font-black text-slate-900">{marks.goals}</span> : null}
          </span>
        ) : null}
        {marks?.red || marks?.yellow ? (
          <span className={cn("absolute -left-1.5 -top-1 h-3.5 w-2.5 rounded-[2px] shadow", marks.red ? "bg-red-600" : "bg-yellow-400")} />
        ) : null}
        {marks?.subOut != null ? (
          <span className="absolute -bottom-1 -right-2 rounded-full bg-white px-1 text-[9px] font-bold leading-4 text-red-600 shadow">{marks.subOut}'</span>
        ) : null}
      </div>
      <span className="mt-1 max-w-full truncate rounded px-1 text-[10px] font-semibold leading-4 text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.7)] sm:text-[11px]">
        {shortPlayerName(player.name)}
      </span>
    </div>
  )
}

function PitchMarkings() {
  return (
    <svg viewBox="0 0 68 105" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" fill="none" stroke="rgb(255 255 255 / 0.45)" strokeWidth="0.35">
      <rect x="2" y="2" width="64" height="101" />
      <line x1="2" y1="52.5" x2="66" y2="52.5" />
      <circle cx="34" cy="52.5" r="8" />
      <circle cx="34" cy="52.5" r="0.5" fill="rgb(255 255 255 / 0.45)" />
      <rect x="15" y="2" width="38" height="16" />
      <rect x="25" y="2" width="18" height="5.5" />
      <rect x="15" y="87" width="38" height="16" />
      <rect x="25" y="97.5" width="18" height="5.5" />
      <path d="M27 18 A8 8 0 0 0 41 18" />
      <path d="M27 87 A8 8 0 0 1 41 87" />
    </svg>
  )
}

function LineupTeamBar({ team, logo, data }: { team: string; logo: string; data?: LineupSide }) {
  return (
    <div className="flex items-center justify-between gap-3 px-1">
      <div className="flex min-w-0 items-center gap-2.5">
        <TeamLogo src={logo} name={team} size="sm" className="h-8 w-8 p-1.5" />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">{team}</p>
          {data?.coach?.name ? <p className="truncate text-xs text-muted-foreground">ผู้จัดการทีม: {data.coach.name}</p> : null}
        </div>
      </div>
      <span className="shrink-0 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-bold tabular-nums">{data?.formation || "-"}</span>
    </div>
  )
}

function BenchList({ team, logo, data, marks }: { team: string; logo: string; data?: LineupSide; marks: Map<string, PlayerMarks> }) {
  const bench = (data?.substitutes || []).map((item) => item.player || {})
  const sorted = [...bench].sort((left, right) => {
    const l = marks.get(playerKey(left.name))?.subIn
    const r = marks.get(playerKey(right.name))?.subIn
    if (l != null && r != null) return l - r
    if (l != null) return -1
    if (r != null) return 1
    return 0
  })
  return (
    <div className="rounded-[14px] border border-border bg-muted/35 p-4">
      <div className="mb-3 flex items-center gap-2">
        <TeamLogo src={logo} name={team} size="sm" className="h-6 w-6 p-1" />
        <h4 className="truncate text-sm font-bold">ตัวสำรอง {team}</h4>
      </div>
      {sorted.length ? (
        <ul className="divide-y divide-border">
          {sorted.map((player, index) => {
            const mark = marks.get(playerKey(player.name))
            return (
              <li key={`${player.id ?? player.name}-${index}`} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-6 shrink-0 text-center text-xs font-bold tabular-nums text-muted-foreground">{player.number ?? "-"}</span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate", mark?.subIn != null ? "font-semibold" : "text-muted-foreground")}>{player.name || "-"}</span>
                  {mark?.replaced ? (
                    <span className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                      <span className="text-red-600">▼</span>แทน {mark.replaced}
                    </span>
                  ) : null}
                </span>
                {mark?.goals ? <span className="text-xs">⚽{mark.goals > 1 ? mark.goals : ""}</span> : null}
                {mark?.red || mark?.yellow ? <span className={cn("h-3.5 w-2.5 rounded-[2px]", mark.red ? "bg-red-600" : "bg-yellow-400")} /> : null}
                {mark?.subIn != null ? (
                  <span className="shrink-0 rounded-full bg-green-600/15 px-2 py-0.5 text-[11px] font-bold text-green-700 dark:text-green-400">▲ ลงสนาม {mark.subIn}'</span>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">ไม่มีข้อมูลตัวสำรอง</p>
      )}
    </div>
  )
}

function LineupsPanel({ match, lineups, events, loading }: { match: MatchItem; lineups: LineupSide[]; events: MatchEvent[]; loading: boolean }) {
  if (loading) {
    return (
      <div className="flex min-h-[260px] items-center justify-center rounded-[14px] border border-border bg-muted/35">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
      </div>
    )
  }

  if (!lineups.length) {
    return (
      <EmptyDetailState
        title="ยังไม่ประกาศรายชื่อตัวจริง"
        description="ปกติรายชื่อจะออกประมาณ 1 ชั่วโมงก่อนเริ่มแข่ง"
      />
    )
  }

  const home = lineups[0]
  const away = lineups[1]
  const marks = buildPlayerMarks(events)
  const homeLines = buildFormationLines(home)
  const awayLines = buildFormationLines(away)

  // Home defends the bottom goal, away the top one; each half runs from its goal (4.5%) to near halfway (45.5%).
  const placeLines = (lines: LineupPlayer[][], side: "home" | "away") =>
    lines.flatMap((line, lineIndex) => {
      const depth = lines.length > 1 ? 4.5 + (lineIndex * 41) / (lines.length - 1) : 4.5
      const y = side === "home" ? 100 - depth : depth
      return line.map((player, index) => {
        const slot = ((index + 1) / (line.length + 1)) * 100
        // Provider lists each line right-to-left from the player's view: that is screen right-to-left
        // for the team attacking upward (home) and left-to-right for the team attacking downward.
        const x = side === "home" ? 100 - slot : slot
        return { player, x, y, key: `${side}-${lineIndex}-${index}` }
      })
    })

  return (
    <div className="space-y-4">
      <div className="mx-auto max-w-[560px] space-y-3">
        <LineupTeamBar team={match.awayTeam} logo={match.awayLogo} data={away} />
        <div className="relative aspect-[68/105] w-full overflow-hidden rounded-[16px] border border-emerald-900/30 bg-[repeating-linear-gradient(180deg,#2f8a4a_0,#2f8a4a_9.52%,#2a7d43_9.52%,#2a7d43_19.04%)] shadow-inner">
          <PitchMarkings />
          {placeLines(awayLines, "away").map((item) => (
            <PitchPlayer key={item.key} player={item.player} marks={marks.get(playerKey(item.player.name))} x={item.x} y={item.y} side="away" />
          ))}
          {placeLines(homeLines, "home").map((item) => (
            <PitchPlayer key={item.key} player={item.player} marks={marks.get(playerKey(item.player.name))} x={item.x} y={item.y} side="home" />
          ))}
        </div>
        <LineupTeamBar team={match.homeTeam} logo={match.homeLogo} data={home} />
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-1 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1">⚽ ยิงประตู</span>
          <span className="flex items-center gap-1.5"><span className="h-3 w-2 rounded-[2px] bg-yellow-400" />ใบเหลือง</span>
          <span className="flex items-center gap-1.5"><span className="h-3 w-2 rounded-[2px] bg-red-600" />ใบแดง</span>
          <span className="flex items-center gap-1.5"><span className="rounded-full bg-card px-1 text-[9px] font-bold text-red-600 shadow">67'</span>ถูกเปลี่ยนออก</span>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <BenchList team={match.homeTeam} logo={match.homeLogo} data={home} marks={marks} />
        <BenchList team={match.awayTeam} logo={match.awayLogo} data={away} marks={marks} />
      </div>
    </div>
  )
}

function EmptyDetailState({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex min-h-[260px] flex-col items-center justify-center rounded-[14px] border border-dashed border-border bg-muted/35 p-6 text-center">
      <p className="text-base font-bold">{title}</p>
      <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">{description}</p>
    </div>
  )
}

function StandingsPanel({ standings, selectedMatch }: { standings: any[]; selectedMatch: MatchItem }) {
  return (
    <div className="overflow-hidden rounded-[16px] border border-border">
      {standings.slice(0, 12).map((item: any) => {
        const active = String(item?.team?.id || "") === selectedMatch.homeId || String(item?.team?.id || "") === selectedMatch.awayId
        return (
          <Link
            key={item.team.id}
            href="/standings"
            className={cn("grid grid-cols-[44px_1fr_auto_auto] items-center gap-3 border-b border-border px-4 py-3 text-sm last:border-0 hover:bg-accent-soft", active && "bg-primary/10")}
          >
            <span className="font-semibold text-muted-foreground">{item.rank}</span>
            <span className="flex min-w-0 items-center gap-3">
              <TeamLogo src={item.team.logo} name={item.team.name} size="sm" />
              <span className="truncate font-semibold">{item.team.name}</span>
            </span>
            <span className="text-muted-foreground">{item.all?.played || 0} นัด</span>
            <span className="font-black text-primary">{item.points} แต้ม</span>
          </Link>
        )
      })}
    </div>
  )
}
