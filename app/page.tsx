"use client"

import Link from "next/link"
import Image from "next/image"
import { useEffect, useMemo, useState } from "react"
import useSWR from "swr"
import { Brain, Check, ChevronRight, Globe2, Heart, Loader2, Lock, MapPin, MessagesSquare, Play, Shield, Trophy } from "lucide-react"

import { Navigation } from "@/components/navigation"
import { Footer } from "@/components/footer"
import { Button } from "@/components/ui/button"
import { CompactStandings } from "@/components/compact-standings"
import { NewsFeed } from "@/components/news-feed"
import { HeroBackground } from "@/components/hero-background"
import { useAuthSession } from "@/hooks/use-auth-session"
import { fetchJson } from "@/lib/api-client"
import { getAuthSession, saveAuthSession, type AuthUser } from "@/lib/auth-client"
import { PREMIER_LEAGUE_DATA_SEASON } from "@/lib/season"
import { cn } from "@/lib/utils"

const fetcher = (url: string) => fetch(url).then((res) => res.json())
const THAI_TIME_ZONE = "Asia/Bangkok"

type Fixture = {
  id: string | number
  date: string
  roundNumber?: number
  teams: { home: { id?: string | number; name: string; logo?: string }; away: { id?: string | number; name: string; logo?: string } }
  goals: { home: number | null; away: number | null }
  status: { isLive?: boolean; isFinished?: boolean; elapsed?: number | null }
  venue?: { name?: string }
}

type HighlightItem = { matchId: string; video: { videoId: string; title: string; channelName: string } }

const dayFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: THAI_TIME_ZONE, weekday: "short", day: "numeric", month: "short" })
const timeFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: THAI_TIME_ZONE, hour: "2-digit", minute: "2-digit" })
const dateKeyFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: THAI_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" })

function matchHref(fixture: Fixture) {
  return `/matches?date=${dateKeyFormatter.format(new Date(fixture.date))}&match=${fixture.id}`
}

function relativeDay(value: string) {
  const key = dateKeyFormatter.format(new Date(value))
  const today = dateKeyFormatter.format(new Date())
  const tomorrow = dateKeyFormatter.format(new Date(Date.now() + 86400000))
  const yesterday = dateKeyFormatter.format(new Date(Date.now() - 86400000))
  if (key === today) return "วันนี้"
  if (key === tomorrow) return "พรุ่งนี้"
  if (key === yesterday) return "เมื่อวาน"
  return dayFormatter.format(new Date(value))
}

function countdown(value: string, now: number) {
  const diff = new Date(value).getTime() - now
  if (diff <= 0) return "ใกล้เริ่มแล้ว"
  const minutes = Math.floor(diff / 60000)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  if (days > 0) return `อีก ${days} วัน ${hours} ชม.`
  if (hours > 0) return `อีก ${hours} ชม. ${mins} นาที`
  return `อีก ${mins} นาที`
}

function Crest({ src, name, className }: { src?: string; name: string; className?: string }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full border border-border bg-card p-1.5", className)}>
      {src ? (
        <Image src={src} alt={name} width={64} height={64} className="h-full w-full object-contain" unoptimized={src.startsWith("http")} />
      ) : (
        <Shield className="h-1/2 w-1/2 text-muted-foreground" />
      )}
    </span>
  )
}

function SectionTitle({ title, href, cta = "ดูทั้งหมด" }: { title: string; href?: string; cta?: string }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-3">
      <h2 className="text-xl font-black md:text-2xl">{title}</h2>
      {href ? (
        <Link href={href} className="flex shrink-0 items-center gap-1 text-sm font-semibold text-primary hover:underline">
          {cta}
          <ChevronRight className="h-4 w-4" />
        </Link>
      ) : null}
    </div>
  )
}

function FeaturedMatch({ fixture, now, teamName, onChangeTeam }: { fixture: Fixture | null; now: number; teamName: string; onChangeTeam: () => void }) {
  if (!fixture) {
    return <div className="h-[290px] animate-pulse rounded-[20px] border border-border bg-card/70" />
  }
  const live = Boolean(fixture.status?.isLive)
  return (
    <div className="rounded-[20px] border border-border/70 bg-card/90 p-5 shadow-xl backdrop-blur-md md:p-6">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="flex min-w-0 items-center gap-1.5 font-semibold text-muted-foreground">
          <Heart className="h-3.5 w-3.5 shrink-0 fill-primary text-primary" />
          <span className="truncate">
            {teamName} · {live ? "กำลังแข่งตอนนี้" : "นัดถัดไป"}
          </span>
        </span>
        {live ? (
          <span className="flex items-center gap-1.5 rounded-full bg-red-500 px-2.5 py-1 font-bold text-white">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
            LIVE {fixture.status?.elapsed ? `${fixture.status.elapsed}'` : ""}
          </span>
        ) : (
          <span className="rounded-full bg-primary/10 px-2.5 py-1 font-bold text-primary">{countdown(fixture.date, now)}</span>
        )}
      </div>

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
        <div className="flex min-w-0 flex-col items-center text-center">
          <Crest src={fixture.teams.home.logo} name={fixture.teams.home.name} className="h-16 w-16 md:h-20 md:w-20" />
          <p className="mt-2 line-clamp-2 text-sm font-black md:text-base">{fixture.teams.home.name}</p>
        </div>
        <div className="text-center">
          {live ? (
            <p className="text-4xl font-black tabular-nums">
              {fixture.goals.home ?? 0} - {fixture.goals.away ?? 0}
            </p>
          ) : (
            <>
              <p className="text-3xl font-black tabular-nums md:text-4xl">{timeFormatter.format(new Date(fixture.date))}</p>
              <p className="mt-1 text-xs text-muted-foreground">{relativeDay(fixture.date)}</p>
            </>
          )}
        </div>
        <div className="flex min-w-0 flex-col items-center text-center">
          <Crest src={fixture.teams.away.logo} name={fixture.teams.away.name} className="h-16 w-16 md:h-20 md:w-20" />
          <p className="mt-2 line-clamp-2 text-sm font-black md:text-base">{fixture.teams.away.name}</p>
        </div>
      </div>

      {fixture.venue?.name && fixture.venue.name !== "สนามแข่งขัน" ? (
        <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <MapPin className="h-3.5 w-3.5" />
          {fixture.venue.name}
        </p>
      ) : null}

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button asChild variant="outline" className="h-10 rounded-[10px] bg-background/60">
          <Link href={matchHref(fixture)}>ดูแมตช์</Link>
        </Button>
        <Button asChild className="h-10 rounded-[10px]">
          <Link href={`/ai-prediction?match=${fixture.id}`} className="gap-1.5">
            <Brain className="h-4 w-4" />
            AI ทำนาย
          </Link>
        </Button>
      </div>
      <button type="button" onClick={onChangeTeam} className="mx-auto mt-3 block text-xs font-semibold text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
        เปลี่ยนทีมโปรด
      </button>
    </div>
  )
}

type TeamOption = { name: string; logo?: string }

function TeamPicker({
  teams,
  current,
  saving,
  isLoggedIn,
  onPick,
  onCancel,
}: {
  teams: TeamOption[]
  current: string
  saving: string
  isLoggedIn: boolean
  onPick: (name: string) => void
  onCancel?: () => void
}) {
  return (
    <div className="rounded-[20px] border border-border/70 bg-card/90 p-5 shadow-xl backdrop-blur-md md:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-base font-black">
            <Heart className="h-4 w-4 fill-primary text-primary" />
            เลือกทีมโปรดของคุณ
          </p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">เราจะโชว์นัดถัดไปและผลสดของทีมนี้ตรงนี้ทุกครั้งที่เข้าเว็บ</p>
        </div>
        {onCancel ? (
          <button type="button" onClick={onCancel} className="shrink-0 text-xs font-semibold text-muted-foreground hover:text-primary">
            ยกเลิก
          </button>
        ) : null}
      </div>
      {teams.length ? (
        <div className="mt-4 grid grid-cols-5 gap-2">
          {teams.map((team) => (
            <button
              key={team.name}
              type="button"
              title={team.name}
              aria-label={`เลือก ${team.name}`}
              disabled={Boolean(saving)}
              onClick={() => onPick(team.name)}
              className={cn(
                "flex aspect-square items-center justify-center rounded-[12px] border bg-background/70 p-2 transition hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md disabled:opacity-60",
                current === team.name ? "border-primary ring-2 ring-primary/30" : "border-border",
              )}
            >
              {saving === team.name ? (
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
              ) : team.logo ? (
                <Image src={team.logo} alt={team.name} width={40} height={40} className="h-full w-full object-contain" unoptimized={team.logo.startsWith("http")} />
              ) : (
                <span className="text-[10px] font-bold">{team.name.slice(0, 3).toUpperCase()}</span>
              )}
            </button>
          ))}
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-5 gap-2">
          {Array.from({ length: 20 }).map((_, index) => (
            <div key={index} className="aspect-square animate-pulse rounded-[12px] bg-muted" />
          ))}
        </div>
      )}
      <p className="mt-4 text-center text-[11px] text-muted-foreground">
        {isLoggedIn ? (
          "บันทึกในโปรไฟล์ของคุณ เปลี่ยนได้ทุกเมื่อ"
        ) : (
          <>
            จำไว้ในเครื่องนี้ ·{" "}
            <Link href="/login" className="font-semibold text-primary hover:underline">
              เข้าสู่ระบบ
            </Link>{" "}
            เพื่อใช้ได้ทุกเครื่อง
          </>
        )}
      </p>
    </div>
  )
}

// Guests see what following a team gives them, and log in to use it.
function GuestFavoriteCard({ teams }: { teams: TeamOption[] }) {
  const preview = teams.slice(0, 5)
  return (
    <div className="rounded-[20px] border border-border/70 bg-card/90 p-5 shadow-xl backdrop-blur-md md:p-6">
      <div className="relative">
        <div className="flex justify-center gap-2 opacity-40 blur-[2px]" aria-hidden>
          {(preview.length ? preview : Array.from({ length: 5 }).map(() => null)).map((team, index) =>
            team?.logo ? (
              <span key={team.name} className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-background p-2">
                <Image src={team.logo} alt="" width={32} height={32} className="h-full w-full object-contain" unoptimized={team.logo.startsWith("http")} />
              </span>
            ) : (
              <span key={index} className="h-12 w-12 rounded-full bg-muted" />
            ),
          )}
        </div>
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30">
            <Lock className="h-5 w-5" />
          </span>
        </span>
      </div>

      <p className="mt-4 text-center text-lg font-black">ติดตามทีมโปรดของคุณ</p>
      <p className="mt-1 text-center text-xs text-muted-foreground">เข้าสู่ระบบเพื่อปักหมุดทีมที่คุณเชียร์ไว้หน้าแรก</p>

      <ul className="mx-auto mt-4 max-w-xs space-y-2 text-sm">
        {["นัดถัดไปและผลสดของทีมคุณ ทุกครั้งที่เข้าเว็บ", "คอมมูนิตี้คัดโพสต์เรื่องทีมคุณขึ้นก่อน", "ใช้ได้ทุกเครื่อง ไม่ต้องตั้งค่าใหม่"].map((item) => (
          <li key={item} className="flex items-start gap-2">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span className="text-foreground/85">{item}</span>
          </li>
        ))}
      </ul>

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button asChild variant="outline" className="h-11 rounded-lg bg-background/60">
          <Link href="/register">สมัครฟรี</Link>
        </Button>
        <Button asChild className="h-11 rounded-lg">
          <Link href="/login?next=/">เข้าสู่ระบบ</Link>
        </Button>
      </div>
    </div>
  )
}

const LOCAL_FAVORITE_KEY = "footballai_favorite_team"

function normalizeTeam(value: string) {
  return value.trim().toLowerCase().replace(/[\s._-]+/g, " ")
}

// Profiles may hold a free-text team ("chelsea", "Man City"); match it loosely to a fixture team.
function resolveTeam(favorite: string, teams: TeamOption[]) {
  const wanted = normalizeTeam(favorite)
  if (!wanted) return null
  return (
    teams.find((team) => normalizeTeam(team.name) === wanted) ||
    teams.find((team) => normalizeTeam(team.name).includes(wanted) || wanted.includes(normalizeTeam(team.name))) ||
    null
  )
}

function MatchChip({ fixture }: { fixture: Fixture }) {
  const finished = Boolean(fixture.status?.isFinished)
  const live = Boolean(fixture.status?.isLive)
  const row = (side: "home" | "away") => {
    const team = fixture.teams[side]
    const goals = fixture.goals[side]
    const other = fixture.goals[side === "home" ? "away" : "home"]
    const lost = finished && goals != null && other != null && goals < other
    return (
      <div className="flex items-center gap-2">
        <Crest src={team.logo} name={team.name} className="h-6 w-6 border-0 bg-transparent p-0" />
        <span className={cn("min-w-0 flex-1 truncate text-sm font-semibold", lost && "text-muted-foreground")}>{team.name}</span>
        {finished || live ? <span className={cn("text-sm font-black tabular-nums", lost && "text-muted-foreground")}>{goals ?? 0}</span> : null}
      </div>
    )
  }
  return (
    <Link
      href={matchHref(fixture)}
      className="w-[210px] shrink-0 snap-start rounded-[14px] border border-border bg-card p-3 transition hover:border-primary/40 hover:shadow-md"
    >
      <div className="mb-2.5 flex items-center justify-between text-[11px]">
        <span className="text-muted-foreground">{relativeDay(fixture.date)}</span>
        {live ? (
          <span className="font-bold text-red-500">LIVE</span>
        ) : finished ? (
          <span className="rounded bg-muted px-1.5 py-0.5 font-semibold text-muted-foreground">จบ</span>
        ) : (
          <span className="font-bold text-primary">{timeFormatter.format(new Date(fixture.date))}</span>
        )}
      </div>
      <div className="space-y-1.5">
        {row("home")}
        {row("away")}
      </div>
    </Link>
  )
}

function HighlightTile({ item, fixture }: { item: HighlightItem; fixture?: Fixture }) {
  const title = fixture
    ? `${fixture.teams.home.name} ${fixture.goals.home ?? 0}-${fixture.goals.away ?? 0} ${fixture.teams.away.name}`
    : item.video.title
  return (
    <Link
      href={fixture ? matchHref(fixture) : `https://www.youtube.com/watch?v=${item.video.videoId}`}
      className="group w-[250px] shrink-0 snap-start sm:w-auto"
    >
      <div className="relative aspect-video overflow-hidden rounded-[12px] bg-black">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`https://i.ytimg.com/vi/${item.video.videoId}/mqdefault.jpg`}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover opacity-90 transition duration-300 group-hover:scale-105 group-hover:opacity-100"
        />
        <span className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
        <span className="absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-red-600 text-white shadow-lg transition group-hover:scale-110">
          <Play className="ml-0.5 h-5 w-5 fill-current" />
        </span>
      </div>
      <p className="mt-2 line-clamp-1 text-sm font-bold transition-colors group-hover:text-primary">{title}</p>
      <p className="text-xs text-muted-foreground">ไฮไลต์จาก {item.video.channelName}</p>
    </Link>
  )
}

export default function Home() {
  const { isLoggedIn, user, token } = useAuthSession()
  const [localFavorite, setLocalFavorite] = useState("")
  const [picking, setPicking] = useState(false)
  const [savingTeam, setSavingTeam] = useState("")
  useEffect(() => setLocalFavorite(window.localStorage.getItem(LOCAL_FAVORITE_KEY) || ""), [])
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000)
    return () => window.clearInterval(timer)
  }, [])

  const { data: seasonData } = useSWR<{ data: Fixture[] }>("/api/football/fixtures?type=all&limit=380", fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 300000,
  })
  const { data: liveData } = useSWR<{ data: Fixture[] }>("/api/football/fixtures?type=live", fetcher, { refreshInterval: 60000 })
  const { data: scorersData } = useSWR("/api/football/topscorers", fetcher, { revalidateOnFocus: false })
  const { data: highlightData } = useSWR<{ data: HighlightItem[] }>("/api/football/highlights/recent", fetcher, { revalidateOnFocus: false })

  const fixtures = useMemo(() => (Array.isArray(seasonData?.data) ? seasonData.data : []), [seasonData])
  const fixturesById = useMemo(() => new Map(fixtures.map((fixture) => [String(fixture.id), fixture])), [fixtures])
  const liveMatches = Array.isArray(liveData?.data) ? liveData.data : []

  const { recent, upcoming } = useMemo(() => {
    const byDate = [...fixtures].sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime())
    // A provider outage can leave played games marked upcoming; ignore kick-offs older than 3 h.
    const cutoff = Date.now() - 3 * 60 * 60 * 1000
    return {
      recent: byDate.filter((fixture) => fixture.status?.isFinished).slice(-4),
      upcoming: byDate.filter((fixture) => !fixture.status?.isFinished && new Date(fixture.date).getTime() >= cutoff).slice(0, 8),
    }
  }, [fixtures])

  const teams = useMemo(() => {
    const map = new Map<string, TeamOption>()
    for (const fixture of fixtures) {
      for (const side of [fixture.teams.home, fixture.teams.away]) if (!map.has(side.name)) map.set(side.name, { name: side.name, logo: side.logo })
    }
    return Array.from(map.values()).sort((left, right) => left.name.localeCompare(right.name))
  }, [fixtures])
  // Following a team is a member feature; guests get the login card instead.
  const favoriteTeam = isLoggedIn ? resolveTeam(user?.favoriteTeam || localFavorite, teams) : null
  const favoriteFixture = useMemo(() => {
    if (!favoriteTeam) return null
    const plays = (fixture: Fixture) => fixture.teams.home.name === favoriteTeam.name || fixture.teams.away.name === favoriteTeam.name
    return liveMatches.find(plays) || upcoming.find(plays) || fixtures
      .filter((fixture) => plays(fixture) && !fixture.status?.isFinished && new Date(fixture.date).getTime() >= Date.now() - 3 * 3600000)
      .sort((left, right) => new Date(left.date).getTime() - new Date(right.date).getTime())[0] || null
  }, [favoriteTeam, fixtures, liveMatches, upcoming])

  const pickTeam = async (name: string) => {
    setSavingTeam(name)
    window.localStorage.setItem(LOCAL_FAVORITE_KEY, name)
    setLocalFavorite(name)
    if (token) {
      try {
        const response = await fetchJson<{ user?: AuthUser; data?: { user?: AuthUser } }>("/auth/me", {
          method: "PATCH",
          body: JSON.stringify({ favoriteTeam: name }),
        })
        const session = getAuthSession()
        const updated = response?.user || response?.data?.user
        if (session) saveAuthSession({ ...session, user: { ...session.user, ...(updated || {}), favoriteTeam: name } })
      } catch (error) {
        console.error("Saving favourite team failed", error)
      }
    }
    setSavingTeam("")
    setPicking(false)
  }
  const strip = [...recent, ...upcoming]
  const highlights = Array.isArray(highlightData?.data) ? highlightData.data : []
  const scorers: Array<{ id: string; name: string; nameTh?: string; teamName: string; teamNameThai?: string; teamLogo?: string; goals: number }> = (scorersData?.players || []).slice(0, 5)
  const logoByTeam = useMemo(() => {
    const map = new Map<string, string>()
    for (const fixture of fixtures) {
      if (fixture.teams.home.logo) map.set(fixture.teams.home.name, fixture.teams.home.logo)
      if (fixture.teams.away.logo) map.set(fixture.teams.away.name, fixture.teams.away.logo)
    }
    return map
  }, [fixtures])

  const shortcuts = [
    { href: "/ai-prediction", title: "ทายผลด้วย AI", body: "โอกาสชนะและสกอร์ที่คาด", icon: Brain },
    { href: "/worldcup-2026", title: "ฟุตบอลโลก 2026", body: "โปรแกรม ข่าว และทำนายผล", icon: Globe2 },
    { href: "/community", title: "คอมมูนิตี้", body: "คุยบอลกับแฟน ๆ", icon: MessagesSquare },
    { href: "/standings", title: "ตารางคะแนน", body: "อันดับและฟอร์มทุกทีม", icon: Trophy },
  ]

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <section className="relative overflow-hidden">
        <HeroBackground />
        <div className="container relative z-10 mx-auto max-w-[1320px] px-4 py-10 sm:px-6 md:py-14 xl:px-8">
          <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_400px] xl:gap-14">
            <div className="min-w-0 space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3.5 py-1.5 text-xs font-semibold text-primary backdrop-blur-sm">
                <span className="h-2 w-2 animate-pulse rounded-full bg-primary" />
                {PREMIER_LEAGUE_DATA_SEASON.marketingLabel}
              </div>
              <h1 className="text-4xl font-display leading-[1.2] text-foreground md:text-5xl xl:text-6xl">
                ฟุตบอลหนึ่งเกม
                <br />
                <span className="text-primary">มีอะไรมากกว่าแค่สกอร์</span>
              </h1>
              <p className="max-w-lg text-base leading-7 text-muted-foreground md:text-lg">
                ผลบอล ไฮไลต์ ไลน์อัพ และ AI ทำนายผลพรีเมียร์ลีก รวมไว้ในที่เดียว
              </p>
              <div className="flex flex-wrap gap-3">
                <Button asChild size="lg" className="h-11 rounded-lg px-5 shadow-lg shadow-primary/20">
                  <Link href="/ai-prediction" className="gap-2">
                    <Brain className="h-4 w-4" />
                    ทำนายผลด้วย AI
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="h-11 rounded-lg bg-background/50 px-5 backdrop-blur-sm">
                  <Link href="/matches" className="gap-2">
                    <Play className="h-4 w-4" />
                    ดูโปรแกรมแข่ง
                  </Link>
                </Button>
              </div>
              <div className="grid max-w-md grid-cols-3 gap-4 border-t border-border/50 pt-5">
                <div>
                  <p className="text-2xl font-display text-primary">50%+</p>
                  <p className="text-xs leading-4 text-muted-foreground">ทายถูก (ทดสอบ 760 นัด)</p>
                </div>
                <div>
                  <p className="text-2xl font-display text-primary">{fixtures.filter((fixture) => fixture.status?.isFinished).length || "-"}</p>
                  <p className="text-xs leading-4 text-muted-foreground">นัดที่แข่งแล้ว</p>
                </div>
                <div>
                  <p className="text-2xl font-display text-primary">{highlights.length ? `${highlights.length}+` : "-"}</p>
                  <p className="text-xs leading-4 text-muted-foreground">คลิปไฮไลต์</p>
                </div>
              </div>
            </div>

            {!fixtures.length ? (
              <div className="h-[320px] animate-pulse rounded-[20px] border border-border bg-card/70" />
            ) : !isLoggedIn ? (
              <GuestFavoriteCard teams={teams} />
            ) : favoriteTeam && !picking ? (
              favoriteFixture ? (
                <FeaturedMatch fixture={favoriteFixture} now={now} teamName={favoriteTeam.name} onChangeTeam={() => setPicking(true)} />
              ) : (
                <div className="rounded-[20px] border border-border/70 bg-card/90 p-6 text-center shadow-xl backdrop-blur-md">
                  <Crest src={favoriteTeam.logo} name={favoriteTeam.name} className="mx-auto h-16 w-16" />
                  <p className="mt-3 font-black">{favoriteTeam.name}</p>
                  <p className="mt-1 text-sm text-muted-foreground">ยังไม่มีโปรแกรมนัดถัดไปในฤดูกาลนี้</p>
                  <button type="button" onClick={() => setPicking(true)} className="mt-4 text-xs font-semibold text-primary hover:underline">
                    เปลี่ยนทีมโปรด
                  </button>
                </div>
              )
            ) : (
              <TeamPicker
                teams={teams}
                current={favoriteTeam?.name || ""}
                saving={savingTeam}
                isLoggedIn={isLoggedIn}
                onPick={pickTeam}
                onCancel={favoriteTeam ? () => setPicking(false) : undefined}
              />
            )}
          </div>
        </div>
      </section>

      <main className="container mx-auto max-w-[1320px] space-y-12 px-4 py-10 sm:px-6 md:py-12 xl:px-8">
        <section>
          <SectionTitle title="ผลล่าสุดและโปรแกรมถัดไป" href="/matches" />
          <div className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:thin] sm:-mx-0 sm:px-0">
            {strip.length
              ? strip.map((fixture) => <MatchChip key={fixture.id} fixture={fixture} />)
              : Array.from({ length: 5 }).map((_, index) => <div key={index} className="h-[104px] w-[210px] shrink-0 animate-pulse rounded-[14px] bg-muted" />)}
          </div>
        </section>

        {highlights.length > 0 ? (
          <section>
            <SectionTitle title="ไฮไลต์ล่าสุด" href="/matches" cta="ดูทุกแมตช์" />
            <div className="-mx-4 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4">
              {highlights.slice(0, 4).map((item) => (
                <HighlightTile key={item.video.videoId} item={item} fixture={fixturesById.get(item.matchId)} />
              ))}
            </div>
          </section>
        ) : null}

        <section className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="min-w-0">
            <SectionTitle title="ข่าวล่าสุด" href="/news" />
            <NewsFeed />
          </div>
          <div className="space-y-8">
            <div>
              <SectionTitle title="ตารางคะแนน" href="/standings" />
              <CompactStandings href="/standings" seasonLabel={PREMIER_LEAGUE_DATA_SEASON.labelShort} title="Premier League" />
            </div>
            {scorers.length > 0 ? (
              <div>
                <SectionTitle title="ดาวซัลโว" href="/players" />
                <ol className="divide-y divide-border rounded-[14px] border border-border bg-card">
                  {scorers.map((player, index) => (
                    <li key={player.id || player.name} className="flex items-center gap-3 px-4 py-3">
                      <span className={cn("w-5 text-center text-sm font-black", index === 0 ? "text-primary" : "text-muted-foreground")}>{index + 1}</span>
                      <Crest src={player.teamLogo || logoByTeam.get(player.teamName)} name={player.teamName} className="h-8 w-8" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold">{player.nameTh || player.name}</p>
                        <p className="truncate text-xs text-muted-foreground">{player.teamNameThai || player.teamName}</p>
                      </div>
                      <span className="text-lg font-black tabular-nums">{player.goals}</span>
                      <span className="text-xs text-muted-foreground">ประตู</span>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>
        </section>

        <section>
          <SectionTitle title="ไปต่อที่ไหนดี" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {shortcuts.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="group flex items-center gap-3 rounded-[14px] border border-border bg-card p-4 transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-primary/10 text-primary">
                  <item.icon className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold transition-colors group-hover:text-primary">{item.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{item.body}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>

        {!isLoggedIn ? (
          <section className="rounded-[20px] border border-primary/20 bg-primary/5 px-6 py-8 text-center md:py-10">
            <h2 className="text-2xl font-display md:text-3xl">สมัครฟรี เพื่อใช้ AI ทำนายผลเต็มรูปแบบ</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground md:text-base">เก็บประวัติการทาย ร่วมคอมมูนิตี้ และดูผลวิเคราะห์ก่อนเกมได้ทุกสัปดาห์</p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <Button asChild size="lg" className="h-11 rounded-lg px-7">
                <Link href="/register">สมัครสมาชิกฟรี</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="h-11 rounded-lg bg-transparent px-7">
                <Link href="/login">เข้าสู่ระบบ</Link>
              </Button>
            </div>
          </section>
        ) : null}
      </main>

      <Footer />
    </div>
  )
}
