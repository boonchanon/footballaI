"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"
import useSWR from "swr"
import {
  BrainCircuit,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Coins,
  Loader2,
  Lock,
  MapPin,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  Wallet,
} from "lucide-react"

import { Footer } from "@/components/footer"
import { requestLogin } from "@/components/login-prompt"
import { Navigation } from "@/components/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useAuthSession } from "@/hooks/use-auth-session"
import { backendFetcher, fetchJson } from "@/lib/api-client"
import { WELCOME_BONUS_TOKENS } from "@/lib/prediction-access"
import { getDisplayTeamName } from "@/lib/premier-league-predictions"
import { cn } from "@/lib/utils"

type Fixture = {
  id: string
  roundNumber: number | null
  date: string
  venue: {
    name: string
    city?: string
  }
  status: {
    short?: string
    long?: string
    isUpcoming?: boolean
    isLive?: boolean
    isFinished?: boolean
  }
  teams: {
    home: { name: string; nameEn?: string; logo?: string }
    away: { name: string; nameEn?: string; logo?: string }
  }
  goals: {
    home: number | null
    away: number | null
  }
}

type FixturesResponse = {
  data: Fixture[]
  totalMatches: number
  expectedMatches: number
}

type CsvPrediction = {
  fixtureDate: string
  homeTeam: string
  awayTeam: string
  predictedResult: string
  confidence: number | null
  homeWin: number | null
  draw: number | null
  awayWin: number | null
  ensemblePredictedScore: string
  catboostPredictedScore: string
  xgboostPredictedScore: string
  poissonPredictedScore: string
  topScores?: { score: string; probability: number | null }[]
}

type RevealedMap = Record<string, CsvPrediction>

type PredictionLean = { home: number | null; draw: number | null; away: number | null; outcome: "home" | "draw" | "away" | null }

type PredictionInsights = {
  leans: Record<string, PredictionLean>
  record: { week: number; correct: number; total: number }[]
  season: { correct: number; total: number }
  lastUpdate?: { updatedAt: string; lastKnownResultDate: string | null } | null
}

function formatThaiDateTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString("th-TH", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Bangkok" })
}

type AccessEntitlement = {
  id: string
  productCode: string
  targetType: "credits" | "daypass"
  targetId: string
  active: boolean
  amount: number
  metadata?: {
    creditsLimit?: number | null
    remainingCredits?: number | null
    unlockedFixtureIds?: string[]
  }
}

type PaymentStateResponse = {
  tokenBalance?: number
  coinUnlockedFixtureIds?: string[]
  promptpay: {
    id: string
    accountName: string
  }
  orders: Array<{
    id: string
    productCode: string
    targetType: string
    targetId: string
    status: string
  }>
  entitlements: AccessEntitlement[]
}

function formatThaiDate(dateValue: string) {
  return new Intl.DateTimeFormat("th-TH", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Bangkok",
  }).format(new Date(dateValue))
}

function formatPercent(value: number | null) {
  if (value == null) return "-"
  const normalized = value <= 1 ? value * 100 : value
  return `${normalized.toFixed(0)}%`
}

function toPercentWidth(value: number | null) {
  if (value == null) return "0%"
  const normalized = value <= 1 ? value * 100 : value
  return `${Math.max(0, Math.min(100, normalized)).toFixed(0)}%`
}

function parseScorePair(value: string) {
  const match = value.match(/(\d+)\s*-\s*(\d+)/)
  if (!match) return { home: null, away: null }
  return { home: Number(match[1]), away: Number(match[2]) }
}

function getWinnerFromScore(home: number | null, away: number | null) {
  if (home == null || away == null) return null
  if (home > away) return "home"
  if (away > home) return "away"
  return "draw"
}

function getFinishedPredictionSummary(fixture: Fixture, prediction: CsvPrediction | null) {
  if (!prediction || !fixture.status.isFinished) return null

  const actualHome = fixture.goals.home
  const actualAway = fixture.goals.away
  const predictedScore = parseScorePair(prediction.ensemblePredictedScore)

  if (actualHome == null || actualAway == null || predictedScore.home == null || predictedScore.away == null) {
    return null
  }

  const actualWinner = getWinnerFromScore(actualHome, actualAway)
  const predictedWinner = getWinnerFromScore(predictedScore.home, predictedScore.away)
  const exactScore = actualHome === predictedScore.home && actualAway === predictedScore.away
  const winnerMatched = actualWinner != null && predictedWinner != null && actualWinner === predictedWinner

  if (exactScore && winnerMatched) {
    return {
      label: "ทายถูก สกอร์ตรง",
      detail: `ทำนาย ${predictedScore.home}-${predictedScore.away} และผลจริงจบ ${actualHome}-${actualAway}`,
      tone: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    }
  }

  if (winnerMatched) {
    return {
      label: "ทายทีมชนะถูก แต่สกอร์ไม่ตรง",
      detail: `ทำนาย ${predictedScore.home}-${predictedScore.away} แต่ผลจริงจบ ${actualHome}-${actualAway}`,
      tone: "border-amber-400/30 bg-amber-400/10 text-amber-700 dark:text-amber-200",
    }
  }

  if (exactScore) {
    return {
      label: "สกอร์ตรง แต่ทิศทางผลไม่ตรง",
      detail: `สกอร์ที่ทำนายคือ ${predictedScore.home}-${predictedScore.away} ตรงกับผลจริง`,
      tone: "border-sky-400/30 bg-sky-400/10 text-sky-700 dark:text-sky-200",
    }
  }

  return {
    label: "ทายผิด",
    detail: `ทำนาย ${predictedScore.home}-${predictedScore.away} แต่ผลจริงจบ ${actualHome}-${actualAway}`,
    tone: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-200",
  }
}

function getStatusLabel(fixture: Fixture) {
  if (fixture.status.isFinished) return "จบ"
  if (fixture.status.isLive) return fixture.status.short ? `${fixture.status.short}'` : "สด"
  return "ยังไม่แข่ง"
}

function getStatusTone(fixture: Fixture) {
  if (fixture.status.isFinished) return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
  if (fixture.status.isLive) return "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
  return "border-border dark:border-white/10 bg-surface-2 dark:bg-white/5 text-muted-foreground dark:text-slate-300"
}

function getWeekSummary(matches: Fixture[]) {
  const finished = matches.filter((fixture) => fixture.status.isFinished).length
  const live = matches.filter((fixture) => fixture.status.isLive).length
  const firstDate = matches[0]?.date
  const lastDate = matches[matches.length - 1]?.date
  const dateFormatter = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short" })

  return {
    finished,
    live,
    isComplete: matches.length > 0 && finished === matches.length,
    dateLabel: firstDate
      ? `${dateFormatter.format(new Date(firstDate))}${lastDate && lastDate !== firstDate ? ` - ${dateFormatter.format(new Date(lastDate))}` : ""}`
      : "รอกำหนดวันแข่ง",
  }
}

function getConfidenceTone(value: number | null) {
  if (value == null) return "text-muted-foreground"
  const normalized = value <= 1 ? value * 100 : value
  if (normalized >= 65) return "text-primary"
  if (normalized >= 50) return "text-amber-700 dark:text-amber-300"
  return "text-muted-foreground dark:text-slate-400"
}

function getTeamInitials(name: string) {
  const words = getDisplayTeamName(name).split(/\s+/).filter(Boolean)
  return (words.length > 1 ? words.slice(0, 2).map((word) => word[0]).join("") : words[0]?.slice(0, 3) ?? "?").toUpperCase()
}

function LeanBar({ lean, homeName, awayName }: { lean: PredictionLean; homeName: string; awayName: string }) {
  if (lean.home == null || lean.draw == null || lean.away == null) return null
  const total = lean.home + lean.draw + lean.away || 1
  const label = lean.outcome === "home" ? `AI เอียงไปทาง ${homeName}` : lean.outcome === "away" ? `AI เอียงไปทาง ${awayName}` : "AI มองว่าสูสี"

  return (
    <div className="mt-4" aria-label={label}>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-border dark:bg-white/10">
        <div className="h-full bg-primary" style={{ width: `${(lean.home / total) * 100}%` }} />
        <div className="h-full bg-foreground/25 dark:bg-white/25" style={{ width: `${(lean.draw / total) * 100}%` }} />
        <div className="h-full bg-sky-500/70" style={{ width: `${(lean.away / total) * 100}%` }} />
      </div>
      <p className="mt-1.5 text-xs font-semibold text-muted-foreground dark:text-slate-400">
        <span className="mr-1.5 rounded-full bg-brand-accent px-1.5 py-0.5 text-[10px] font-bold text-brand-accent-foreground">ฟรีนัดนี้</span>
        {label} · ปลดล็อกเพื่อดูตัวเลขและสกอร์
      </p>
    </div>
  )
}

// Upcoming matches other than the week's free pick: the server sends no lean for them.
function LockedLeanBar() {
  return (
    <div className="mt-4">
      <div className="flex h-1.5 overflow-hidden rounded-full bg-border blur-[1.5px] dark:bg-white/10" aria-hidden>
        <div className="h-full w-[38%] bg-primary/40" />
        <div className="h-full w-[27%] bg-foreground/15 dark:bg-white/15" />
        <div className="h-full flex-1 bg-sky-500/30" />
      </div>
      <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground dark:text-slate-400">
        <Lock className="h-3 w-3" />
        ปลดล็อกเพื่อดูว่า AI เอียงไปทางไหน
      </p>
    </div>
  )
}

function TeamLogo({ team, className }: { team: { name: string; nameEn?: string; logo?: string }; className?: string }) {
  const [failed, setFailed] = useState(false)
  const name = team.nameEn || team.name
  const base = "flex items-center justify-center rounded-full border border-border dark:border-white/10 bg-surface-2 dark:bg-white/5"

  if (!team.logo || failed) {
    return (
      <div className={cn(base, "font-football font-black text-primary", className)} aria-label={name}>
        {getTeamInitials(name)}
      </div>
    )
  }
  return <img src={team.logo} alt={name} onError={() => setFailed(true)} className={cn(base, "object-contain", className)} />
}

function TopScoresCard({ topScores, headline, prediction }: { topScores: NonNullable<CsvPrediction["topScores"]>; headline: string; prediction: CsvPrediction }) {
  const hasProbabilities = topScores.every((item) => item.probability != null)
  const ordered = hasProbabilities ? [...topScores].sort((a, b) => (b.probability ?? 0) - (a.probability ?? 0)) : topScores
  const maxProbability = Math.max(...ordered.map((item) => item.probability ?? 0), 0.0001)

  return (
    <div className="rounded-[28px] border border-border dark:border-white/10 bg-surface-2 dark:bg-[#0e171a] p-5">
      <p className="text-lg font-semibold text-foreground dark:text-white">สกอร์ที่มีโอกาสมากที่สุด</p>
      <div className="mt-4 space-y-3">
        {ordered.map((item) => (
          <div key={item.score}>
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 font-ai-data text-xl font-black text-foreground dark:text-white">
                {item.score}
                {item.score === headline ? (
                  <Badge variant="outline" className="rounded-full border-primary/40 text-[10px] text-primary">หลัก</Badge>
                ) : null}
              </span>
              <span className="text-base font-semibold text-muted-foreground dark:text-slate-300">{formatPercent(item.probability)}</span>
            </div>
            {item.probability != null ? (
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-border dark:bg-white/10">
                <div className="h-full rounded-full bg-primary" style={{ width: `${(item.probability / maxProbability) * 100}%` }} />
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {prediction.homeWin != null && prediction.draw != null && prediction.awayWin != null ? (
        <p className="mt-4 rounded-2xl border border-border dark:border-white/10 bg-surface-2 dark:bg-white/[0.03] px-4 py-3 text-sm text-foreground dark:text-slate-200">
          โอกาสรวมตามผล: เจ้าบ้านชนะ {formatPercent(prediction.homeWin)} · เสมอ {formatPercent(prediction.draw)} · ทีมเยือนชนะ {formatPercent(prediction.awayWin)}
        </p>
      ) : null}
      <p className="mt-3 text-xs leading-6 text-muted-foreground dark:text-slate-400">
        ผลทำนายเลือกจากโอกาสรวมที่สูงที่สุด ผลชนะกระจายอยู่หลายสกอร์ (1-0, 2-0, 2-1, ...) แต่ละสกอร์จึงดูน้อย ส่วนผลเสมอรวมอยู่ใน 1-1 และ 0-0 เป็นหลัก
        สกอร์ &quot;หลัก&quot; คือสกอร์ที่น่าจะเกิดที่สุดในบรรดาสกอร์ที่ตรงกับผลทำนาย และสกอร์เป๊ะมักเกิดจริงเพียงราว 10%
      </p>
    </div>
  )
}

export default function AIPredictionPageClient() {
  const { token: authToken } = useAuthSession()
  const { data: fixturesData, isLoading: fixturesLoading, error: fixturesError } = useSWR<FixturesResponse>(
    "/football/fixtures?type=all&limit=380",
    backendFetcher,
  )
  const { data: insights } = useSWR<PredictionInsights>("/ai-prediction/insights", backendFetcher, { revalidateOnFocus: false })

  const [paymentState, setPaymentState] = useState<PaymentStateResponse | null>(null)
  const [paymentLoading, setPaymentLoading] = useState(false)
  const [paymentError, setPaymentError] = useState<string | null>(null)
  const [selectedWeek, setSelectedWeek] = useState<number>(1)
  const hasPickedWeek = useRef(false)
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null)
  const [revealedPredictions, setRevealedPredictions] = useState<RevealedMap>({})
  const [revealLoadingId, setRevealLoadingId] = useState<string | null>(null)
  const [revealError, setRevealError] = useState<string | null>(null)
  const weekStripRef = useRef<HTMLDivElement | null>(null)
  const matchListRef = useRef<HTMLDivElement | null>(null)
  const matchDetailRef = useRef<HTMLDivElement | null>(null)

  // Below xl the prediction panel sits under the match list, so bring it into view after a tap.
  const selectMatch = (fixtureId: string) => {
    setSelectedMatchId(fixtureId)
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1279px)").matches) {
      requestAnimationFrame(() => matchDetailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }))
    }
  }

  const backToMatchList = () => {
    matchListRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  const fixtures = fixturesData?.data ?? []

  const predictionMatches = useMemo(
    () =>
      fixtures
        .map((fixture, index) => ({
          fixture,
          week: fixture.roundNumber || Math.floor(index / 10) + 1,
        }))
        .sort((left, right) => new Date(left.fixture.date).getTime() - new Date(right.fixture.date).getTime()),
    [fixtures],
  )

  const weeks = useMemo(() => {
    const grouped = new Map<number, Fixture[]>()
    for (const item of predictionMatches) {
      const existing = grouped.get(item.week) || []
      existing.push(item.fixture)
      grouped.set(item.week, existing)
    }
    return Array.from(grouped.entries())
      .sort((left, right) => left[0] - right[0])
      .map(([week, matches]) => ({ week, matches }))
  }, [predictionMatches])

  useEffect(() => {
    if (!weeks.length) return
    if (!hasPickedWeek.current) {
      hasPickedWeek.current = true
      // /ai-prediction?match=<fixtureId> (linked from the match page) opens that match directly.
      const requestedId = new URLSearchParams(window.location.search).get("match")
      const requestedWeek = requestedId ? weeks.find((item) => item.matches.some((fixture) => fixture.id === requestedId)) : undefined
      if (requestedWeek && requestedId) {
        setSelectedWeek(requestedWeek.week)
        selectMatch(requestedId)
        return
      }
      const currentWeek = weeks.find((item) => item.matches.some((fixture) => !fixture.status.isFinished)) ?? weeks[weeks.length - 1]
      const firstOpenMatch = currentWeek.matches.find((fixture) => !fixture.status.isFinished) ?? currentWeek.matches[0]
      setSelectedWeek(currentWeek.week)
      setSelectedMatchId(firstOpenMatch?.id || null)
      return
    }
    if (!weeks.some((item) => item.week === selectedWeek)) {
      setSelectedWeek(weeks[0].week)
      setSelectedMatchId(weeks[0].matches[0]?.id || null)
      return
    }
    const activeWeek = weeks.find((item) => item.week === selectedWeek)
    if (activeWeek && !selectedMatchId) {
      setSelectedMatchId(activeWeek.matches[0]?.id || null)
    }
  }, [weeks, selectedWeek, selectedMatchId])

  useEffect(() => {
    if (!authToken) {
      setPaymentState(null)
      return
    }

    let cancelled = false

    async function loadPaymentState() {
      setPaymentLoading(true)
      setPaymentError(null)
      try {
        const data = await fetchJson<PaymentStateResponse>("/payments/me", {
          headers: { Authorization: `Bearer ${authToken}` },
        })
        if (!cancelled) {
          setPaymentState(data)
        }
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : "โหลดข้อมูลเหรียญไม่สำเร็จ"
          setPaymentError(message)
        }
      } finally {
        if (!cancelled) {
          setPaymentLoading(false)
        }
      }
    }

    void loadPaymentState()

    return () => {
      cancelled = true
    }
  }, [authToken])

  const activeWeek = useMemo(() => weeks.find((item) => item.week === selectedWeek) || weeks[0] || null, [weeks, selectedWeek])
  const selectedFixture = useMemo(() => {
    const pool = activeWeek?.matches || fixtures
    return pool.find((fixture) => fixture.id === selectedMatchId) || pool[0] || null
  }, [activeWeek, fixtures, selectedMatchId])

  const activeEntitlements = paymentState?.entitlements ?? []
  const hasDayPass = activeEntitlements.some((item) => item.active && item.targetType === "daypass" && item.targetId === "prediction-access")
  const unlockedFixtureIds = Array.from(
    new Set(
      activeEntitlements.flatMap((item) =>
        item.active && item.targetType === "credits" && item.targetId === "prediction-access" && Array.isArray(item.metadata?.unlockedFixtureIds)
          ? item.metadata.unlockedFixtureIds
          : [],
      ).concat(paymentState?.coinUnlockedFixtureIds ?? []),
    ),
  )
  const remainingCredits = activeEntitlements.reduce((sum, item) => {
    if (!item.active || item.targetType !== "credits" || item.targetId !== "prediction-access") return sum
    return sum + (typeof item.metadata?.remainingCredits === "number" ? item.metadata.remainingCredits : 0)
  }, Number(paymentState?.tokenBalance || 0))
  const totalCreditLimit = activeEntitlements.reduce((sum, item) => {
    if (!item.active || item.targetType !== "credits" || item.targetId !== "prediction-access") return sum
    return sum + (typeof item.metadata?.creditsLimit === "number" ? item.metadata.creditsLimit : 0)
  }, Number(paymentState?.tokenBalance || 0))
  const accessibleMatchesCount = hasDayPass ? (fixturesData?.totalMatches || fixtures.length) : unlockedFixtureIds.length

  const selectedPrediction = selectedFixture ? revealedPredictions[selectedFixture.id] ?? null : null
  const selectedUnlocked = selectedFixture ? hasDayPass || unlockedFixtureIds.includes(selectedFixture.id) || Boolean(revealedPredictions[selectedFixture.id]) : false
  const finishedSummary = selectedFixture ? getFinishedPredictionSummary(selectedFixture, selectedPrediction) : null

  async function refreshPaymentState() {
    if (!authToken) return
    try {
      const data = await fetchJson<PaymentStateResponse>("/payments/me", {
        headers: { Authorization: `Bearer ${authToken}` },
      })
      setPaymentState(data)
    } catch {}
  }

  function openPredictionSignup() {
    requestLogin({
      title: "สมัครฟรี เพื่อดูผลทำนาย AI",
      description: "ดูสกอร์ที่คาด โอกาสชนะ และความมั่นใจของ AI",
      benefits: [
        "ใช้ 1 เหรียญต่อ 1 คู่ เปิดดูซ้ำได้ตลอด",
        "ดูสกอร์ที่คาดและโอกาสชนะ-เสมอ-แพ้",
        "ย้อนดูผลทำนายเทียบผลจริงได้ทุกนัด",
      ],
    })
  }

  async function handleReveal(fixture: Fixture) {
    if (!authToken) {
      openPredictionSignup()
      return
    }

    if (revealedPredictions[fixture.id]) {
      setRevealError(null)
      return
    }

    setRevealLoadingId(fixture.id)
    setRevealError(null)

    try {
      const response = await fetchJson<{ prediction: CsvPrediction }>("/ai-prediction/reveal", {
        method: "POST",
        headers: { Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          fixtureId: fixture.id,
          fixtureDate: fixture.date.slice(0, 10),
          homeTeam: getDisplayTeamName(fixture.teams.home.nameEn || fixture.teams.home.name),
          awayTeam: getDisplayTeamName(fixture.teams.away.nameEn || fixture.teams.away.name),
          homeName: getDisplayTeamName(fixture.teams.home.name),
          awayName: getDisplayTeamName(fixture.teams.away.name),
        }),
      })

      setRevealedPredictions((current) => ({ ...current, [fixture.id]: response.prediction }))
      await refreshPaymentState()
    } catch (error) {
      const message = error instanceof Error ? error.message : "ปลดล็อกผลทำนายไม่สำเร็จ"
      if (/prediction_locked/i.test(message)) {
        setRevealError("เหรียญไม่พอ คู่นี้ยังถูกล็อกอยู่")
      } else {
        setRevealError(message)
      }
    } finally {
      setRevealLoadingId(null)
    }
  }

  // Keep the selected week visible, e.g. when the page opens on the current matchweek.
  useEffect(() => {
    const strip = weekStripRef.current
    const card = strip?.querySelector<HTMLElement>(`[data-week="${selectedWeek}"]`)
    if (!strip || !card) return
    const offset = card.getBoundingClientRect().left - strip.getBoundingClientRect().left
    strip.scrollTo({ left: strip.scrollLeft + offset - (strip.clientWidth - card.clientWidth) / 2 })
  }, [selectedWeek, weeks.length])

  const scrollWeekStrip = (direction: "left" | "right") => {
    const element = weekStripRef.current
    if (!element) return
    const offset = Math.max(element.clientWidth * 0.72, 240)
    element.scrollBy({ left: direction === "left" ? -offset : offset, behavior: "smooth" })
  }

  const loading = fixturesLoading
  const errorMessage = (fixturesError as Error | undefined)?.message || ""

  return (
    <div className="min-h-screen bg-background dark:bg-[radial-gradient(circle_at_top,rgba(184,255,0,0.10),transparent_22%),linear-gradient(180deg,#060a0b_0%,#091114_45%,#05080a_100%)] text-foreground">
      <Navigation />

      <section className="border-b border-border dark:border-white/8">
        <div className="container mx-auto px-4 py-8 md:py-16">
          <Badge className="mb-4 md:mb-5 border-primary/30 bg-primary/10 text-primary hover:bg-primary/10">
            <BrainCircuit className="mr-2 h-3.5 w-3.5" />
            Premier League AI Prediction
          </Badge>

          <div className="grid gap-6 md:gap-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-end">
            <div>
              <h1 className="font-ai-display text-[2rem] leading-tight text-foreground dark:text-white sm:text-4xl md:text-6xl">
                ทายผลพรีเมียร์ลีก
                <span className="block text-primary">ทุกคู่ถูกล็อกด้วยเหรียญ</span>
              </h1>
              <p className="mt-4 max-w-3xl text-sm leading-7 text-muted-foreground dark:text-slate-300 sm:text-base sm:leading-8 md:mt-5 md:text-lg">
                เลือกสัปดาห์ เลือกคู่ แล้วใช้เหรียญปลดล็อกผลทำนายรายคู่ ระบบจะจำสิทธิ์ของคู่ที่เคยเปิดไว้ให้ดูซ้ำได้
              </p>
              {insights?.lastUpdate?.updatedAt ? (
                <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-border bg-surface-2 px-3 py-1 text-xs font-semibold text-muted-foreground dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300">
                  <BrainCircuit className="h-3.5 w-3.5 text-primary" />
                  อัปเดตผลทำนายล่าสุด: {formatThaiDateTime(insights.lastUpdate.updatedAt)}
                </p>
              ) : null}
            </div>

            <Card className="border-primary/20 bg-card dark:bg-[linear-gradient(135deg,rgba(184,255,0,0.08),rgba(255,255,255,0.02))] text-foreground dark:text-white">
              {!authToken ? (
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground dark:text-slate-400">กระเป๋าเหรียญ</p>
                      <p className="mt-2 text-lg font-bold">เข้าสู่ระบบเพื่อดูเหรียญของคุณ</p>
                      <p className="mt-2 text-sm text-muted-foreground dark:text-slate-300">
                        ต้องเข้าสู่ระบบก่อนจึงจะดูเหรียญคงเหลือ ซื้อเหรียญ และปลดล็อกผลทำนายได้
                      </p>
                    </div>
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                      <Lock className="h-6 w-6" />
                    </span>
                  </div>

                  <Button asChild className="mt-5 h-12 w-full rounded-full bg-primary font-black text-primary-foreground hover:bg-primary-hover">
                    <Link href="/login">เข้าสู่ระบบ</Link>
                  </Button>
                  <p className="mt-3 text-center text-sm text-muted-foreground dark:text-slate-400">
                    ยังไม่มีบัญชี?{" "}
                    <Link href="/register" className="font-semibold text-primary underline-offset-4 hover:underline">
                      สมัครสมาชิก
                    </Link>
                  </p>
                </CardContent>
              ) : (
              <CardContent className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground dark:text-slate-400">กระเป๋าเหรียญ</p>
                    <p className="mt-2 font-ai-data text-4xl font-black text-primary">{hasDayPass ? "Full" : remainingCredits}</p>
                    <p className="mt-2 text-sm text-muted-foreground dark:text-slate-300">
                      {hasDayPass ? "คุณมีแพ็กปลดล็อกทั้งรายการ ดูได้ทุกคู่" : `เหรียญทั้งหมด ${totalCreditLimit} เหลือใช้ ${remainingCredits}`}
                    </p>
                  </div>
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                    <Coins className="h-6 w-6" />
                  </span>
                </div>

                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-border dark:border-white/10 bg-surface-2 dark:bg-white/[0.03] p-4">
                    <p className="text-xs font-semibold text-muted-foreground dark:text-slate-400">{hasDayPass ? "เข้าถึงได้" : "ปลดล็อกแล้ว"}</p>
                    <p className="mt-2 font-ai-data text-2xl font-black">{accessibleMatchesCount}</p>
                  </div>
                  <div className="rounded-2xl border border-border dark:border-white/10 bg-surface-2 dark:bg-white/[0.03] p-4">
                    <p className="text-xs font-semibold text-muted-foreground dark:text-slate-400">ทั้งฤดูกาล</p>
                    <p className="mt-2 font-ai-data text-2xl font-black">{fixturesData?.totalMatches || fixtures.length}/380</p>
                    {(fixturesData?.totalMatches || fixtures.length) > 0 && (fixturesData?.totalMatches || fixtures.length) < 380 ? (
                      <p className="mt-1 text-xs leading-5 text-muted-foreground dark:text-slate-400">
                        อีก {380 - (fixturesData?.totalMatches || fixtures.length)} นัดยังไม่มีวันแข่งในตาราง (เช่น นัดที่ถูกเลื่อน)
                      </p>
                    ) : null}
                  </div>
                </div>

                <Button asChild className="mt-5 h-12 w-full rounded-full bg-primary font-black text-primary-foreground hover:bg-primary-hover">
                  <Link href="/payment">
                    ซื้อเหรียญเพิ่ม
                    <Wallet className="ml-2 h-4 w-4" />
                  </Link>
                </Button>

                {paymentError ? <p className="mt-3 text-sm text-rose-700 dark:text-rose-300">{paymentError}</p> : null}
                {paymentLoading ? <p className="mt-3 text-sm text-muted-foreground dark:text-slate-400">กำลังโหลดกระเป๋าเหรียญ...</p> : null}
              </CardContent>
              )}
            </Card>
          </div>
        </div>
      </section>

      <main className="container mx-auto px-4 py-8 md:py-10">
        {loading ? (
          <div className="flex min-h-[55vh] items-center justify-center">
            <div className="flex items-center gap-3 rounded-full border border-border dark:border-white/10 bg-surface-2 dark:bg-white/5 px-5 py-3 text-foreground dark:text-slate-200 backdrop-blur-sm">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
              กำลังโหลดบอร์ดทำนาย...
            </div>
          </div>
        ) : errorMessage ? (
          <Card className="border-red-500/20 bg-red-500/10 text-red-100">
            <CardContent className="p-6">
              <p className="text-lg font-semibold">โหลดหน้าทำนายไม่สำเร็จ</p>
              <p className="mt-2 text-sm text-red-100/80">{errorMessage}</p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-8">
            <section className="rounded-[26px] border border-border dark:border-white/10 bg-surface dark:bg-[#091114] p-4 md:rounded-[30px] md:p-5">
              <div className="mb-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-base font-semibold text-foreground dark:text-slate-200">เลือกสัปดาห์การแข่งขัน</p>
                  <p className="mt-1 text-xs text-muted-foreground dark:text-slate-500">ทุกคู่ในหน้านี้ต้องใช้เหรียญปลดล็อกก่อนดูผลทำนาย<span className="sm:hidden"> · ปัดซ้าย-ขวาเพื่อดูสัปดาห์อื่น</span></p>
                  {insights?.season.total ? (
                    <p className="mt-3 inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
                      <Trophy className="h-3.5 w-3.5" />
                      ผลงาน AI ฤดูกาลนี้: ทายผลถูก {insights.season.correct}/{insights.season.total} นัด
                    </p>
                  ) : null}
                </div>
                <div className="hidden shrink-0 gap-2 sm:flex">
                  <Button type="button" variant="outline" size="icon" onClick={() => scrollWeekStrip("left")} className="rounded-full border-border dark:border-white/10 bg-surface-2 dark:bg-white/[0.03]">
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <Button type="button" variant="outline" size="icon" onClick={() => scrollWeekStrip("right")} className="rounded-full border-border dark:border-white/10 bg-surface-2 dark:bg-white/[0.03]">
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              <div ref={weekStripRef} className="-mx-4 grid auto-cols-[188px] grid-flow-col gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 snap-x snap-mandatory sm:mx-0 sm:auto-cols-[248px] sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {weeks.map((item) => (
                  (() => {
                    const summary = getWeekSummary(item.matches)
                    const progress = item.matches.length ? Math.round((summary.finished / item.matches.length) * 100) : 0
                    const weekRecord = insights?.record.find((entry) => entry.week === item.week && entry.total > 0)

                    return (
                  <button
                    key={item.week}
                    data-week={item.week}
                    type="button"
                    onClick={() => {
                      setSelectedWeek(item.week)
                      setSelectedMatchId(item.matches[0]?.id || null)
                    }}
                    className={cn(
                      "group relative snap-center overflow-hidden rounded-[22px] border px-4 py-3.5 text-left transition duration-200 sm:rounded-[24px] sm:py-4",
                      item.week === selectedWeek
                        ? "border-primary bg-primary text-primary-foreground shadow-[0_0_0_1px_rgba(184,255,0,0.14),0_16px_34px_rgba(184,255,0,0.08)]"
                        : "border-border dark:border-white/10 bg-surface-2 dark:bg-white/[0.03] text-foreground dark:text-slate-200 hover:-translate-y-0.5 hover:border-primary/40 hover:bg-muted dark:hover:bg-white/[0.06]",
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold opacity-70">สัปดาห์ที่</p>
                        <p className="mt-1 text-2xl font-black leading-none sm:text-3xl">{String(item.week).padStart(2, "0")}</p>
                      </div>
                      <span className={cn(
                        "rounded-full border px-2.5 py-1 text-[11px] font-bold",
                        item.week === selectedWeek ? "border-[#09110b]/20 bg-[#09110b]/10" : summary.isComplete ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-700 dark:text-emerald-200" : summary.live ? "border-red-400/25 bg-red-400/10 text-red-700 dark:text-red-200" : "border-border dark:border-white/10 bg-surface-2 dark:bg-white/5 text-muted-foreground dark:text-slate-300",
                      )}>
                        {summary.isComplete ? "จบแล้ว" : summary.live ? "กำลังแข่ง" : "กำลังจะถึง"}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center gap-2 text-xs opacity-75 sm:mt-4">
                      <CalendarDays className="h-3.5 w-3.5" />
                      <span>{summary.dateLabel}</span>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-xs font-semibold opacity-80 sm:mt-4">
                      <span>{summary.finished}/{item.matches.length} คู่จบแล้ว</span>
                      <span>{progress}%</span>
                    </div>
                    <div className={cn("mt-2 h-1.5 overflow-hidden rounded-full", item.week === selectedWeek ? "bg-[#09110b]/15" : "bg-border dark:bg-white/10")}>
                      <div className={cn("h-full rounded-full", item.week === selectedWeek ? "bg-[#09110b]/55" : "bg-primary")} style={{ width: `${progress}%` }} />
                    </div>
                    {weekRecord ? (
                      <p className="mt-3 text-xs font-bold">AI ทายถูก {weekRecord.correct}/{weekRecord.total}</p>
                    ) : null}
                  </button>
                    )
                  })()
                ))}
              </div>
            </section>

            <div className="grid gap-6 md:gap-8 xl:grid-cols-[0.95fr_1.05fr]">
              <Card ref={matchListRef} className="scroll-mt-20 overflow-hidden border-border dark:border-white/10 bg-card dark:bg-[#0b1316] text-foreground dark:text-white">
                <CardHeader className="border-b border-border dark:border-white/8 pb-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <CardTitle className="text-xl md:text-2xl">{activeWeek ? `สัปดาห์ ${activeWeek.week}` : "รายการแข่งขัน"}</CardTitle>
                      <p className="mt-1 text-sm text-muted-foreground dark:text-slate-400"><span className="xl:hidden">แตะคู่แข่งขันเพื่อดูผลทำนาย</span><span className="hidden xl:inline">เลือกแมตช์ทางซ้ายเพื่อดูผลทำนายของคู่นั้น</span></p>
                    </div>
                    <div className="shrink-0 whitespace-nowrap rounded-full border border-border dark:border-white/10 bg-surface-2 dark:bg-white/5 px-3 py-1 text-sm text-muted-foreground dark:text-slate-300">
                      {(activeWeek?.matches || []).length} คู่
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-3 p-3 sm:p-4 md:space-y-4 md:p-5">
                  {(activeWeek?.matches || []).map((fixture) => {
                    const selected = selectedFixture?.id === fixture.id
                    const isUnlocked = hasDayPass || unlockedFixtureIds.includes(fixture.id) || Boolean(revealedPredictions[fixture.id])
                    const isBusy = revealLoadingId === fixture.id

                    return (
                      <button
                        key={fixture.id}
                        type="button"
                        onClick={() => selectMatch(fixture.id)}
                        className={cn(
                          "w-full rounded-[22px] border p-3.5 text-left transition sm:rounded-[28px] sm:p-4",
                          selected
                            ? "border-primary bg-primary/10 ring-1 ring-primary/40 dark:bg-[linear-gradient(135deg,rgba(184,255,0,0.14),rgba(24,32,16,0.92))]"
                            : "border-border dark:border-white/10 bg-surface-2 dark:bg-white/[0.03] hover:border-primary/35 hover:bg-muted dark:hover:bg-white/[0.05]",
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="mb-3 flex flex-wrap items-center gap-2">
                              <span className={cn("inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold", getStatusTone(fixture))}>
                                {getStatusLabel(fixture)}
                              </span>
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold",
                                  isUnlocked
                                    ? "border-primary/25 bg-primary/10 text-primary"
                                    : "border-amber-400/20 bg-amber-400/10 text-amber-700 dark:text-amber-200",
                                )}
                              >
                                {isUnlocked ? (
                                  <>
                                    <ShieldCheck className="h-3.5 w-3.5" />
                                    ดูผลได้แล้ว
                                  </>
                                ) : (
                                  <>
                                    <Lock className="h-3.5 w-3.5" />
                                    ใช้ 1 เหรียญเพื่อดูผล
                                  </>
                                )}
                              </span>
                            </div>

                            <div className="space-y-2 md:hidden">
                              {([["home", fixture.teams.home, fixture.goals.home], ["away", fixture.teams.away, fixture.goals.away]] as const).map(([side, team, goals]) => (
                                <div key={side} className="flex items-center gap-3">
                                  <TeamLogo key={team.logo || team.name} team={team} className="h-9 w-9 shrink-0 p-1 text-[10px]" />
                                  <p className="min-w-0 flex-1 truncate font-football text-[15px] font-semibold text-foreground dark:text-white">{getDisplayTeamName(team.nameEn || team.name)}</p>
                                  <span className="shrink-0 text-[11px] font-semibold text-muted-foreground dark:text-slate-400">{side === "home" ? "เหย้า" : "เยือน"}</span>
                                  {goals != null ? <span className="w-6 shrink-0 text-right font-ai-data text-lg font-black tabular-nums text-foreground dark:text-white">{goals}</span> : null}
                                </div>
                              ))}
                            </div>

                            <div className="hidden grid-cols-[auto_1fr_auto_1fr] items-center gap-3 md:grid">
                              <TeamLogo key={fixture.teams.home.logo || fixture.teams.home.name} team={fixture.teams.home} className="h-11 w-11 p-1.5 text-xs" />
                              <div className="min-w-0">
                                <p className="truncate font-football text-base font-semibold text-foreground dark:text-white">{getDisplayTeamName(fixture.teams.home.nameEn || fixture.teams.home.name)}</p>
                                {fixture.goals.home != null ? <p className="text-xs text-muted-foreground dark:text-slate-400">{fixture.goals.home} ประตู</p> : null}
                              </div>
                              <div className="text-center font-football text-sm font-black text-primary">VS</div>
                              <div className="min-w-0 text-right">
                                <p className="truncate font-football text-base font-semibold text-foreground dark:text-white">{getDisplayTeamName(fixture.teams.away.nameEn || fixture.teams.away.name)}</p>
                                {fixture.goals.away != null ? <p className="text-xs text-muted-foreground dark:text-slate-400">{fixture.goals.away} ประตู</p> : null}
                              </div>
                            </div>

                            {!fixture.status.isFinished && insights?.leans[fixture.id] ? (
                              <LeanBar
                                lean={insights.leans[fixture.id]}
                                homeName={getDisplayTeamName(fixture.teams.home.nameEn || fixture.teams.home.name)}
                                awayName={getDisplayTeamName(fixture.teams.away.nameEn || fixture.teams.away.name)}
                              />
                            ) : !fixture.status.isFinished && insights && !isUnlocked ? (
                              <LockedLeanBar />
                            ) : null}

                            <div className="mt-4 flex flex-wrap gap-3 text-xs text-muted-foreground dark:text-slate-400">
                              <span className="inline-flex items-center gap-1.5">
                                <CalendarDays className="h-3.5 w-3.5 text-primary" />
                                {formatThaiDate(fixture.date)}
                              </span>
                              {isBusy ? (
                                <span className="inline-flex items-center gap-1.5 text-primary">
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  กำลังปลดล็อก
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </button>
                    )
                  })}
                </CardContent>
              </Card>

              <div ref={matchDetailRef} className="scroll-mt-20 space-y-6">
                {selectedFixture ? (
                  <>
                    <button
                      type="button"
                      onClick={backToMatchList}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-1.5 text-sm font-semibold text-muted-foreground transition hover:text-foreground xl:hidden dark:border-white/10 dark:bg-white/5 dark:text-slate-300"
                    >
                      <ChevronLeft className="h-4 w-4" />
                      กลับไปเลือกคู่อื่น
                    </button>
                    <Card className="overflow-hidden border-primary/20 bg-card dark:bg-[linear-gradient(135deg,rgba(184,255,0,0.10),rgba(255,255,255,0.03))] text-foreground dark:text-white">
                      <CardContent className="p-5 md:p-7">
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                          <Badge className="border-primary/30 bg-primary/10 text-primary hover:bg-primary/10">
                            <Sparkles className="mr-2 h-3.5 w-3.5" />
                            ข้อมูลแมตช์
                          </Badge>
                          <span className={cn("inline-flex rounded-full border px-3 py-1 text-xs font-semibold", getStatusTone(selectedFixture))}>
                            {getStatusLabel(selectedFixture)}
                          </span>
                        </div>

                        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 md:gap-5">
                          <div className="text-center">
                            <TeamLogo key={selectedFixture.teams.home.logo || selectedFixture.teams.home.name} team={selectedFixture.teams.home} className="mx-auto h-12 w-12 p-1.5 text-sm md:h-16 md:w-16 md:p-2 md:text-base" />
                            <p className="mt-2 font-football text-base font-black leading-tight md:mt-3 md:text-2xl">{getDisplayTeamName(selectedFixture.teams.home.nameEn || selectedFixture.teams.home.name)}</p>
                          </div>
                          <div className="text-center">
                            <p className="font-score text-3xl font-bold text-primary md:text-5xl">VS</p>
                            {selectedFixture.goals.home != null && selectedFixture.goals.away != null ? (
                              <p className="mt-2 whitespace-nowrap text-sm font-semibold tabular-nums text-foreground dark:text-white md:mt-3 md:text-lg">
                                {selectedFixture.status.isFinished ? "จบ" : selectedFixture.status.isLive ? "สกอร์สด" : "สกอร์"} {selectedFixture.goals.home}-{selectedFixture.goals.away}
                              </p>
                            ) : null}
                          </div>
                          <div className="text-center">
                            <TeamLogo key={selectedFixture.teams.away.logo || selectedFixture.teams.away.name} team={selectedFixture.teams.away} className="mx-auto h-12 w-12 p-1.5 text-sm md:h-16 md:w-16 md:p-2 md:text-base" />
                            <p className="mt-2 font-football text-base font-black leading-tight md:mt-3 md:text-2xl">{getDisplayTeamName(selectedFixture.teams.away.nameEn || selectedFixture.teams.away.name)}</p>
                          </div>
                        </div>

                        <div className="mt-5 flex flex-wrap justify-center gap-2 text-sm text-muted-foreground dark:text-slate-300 md:mt-6 md:justify-start md:gap-3">
                          <span className="inline-flex items-center gap-2 rounded-full border border-border dark:border-white/10 bg-surface-2 dark:bg-white/5 px-3 py-2">
                            <CalendarDays className="h-4 w-4 text-primary" />
                            {formatThaiDate(selectedFixture.date)}
                          </span>
                          <span className="inline-flex items-center gap-2 rounded-full border border-border dark:border-white/10 bg-surface-2 dark:bg-white/5 px-3 py-2">
                            <MapPin className="h-4 w-4 text-primary" />
                            {selectedFixture.venue.name}
                          </span>
                        </div>
                      </CardContent>
                    </Card>

                    <Card className="border-border dark:border-white/10 bg-card dark:bg-[#0b1316] text-foreground dark:text-white">
                      <CardHeader className="border-b border-border dark:border-white/8 pb-5">
                        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                          <div className="flex items-center justify-between gap-3">
                            <CardTitle className="text-xl md:text-2xl">ผลทำนาย</CardTitle>
                            <Badge className="border-primary/20 bg-primary/10 text-primary hover:bg-primary/10 sm:hidden">
                              {selectedUnlocked ? "เปิดดูได้แล้ว" : "ยังล็อกอยู่"}
                            </Badge>
                          </div>
                          <div className="flex gap-3">
                            <Badge className="hidden border-primary/20 bg-primary/10 text-primary hover:bg-primary/10 sm:inline-flex">
                              {selectedUnlocked ? "เปิดดูได้แล้ว" : "ยังล็อกอยู่"}
                            </Badge>
                            <Button
                              onClick={() => void handleReveal(selectedFixture)}
                              disabled={revealLoadingId === selectedFixture.id}
                              className="h-11 w-full rounded-full px-5 sm:h-10 sm:w-auto"
                            >
                              {revealLoadingId === selectedFixture.id ? (
                                <>
                                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                  กำลังปลดล็อก
                                </>
                              ) : selectedUnlocked ? (
                                "ดูผลทำนาย"
                              ) : (
                                <>
                                  {selectedFixture.status.isFinished ? "ดูผลทำนายย้อนหลัง 1 เหรียญ" : "ปลดล็อก 1 เหรียญ"}
                                  <Lock className="ml-2 h-4 w-4" />
                                </>
                              )}
                            </Button>
                          </div>
                        </div>
                      </CardHeader>

                      <CardContent className="space-y-5 p-4 sm:p-6">
                        {revealError ? (
                          <div className="rounded-[24px] border border-rose-500/30 bg-rose-500/10 p-4 text-rose-700 dark:text-rose-100">
                            <p className="font-semibold">ปลดล็อกคู่นี้ไม่สำเร็จ</p>
                            <p className="mt-1 text-sm text-rose-700/80 dark:text-rose-100/80">{revealError}</p>
                          </div>
                        ) : null}

                        {selectedFixture.status.isFinished && selectedFixture.goals.home != null && selectedFixture.goals.away != null ? (
                          <div className="rounded-[24px] border border-emerald-500/25 bg-emerald-500/10 p-4 text-center">
                            <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-200">ผลการแข่งขันจริง • จบแล้ว</p>
                            <p className="mt-1 text-3xl font-black text-foreground dark:text-white">
                              {selectedFixture.goals.home} - {selectedFixture.goals.away}
                            </p>
                            {!selectedPrediction ? <p className="mt-2 text-sm text-muted-foreground dark:text-slate-300">ผลทำนาย AI ก่อนแข่งยังถูกล็อกอยู่</p> : null}
                          </div>
                        ) : null}

                        {selectedPrediction ? (
                          <>
                            <div className="rounded-[28px] border border-primary/20 bg-primary/8 p-5">
                              <p className="text-sm text-muted-foreground dark:text-slate-300">คำตอบหลัก</p>
                              <p className="mt-2 font-ai-data text-2xl font-black text-foreground dark:text-white sm:text-3xl">สกอร์ที่คาด: {selectedPrediction.ensemblePredictedScore}</p>
                              <p className="mt-2 text-base text-primary">ผลทำนาย: {selectedPrediction.predictedResult}</p>
                            </div>

                            {selectedPrediction.topScores?.length ? (
                              <TopScoresCard topScores={selectedPrediction.topScores} headline={selectedPrediction.ensemblePredictedScore} prediction={selectedPrediction} />
                            ) : null}

                            {finishedSummary ? (
                              <div className={cn("rounded-[24px] border p-4", finishedSummary.tone)}>
                                <p className="text-base font-bold">{finishedSummary.label}</p>
                                <p className="mt-1 text-sm opacity-90">{finishedSummary.detail}</p>
                              </div>
                            ) : null}

                            <div className="grid grid-cols-3 gap-2 sm:gap-4">
                              <div className="rounded-[18px] border border-border dark:border-white/10 bg-surface-2 dark:bg-white/[0.03] p-3 sm:rounded-[24px] sm:p-4">
                                <div className="mb-2 inline-flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary sm:mb-3 sm:h-11 sm:w-11 sm:rounded-2xl">
                                  <ShieldCheck className="h-5 w-5" />
                                </div>
                                <p className="text-xs text-muted-foreground dark:text-slate-400 sm:text-sm">ความมั่นใจ</p>
                                <p className={cn("mt-2 font-ai-data text-lg font-black sm:text-2xl", getConfidenceTone(selectedPrediction.confidence))}>
                                  {formatPercent(selectedPrediction.confidence)}
                                </p>
                              </div>
                              <div className="rounded-[18px] border border-border dark:border-white/10 bg-surface-2 dark:bg-white/[0.03] p-3 sm:rounded-[24px] sm:p-4">
                                <div className="mb-2 inline-flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary sm:mb-3 sm:h-11 sm:w-11 sm:rounded-2xl">
                                  <Trophy className="h-5 w-5" />
                                </div>
                                <p className="text-xs text-muted-foreground dark:text-slate-400 sm:text-sm">ผลทำนาย</p>
                                <p className="mt-2 font-ai-data text-lg font-black sm:text-2xl text-foreground dark:text-white">{selectedPrediction.predictedResult}</p>
                              </div>
                              <div className="rounded-[18px] border border-border dark:border-white/10 bg-surface-2 dark:bg-white/[0.03] p-3 sm:rounded-[24px] sm:p-4">
                                <div className="mb-2 inline-flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary sm:mb-3 sm:h-11 sm:w-11 sm:rounded-2xl">
                                  <Target className="h-5 w-5" />
                                </div>
                                <p className="text-xs text-muted-foreground dark:text-slate-400 sm:text-sm">สกอร์หลัก</p>
                                <p className="mt-2 font-ai-data text-lg font-black sm:text-2xl text-foreground dark:text-white">{selectedPrediction.ensemblePredictedScore}</p>
                              </div>
                            </div>

                            <div className="rounded-[22px] border border-border dark:border-white/10 bg-surface-2 dark:bg-[#0e171a] p-4 sm:rounded-[28px] sm:p-5">
                              <div className="grid grid-cols-3 gap-2 text-xs font-semibold sm:gap-3 sm:text-sm">
                                <div>
                                  <p className="text-muted-foreground dark:text-slate-300">{getDisplayTeamName(selectedFixture.teams.home.nameEn || selectedFixture.teams.home.name)}</p>
                                  <p className="mt-1 font-ai-data text-2xl font-black text-foreground dark:text-white">{formatPercent(selectedPrediction.homeWin)}</p>
                                </div>
                                <div className="text-center">
                                  <p className="text-muted-foreground dark:text-slate-400">เสมอ</p>
                                  <p className="mt-1 font-ai-data text-2xl font-black text-foreground dark:text-white">{formatPercent(selectedPrediction.draw)}</p>
                                </div>
                                <div className="text-right">
                                  <p className="text-muted-foreground dark:text-slate-300">{getDisplayTeamName(selectedFixture.teams.away.nameEn || selectedFixture.teams.away.name)}</p>
                                  <p className="mt-1 font-ai-data text-2xl font-black text-primary">{formatPercent(selectedPrediction.awayWin)}</p>
                                </div>
                              </div>

                              <div className="mt-4 h-3 overflow-hidden rounded-full bg-border dark:bg-white/15">
                                <div className="flex h-full w-full overflow-hidden rounded-full">
                                  <div className="h-full bg-foreground/70 dark:bg-white/70" style={{ width: toPercentWidth(selectedPrediction.homeWin) }} />
                                  <div className="h-full bg-foreground/25 dark:bg-white/25" style={{ width: toPercentWidth(selectedPrediction.draw) }} />
                                  <div className="h-full bg-primary" style={{ width: toPercentWidth(selectedPrediction.awayWin) }} />
                                </div>
                              </div>
                            </div>
                          </>
                        ) : selectedUnlocked ? (
                          <div className="rounded-[28px] border border-border dark:border-white/10 bg-surface-2 dark:bg-white/[0.03] p-6 text-center">
                            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                              <BrainCircuit className="h-7 w-7" />
                            </div>
                            <p className="mt-4 text-xl font-semibold text-foreground dark:text-white sm:text-2xl">กำลังเตรียมผลทำนายของคู่นี้</p>
                            <p className="mt-2 text-sm leading-7 text-muted-foreground dark:text-slate-400">ถ้าเพิ่งปลดล็อก ระบบจะโหลดผลทำนายของคู่นี้ขึ้นที่นี่</p>
                          </div>
                        ) : (
                          <LockedPredictionPreview
                            isGuest={!authToken}
                            isFinished={Boolean(selectedFixture.status.isFinished)}
                            loading={revealLoadingId === selectedFixture.id}
                            onUnlock={() => void handleReveal(selectedFixture)}
                          />
                        )}
                      </CardContent>
                    </Card>
                  </>
                ) : (
                  <Card className="border-border dark:border-white/10 bg-card dark:bg-[#0b1316] text-foreground dark:text-white">
                    <CardContent className="flex min-h-[420px] flex-col items-center justify-center p-6 text-center">
                      <BrainCircuit className="h-12 w-12 text-primary" />
                      <p className="mt-4 text-2xl font-semibold">ยังไม่ได้เลือกแมตช์</p>
                      <p className="mt-2 max-w-md text-sm leading-7 text-muted-foreground dark:text-slate-400">เลือกคู่แข่งขันก่อน แล้วค่อยใช้เหรียญปลดล็อกผลทำนาย</p>
                    </CardContent>
                  </Card>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      <Footer />
    </div>
  )
}

// Locked state: a blurred mock of the prediction layout with a call to action on top.
// The mock values are decorative placeholders, never the real prediction.
function LockedPredictionPreview({
  isGuest,
  isFinished,
  loading,
  onUnlock,
}: {
  isGuest: boolean
  isFinished: boolean
  loading: boolean
  onUnlock: () => void
}) {
  return (
    <div className="relative overflow-hidden rounded-[28px] border border-border dark:border-white/10">
      <div aria-hidden className="pointer-events-none select-none space-y-4 p-5 blur-[7px] opacity-70">
        <div className="rounded-[24px] border border-primary/20 bg-primary/8 p-5">
          <p className="text-sm text-muted-foreground">คำตอบหลัก</p>
          <p className="mt-2 font-score text-3xl font-black">สกอร์ที่คาด: 2 - 1</p>
          <p className="mt-2 text-primary">ผลทำนาย: เจ้าบ้านชนะ</p>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {["48%", "27%", "25%"].map((value) => (
            <div key={value} className="rounded-[20px] border border-border bg-surface-2 p-4">
              <div className="h-8 w-8 rounded-xl bg-primary/15" />
              <p className="mt-3 font-score text-2xl font-black">{value}</p>
            </div>
          ))}
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-border">
          <div className="h-full w-[48%] bg-primary" />
        </div>
      </div>

      <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-card/40 via-card/75 to-card/95 p-5 dark:from-[#0b1316]/40 dark:via-[#0b1316]/75 dark:to-[#0b1316]/95">
        <div className="max-w-sm text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
            <Lock className="h-6 w-6 text-brand-accent dark:text-primary-foreground" />
          </div>
          <p className="mt-4 font-display text-xl font-bold text-foreground dark:text-white sm:text-2xl">
            {isGuest ? "สมัครฟรีเพื่อดูผลทำนาย" : "ผลทำนายคู่นี้ถูกล็อกอยู่"}
          </p>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground dark:text-slate-300">
            {isGuest
              ? `สมัครใหม่รับฟรี ${WELCOME_BONUS_TOKENS} เหรียญ ปลดล็อกผลทำนายได้ทันที ${WELCOME_BONUS_TOKENS} คู่`
              : "ใช้ 1 เหรียญเพื่อดูสกอร์ที่คาด ความมั่นใจ และเปอร์เซ็นต์ชนะ"}
          </p>
          <Button onClick={onUnlock} disabled={loading} className="mt-5 h-11 rounded-full px-6 font-semibold">
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                กำลังปลดล็อก
              </>
            ) : isGuest ? (
              "สมัครสมาชิกฟรี"
            ) : isFinished ? (
              "ดูผลทำนายย้อนหลัง 1 เหรียญ"
            ) : (
              "ปลดล็อก 1 เหรียญ"
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}
