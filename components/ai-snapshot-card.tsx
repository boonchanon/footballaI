"use client"

import useSWR from "swr"
import { Eye, Loader2, RefreshCw, Sparkles } from "lucide-react"

import { cn } from "@/lib/utils"

export type SnapshotStory = { headline: string; summary: string; points: string[]; watch: string }
export type SnapshotResponse<TFacts = unknown> = {
  facts: TFacts
  story: SnapshotStory
  source: "ai" | "template"
  generatedAt: string
  error?: string
}

const fetcher = async (url: string) => {
  const response = await fetch(url)
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.error || "โหลดไม่สำเร็จ")
  return data
}

const timeFormatter = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

export function useAiSnapshot<TFacts>(url: string | null) {
  return useSWR<SnapshotResponse<TFacts>>(url, fetcher, { revalidateOnFocus: false, shouldRetryOnError: false, dedupingInterval: 5 * 60 * 1000 })
}

// AI write-up built only from the facts the server computed (see lib/server/ai-snapshot.ts).
export function AiStoryCard({ url, title = "AI สรุปให้", className }: { url: string; title?: string; className?: string }) {
  const { data, error, isLoading, mutate } = useAiSnapshot(url)

  return (
    <section className={cn("relative overflow-hidden rounded-[16px] border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card p-4 sm:p-5", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-black text-primary">
          <Sparkles className="h-3.5 w-3.5" />
          {title}
        </span>
        {data ? (
          <span className="text-[11px] text-muted-foreground">
            {data.source === "ai" ? "AI เขียนจากสถิติจริง" : "สรุปอัตโนมัติจากสถิติ"} · {timeFormatter.format(new Date(data.generatedAt))}
          </span>
        ) : null}
      </div>

      {isLoading ? (
        <div className="mt-4 space-y-2.5">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            AI กำลังอ่านสถิติและเขียนสรุป... (ครั้งแรกใช้เวลาราว 15 วินาที)
          </p>
          <div className="h-5 w-3/4 animate-pulse rounded bg-muted" />
          <div className="h-4 w-full animate-pulse rounded bg-muted" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
        </div>
      ) : error || !data?.story ? (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-[12px] border border-dashed border-border bg-card/70 px-4 py-3 text-sm text-muted-foreground">
          <span>ยังสรุปไม่ได้ตอนนี้</span>
          <button type="button" onClick={() => void mutate()} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
            <RefreshCw className="h-3.5 w-3.5" />
            ลองใหม่
          </button>
        </div>
      ) : (
        <>
          <h3 className="mt-3 text-lg font-black leading-snug text-foreground">{data.story.headline}</h3>
          <p className="mt-2 text-sm leading-7 text-foreground/85">{data.story.summary}</p>
          {data.story.points.length ? (
            <ul className="mt-3 space-y-1.5">
              {data.story.points.map((point) => (
                <li key={point} className="flex gap-2 text-sm leading-6 text-muted-foreground">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {data.story.watch ? (
            <div className="mt-3 flex gap-2 rounded-[12px] border border-border bg-background/70 px-3 py-2.5 text-sm">
              <Eye className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>
                <span className="font-bold text-foreground">น่าจับตา: </span>
                <span className="text-muted-foreground">{data.story.watch}</span>
              </span>
            </div>
          ) : null}
          <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
            ใช้เฉพาะข้อมูลในระบบ: ผลการแข่งขัน ตารางคะแนน และดาวซัลโว — ถ้า AI ใส่ตัวเลขที่ไม่มีในข้อมูล ระบบจะไม่ใช้คำตอบนั้น
          </p>
        </>
      )}
    </section>
  )
}
