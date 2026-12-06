"use client"

import Link from "next/link"
import { Brain, Flame, MessagesSquare, Snowflake, Sparkles, Trophy } from "lucide-react"

import { AiStoryCard, useAiSnapshot } from "@/components/ai-snapshot-card"
import { Footer } from "@/components/footer"
import { Navigation } from "@/components/navigation"
import { cn } from "@/lib/utils"

type LeagueFacts = {
  table: Array<{ position: number; team: string; played: number; points: number; goalDifference: number }>
  leader: { team: string; points: number } | null
  gapTopTwo: number | null
  bestForm: Array<{ team: string; form: string; last5Points: number }>
  worstForm: Array<{ team: string; form: string; last5Points: number }>
  topScorers: Array<{ name: string; team: string; goals: number }>
  recentResults: Array<{ date: string; match: string }>
  upcoming: Array<{
    id: string
    match: string
    kickoff: string
    homePosition: number | null
    awayPosition: number | null
  }>
}

const SNAPSHOT_URL = "/api/football/ai-snapshot"

function FormDots({ form }: { form: string }) {
  return (
    <span className="flex gap-1">
      {/* The API lists newest first; show oldest → newest like the match page. */}
      {form.split("").reverse().map((result, index) => (
        <span
          key={index}
          className={cn(
            "flex h-5 w-5 items-center justify-center rounded text-[10px] font-black text-white",
            result === "W" ? "bg-green-600" : result === "D" ? "bg-yellow-500" : "bg-red-600",
          )}
        >
          {result === "W" ? "ช" : result === "D" ? "ส" : "พ"}
        </span>
      ))}
    </span>
  )
}

function Panel({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-[16px] border border-border bg-card p-4">
      <h2 className="flex items-center gap-2 text-base font-black">
        {icon}
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  )
}

export default function AiFootballLivePage() {
  // Same URL as the story card, so SWR shares one request for the facts and the write-up.
  const { data } = useAiSnapshot<LeagueFacts>(SNAPSHOT_URL)
  const facts = data?.facts

  return (
    <div className="min-h-screen bg-background">
      <Navigation />
      <main className="container mx-auto max-w-6xl space-y-5 px-4 py-8 md:py-10">
        <header>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-primary">
            <Sparkles className="h-4 w-4" />
            AI Snapshot · พรีเมียร์ลีก
          </p>
          <h1 className="mt-1 text-3xl font-black md:text-4xl">สรุปลีกสัปดาห์นี้</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            ตัวเลขทุกตัวมาจากผลการแข่งขันและตารางคะแนนจริงในระบบ AI ทำหน้าที่เล่าเป็นภาษาไทยให้อ่านง่ายเท่านั้น
          </p>
        </header>

        <AiStoryCard url={SNAPSHOT_URL} title="AI สรุปภาพรวมลีก" />

        {facts ? (
          <>
            <div className="grid gap-4 md:grid-cols-3">
              <Panel title="ฟอร์มร้อนแรง (5 นัดหลัง)" icon={<Flame className="h-4 w-4 text-orange-500" />}>
                <ul className="space-y-2.5">
                  {facts.bestForm.map((team) => (
                    <li key={team.team} className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate font-semibold">{team.team}</span>
                      <span className="flex items-center gap-2">
                        <FormDots form={team.form} />
                        <span className="w-12 text-right text-xs font-bold text-primary">{team.last5Points} แต้ม</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel title="ฟอร์มตก (5 นัดหลัง)" icon={<Snowflake className="h-4 w-4 text-sky-500" />}>
                <ul className="space-y-2.5">
                  {facts.worstForm.map((team) => (
                    <li key={team.team} className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate font-semibold">{team.team}</span>
                      <span className="flex items-center gap-2">
                        <FormDots form={team.form} />
                        <span className="w-12 text-right text-xs font-bold text-muted-foreground">{team.last5Points} แต้ม</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel title="ดาวซัลโว" icon={<Trophy className="h-4 w-4 text-yellow-500" />}>
                <ol className="space-y-2.5">
                  {facts.topScorers.map((player, index) => (
                    <li key={player.name} className="flex items-center gap-2 text-sm">
                      <span className="w-4 text-xs font-bold text-muted-foreground">{index + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{player.name}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">{player.team}</span>
                      </span>
                      <span className="text-base font-black text-primary">{player.goals}</span>
                    </li>
                  ))}
                </ol>
              </Panel>
            </div>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <Panel title="นัดถัดไป" icon={<Brain className="h-4 w-4 text-primary" />}>
                <ul className="divide-y divide-border">
                  {facts.upcoming.map((fixture) => {
                    const [home, away] = fixture.match.split(" vs ")
                    return (
                      <li key={fixture.id} className="py-3 first:pt-0 last:pb-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="min-w-0 truncate text-sm font-bold">
                            {home} <span className="text-xs text-muted-foreground">({fixture.homePosition ?? "-"})</span> vs {away}{" "}
                            <span className="text-xs text-muted-foreground">({fixture.awayPosition ?? "-"})</span>
                          </p>
                          <span className="shrink-0 text-[11px] text-muted-foreground">{fixture.kickoff}</span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                          <span>อันดับในวงเล็บคืออันดับในตารางตอนนี้</span>
                          <span className="flex shrink-0 gap-3">
                            <Link href={`/ai-prediction?match=${fixture.id}`} className="font-semibold text-primary hover:underline">
                              🔒 ดูผลทำนาย
                            </Link>
                            <Link href={`/community/matches/${fixture.id}`} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                              <MessagesSquare className="h-3 w-3" />
                              ห้องคุย
                            </Link>
                          </span>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </Panel>

              <Panel title="ผลล่าสุด 7 วัน" icon={<Sparkles className="h-4 w-4 text-primary" />}>
                {facts.recentResults.length ? (
                  <ul className="space-y-2">
                    {facts.recentResults.map((result) => (
                      <li key={`${result.date}-${result.match}`} className="flex items-center justify-between gap-2 text-sm">
                        <span className="min-w-0 truncate font-semibold">{result.match}</span>
                        <span className="shrink-0 text-[11px] text-muted-foreground">{result.date}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">ไม่มีนัดที่จบใน 7 วันที่ผ่านมา</p>
                )}
                <Link href="/standings" className="mt-4 inline-block text-xs font-semibold text-primary hover:underline">
                  ดูตารางคะแนนเต็ม →
                </Link>
              </Panel>
            </div>
          </>
        ) : null}
      </main>
      <Footer />
    </div>
  )
}
