"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import useSWR from "swr"
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Crosshair,
  Footprints,
  Hand,
  Sparkles,
  Star,
  Target,
  Trophy,
  Users,
  Zap,
} from "lucide-react"

import { Footer } from "@/components/footer"
import { Navigation } from "@/components/navigation"
import { PREMIER_LEAGUE_DATA_SEASON } from "@/lib/season"
import { cn } from "@/lib/utils"

const fetcher = (url: string) => fetch(url).then((res) => res.json())

type PlayerStat = {
  id: string
  name: string
  photo: string
  team: string
  teamLogo: string
  position: string
  appearances: number
  value: number
  nameTh?: string
  teamTh?: string
}

type TeamCleanSheet = {
  rank: number
  teamName: string
  teamNameThai?: string
  teamLogo: string
  cleanSheets: number
  played?: number
  conceded?: number
}

type Group = "all" | "attack" | "defence" | "other"

type Category = {
  key: string
  title: string
  unit: string
  hint: string
  group: Exclude<Group, "all">
  icon: React.ElementType
  decimals?: boolean
}

const CATEGORIES: Category[] = [
  { key: "goals", title: "ดาวซัลโว", unit: "ประตู", hint: "ยิงประตูมากที่สุด", group: "attack", icon: Trophy },
  { key: "assists", title: "แอสซิสต์", unit: "แอสซิสต์", hint: "จ่ายให้เพื่อนยิงมากที่สุด", group: "attack", icon: Target },
  { key: "contributions", title: "มีส่วนร่วมกับประตู", unit: "ครั้ง", hint: "ประตู + แอสซิสต์", group: "attack", icon: Zap },
  { key: "shots", title: "ยิงมากที่สุด", unit: "ครั้ง", hint: "จำนวนการยิงทั้งหมด", group: "attack", icon: Crosshair },
  { key: "keyPasses", title: "คีย์พาส", unit: "ครั้ง", hint: "บอลที่จ่ายจนเพื่อนได้ยิง", group: "attack", icon: Sparkles },
  { key: "penalties", title: "ยิงจุดโทษเข้า", unit: "ลูก", hint: "จุดโทษที่ยิงเข้า", group: "attack", icon: CircleDot },
  { key: "rating", title: "เรตติ้งเฉลี่ย", unit: "คะแนน", hint: "เฉพาะคนที่ลงสนามเป็นประจำ", group: "other", icon: Star, decimals: true },
  { key: "tackles", title: "แท็กเกิล", unit: "ครั้ง", hint: "เข้าสกัดบอลมากที่สุด", group: "defence", icon: Footprints },
  { key: "saves", title: "เซฟ", unit: "ครั้ง", hint: "ผู้รักษาประตูที่เซฟเยอะที่สุด", group: "defence", icon: Hand },
  { key: "appearances", title: "ลงสนาม", unit: "นัด", hint: "ตัวหลักของทีม", group: "other", icon: Users },
  { key: "yellowCards", title: "ใบเหลือง", unit: "ใบ", hint: "ต้องระวังโดนแบน", group: "other", icon: AlertTriangle },
]

const GROUPS: Array<{ id: Group; label: string }> = [
  { id: "all", label: "ทั้งหมด" },
  { id: "attack", label: "เกมรุก" },
  { id: "defence", label: "เกมรับ" },
  { id: "other", label: "ภาพรวม · วินัย" },
]

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase()
}

function PlayerPhoto({ src, name, className }: { src: string; name: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className={cn("relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted font-bold text-primary", className)}>
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={name} loading="lazy" className="h-full w-full object-cover object-top" onError={() => setFailed(true)} />
      ) : (
        <span className="text-[0.8em]">{initials(name)}</span>
      )}
    </span>
  )
}

function Crest({ src, name, className }: { src: string; name: string; className?: string }) {
  if (!src) return null
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={name} loading="lazy" className={cn("shrink-0 object-contain", className)} />
}

const formatValue = (value: number, decimals?: boolean) => (decimals ? value.toFixed(2) : String(value))

function CardShell({ title, hint, children }: { icon?: React.ElementType; title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col rounded-[16px] border border-border/70 bg-card">
      <header className="flex items-baseline justify-between gap-3 px-5 pt-5">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <span className="truncate text-[11px] text-muted-foreground">{hint}</span>
      </header>
      {children}
    </section>
  )
}

function LeaderBlock({
  href,
  value,
  unit,
  name,
  sub,
  media,
}: {
  href?: string
  value: string
  unit: string
  name: string
  sub: React.ReactNode
  media: React.ReactNode
}) {
  const body = (
    <div className="flex items-center gap-4 px-5 pb-4 pt-4">
      {media}
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold leading-tight text-foreground group-hover:text-primary">{name}</p>
        <p className="mt-1 flex items-center gap-1.5 truncate text-xs text-muted-foreground">{sub}</p>
      </div>
      <div className="text-right">
        <p className="font-score text-4xl font-semibold leading-none tabular-nums text-primary">{value}</p>
        <p className="mt-1 text-[10px] text-muted-foreground">{unit}</p>
      </div>
    </div>
  )
  return href ? (
    <Link href={href} className="group block">
      {body}
    </Link>
  ) : (
    body
  )
}

function RankRow({
  rank,
  href,
  media,
  name,
  sub,
  value,
}: {
  rank: number
  href?: string
  media: React.ReactNode
  name: string
  sub: React.ReactNode
  value: string
  ratio?: number
}) {
  const content = (
    <>
      <span className="w-4 shrink-0 text-xs tabular-nums text-muted-foreground">{rank}</span>
      {media}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-foreground">{name}</span>
        <span className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">{sub}</span>
      </span>
      <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">{value}</span>
    </>
  )
  const className = "flex items-center gap-3 px-5 py-2.5"
  return href ? (
    <Link href={href} className={cn(className, "transition-colors hover:bg-muted/40")}>
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  )
}

function ExpandButton({ expanded, total, onToggle }: { expanded: boolean; total: number; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="mt-auto inline-flex items-center justify-center gap-1 border-t border-border/60 py-3 text-xs text-muted-foreground transition-colors hover:text-primary"
    >
      {expanded ? "ย่อ" : `ดูทั้ง ${total} อันดับ`}
      {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
    </button>
  )
}

function LeaderboardCard({ category, players }: { category: Category; players: PlayerStat[] }) {
  const [expanded, setExpanded] = useState(false)
  const [leader, ...rest] = players
  if (!leader) return null
  const visible = expanded ? rest : rest.slice(0, 4)

  return (
    <CardShell title={category.title} hint={category.hint}>
      <LeaderBlock
        href={`/players/${leader.id}`}
        value={formatValue(leader.value, category.decimals)}
        unit={category.unit}
        name={leader.nameTh || leader.name}
        sub={
          <>
            <Crest src={leader.teamLogo} name={leader.team} className="h-3.5 w-3.5" />
            <span className="truncate">{leader.teamTh || leader.team}</span>
          </>
        }
        media={<PlayerPhoto src={leader.photo} name={leader.name} className="h-14 w-14 text-sm" />}
      />
      <ol className="border-t border-border/60 py-1">
        {visible.map((player, index) => (
          <li key={player.id}>
            <RankRow
              rank={index + 2}
              href={`/players/${player.id}`}
              media={<PlayerPhoto src={player.photo} name={player.name} className="h-7 w-7 text-[10px]" />}
              name={player.nameTh || player.name}
              sub={<span className="truncate">{player.teamTh || player.team}</span>}
              value={formatValue(player.value, category.decimals)}
            />
          </li>
        ))}
      </ol>
      {rest.length > 4 ? <ExpandButton expanded={expanded} total={players.length} onToggle={() => setExpanded((value) => !value)} /> : null}
    </CardShell>
  )
}

function CleanSheetCard({ teams }: { teams: TeamCleanSheet[] }) {
  const [expanded, setExpanded] = useState(false)
  const [leader, ...rest] = teams
  if (!leader) return null
  const visible = expanded ? rest : rest.slice(0, 4)

  return (
    <CardShell title="คลีนชีต (ทีม)" hint="นัดที่ไม่เสียประตู">
      <LeaderBlock
        value={String(leader.cleanSheets)}
        unit="นัด"
        name={leader.teamNameThai || leader.teamName}
        sub={leader.played ? <span>จาก {leader.played} นัด · เสีย {leader.conceded} ประตู</span> : null}
        media={
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-muted p-2.5">
            <Crest src={leader.teamLogo} name={leader.teamName} className="h-full w-full" />
          </span>
        }
      />
      <ol className="border-t border-border/60 py-1">
        {visible.map((team, index) => (
          <li key={team.teamName}>
            <RankRow
              rank={index + 2}
              media={<Crest src={team.teamLogo} name={team.teamName} className="h-7 w-7" />}
              name={team.teamNameThai || team.teamName}
              sub={team.played ? <span>{team.played} นัด · เสีย {team.conceded}</span> : null}
              value={String(team.cleanSheets)}
            />
          </li>
        ))}
      </ol>
      {rest.length > 4 ? <ExpandButton expanded={expanded} total={teams.length} onToggle={() => setExpanded((value) => !value)} /> : null}
    </CardShell>
  )
}

function SkeletonCard() {
  return (
    <div className="rounded-[16px] border border-border/70 bg-card p-5">
      <div className="h-3 w-24 animate-pulse rounded bg-muted" />
      <div className="mt-5 flex items-center gap-4">
        <div className="h-14 w-14 animate-pulse rounded-full bg-muted" />
        <div className="h-4 flex-1 animate-pulse rounded bg-muted" />
      </div>
      <div className="mt-5 space-y-3">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="h-6 animate-pulse rounded bg-muted/60" />
        ))}
      </div>
    </div>
  )
}

export default function PlayersPage() {
  const { data: statsData, isLoading: statsLoading } = useSWR("/api/football/player-stats", fetcher, { revalidateOnFocus: false })
  const { data: cleanData, isLoading: cleanLoading } = useSWR("/api/football/cleansheets", fetcher, { revalidateOnFocus: false })
  const [group, setGroup] = useState<Group>("all")

  const lists: Record<string, PlayerStat[]> = statsData?.data || {}
  const cleanSheetTeams: TeamCleanSheet[] = cleanData?.teams || []
  const isLoading = statsLoading || cleanLoading

  const categories = useMemo(
    () => CATEGORIES.filter((category) => (group === "all" || category.group === group) && (lists[category.key]?.length || 0) > 0),
    [group, lists],
  )
  const showCleanSheets = (group === "all" || group === "defence") && cleanSheetTeams.length > 0
  const hasData = categories.length > 0 || cleanSheetTeams.length > 0

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <main className="container mx-auto max-w-[1100px] px-4 py-10 sm:px-6 md:py-14">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs text-muted-foreground">พรีเมียร์ลีก · {PREMIER_LEAGUE_DATA_SEASON.labelLong}</p>
            <h1 className="mt-1 text-3xl font-display text-foreground md:text-4xl">สถิตินักเตะ</h1>
          </div>
          <nav className="flex gap-5 overflow-x-auto text-sm">
            {GROUPS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setGroup(item.id)}
                className={cn(
                  "shrink-0 border-b-2 pb-1 transition-colors",
                  group === item.id ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </header>

        <div className="mt-8">
        {isLoading ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <SkeletonCard key={index} />
            ))}
          </div>
        ) : !hasData ? (
          <p className="py-20 text-center text-sm text-muted-foreground">ยังโหลดสถิตินักเตะไม่ได้ ลองรีเฟรชอีกครั้งในอีกสักครู่</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {categories.map((category) => (
              <LeaderboardCard key={category.key} category={category} players={lists[category.key]} />
            ))}
            {showCleanSheets ? <CleanSheetCard teams={cleanSheetTeams} /> : null}
          </div>
        )}

        </div>

        <p className="mt-10 text-center text-[11px] text-muted-foreground">
          ข้อมูลจาก AllSportsAPI อัปเดตทุก 3 ชั่วโมง · คลีนชีตนับเป็นรายทีมจากผลการแข่งขัน · ชื่อภาษาไทยถอดเสียงโดย AI
        </p>
      </main>

      <Footer />
    </div>
  )
}
