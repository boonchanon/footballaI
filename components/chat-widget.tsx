"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react"
import { Bot, Coins, Loader2, LockOpen, MessageCircle, RotateCcw, SendHorizonal, Sparkles, Square, X } from "lucide-react"

import { requestLogin } from "@/components/login-prompt"
import { useAuthSession } from "@/hooks/use-auth-session"
import { cn } from "@/lib/utils"

// Floating football assistant on every page. Signed-in users only: the button opens the
// sign-up popup for visitors. Replies stream in from /api/chat.

// Sent by /api/chat when the question is about a fixture this user has not unlocked. It holds no
// prediction; pressing the button calls /api/ai-prediction/reveal, which checks access and spends the coin.
type UnlockOffer = { kind?: "upcoming" | "review"; fixtureId: string; home: string; away: string; kickoff: string; score?: string; coins: number }
type OfferState = "idle" | "busy" | "done" | "declined"
type Message = { role: "user" | "assistant"; content: string; error?: boolean; offer?: UnlockOffer; offerState?: OfferState; followUps?: string[] }

type RevealedPrediction = {
  predictedResult: string
  confidence: number | null
  homeWin: number | null
  draw: number | null
  awayWin: number | null
  ensemblePredictedScore: string
  topScores?: { score: string; probability: number | null }[]
}

function pct(value: number | null | undefined) {
  if (value == null) return "-"
  return `${Math.round(value <= 1 ? value * 100 : value)}%`
}

function actualOutcome(score: string) {
  const [home, away] = score.split("-").map(Number)
  if (!Number.isFinite(home) || !Number.isFinite(away)) return null
  return home > away ? "เจ้าบ้านชนะ" : home < away ? "ทีมเยือนชนะ" : "เสมอ"
}

function predictionMessage(offer: UnlockOffer, prediction: RevealedPrediction) {
  const top = (prediction.topScores || []).slice(0, 3).map((item) => `${item.score} (${pct(item.probability)})`).join(", ")
  if (offer.kind === "review" && offer.score) {
    const actual = actualOutcome(offer.score)
    const correct = actual === prediction.predictedResult
    const exact = prediction.ensemblePredictedScore.replace(/\s/g, "") === offer.score
    return [
      `ปลดล็อกแล้วครับ! **${offer.home} ${offer.score} ${offer.away}**`,
      "",
      `- AI ทายไว้: **${prediction.predictedResult}** สกอร์ ${prediction.ensemblePredictedScore || "-"}`,
      `- โอกาสที่ AI ให้: เจ้าบ้านชนะ ${pct(prediction.homeWin)} / เสมอ ${pct(prediction.draw)} / ทีมเยือนชนะ ${pct(prediction.awayWin)}`,
      `- ผลจริง: ${actual || "-"} ${offer.score} → ${correct ? "**AI ทายผลถูก** ✅" : "**AI ทายผลพลาด** ❌"}${exact ? " และทายสกอร์ตรงเป๊ะ!" : ""}`,
      "",
      "ถามต่อได้เลยว่าทำไมผลออกมาต่างหรือตรงกับที่ AI ทาย",
    ].join("\n")
  }
  return [
    `ปลดล็อกแล้วครับ! ผลทำนาย **${offer.home} vs ${offer.away}** (${offer.kickoff})`,
    "",
    `- AI ทาย: **${prediction.predictedResult}**${prediction.confidence != null ? ` ความมั่นใจ ${pct(prediction.confidence)}` : ""}`,
    `- โอกาส: เจ้าบ้านชนะ ${pct(prediction.homeWin)} / เสมอ ${pct(prediction.draw)} / ทีมเยือนชนะ ${pct(prediction.awayWin)}`,
    `- สกอร์ที่ AI ทาย: **${prediction.ensemblePredictedScore || "-"}**${top ? ` (ที่เป็นไปได้: ${top})` : ""}`,
    "",
    "เป็นความน่าจะเป็นจากสถิติ ไม่ใช่ผลที่แน่นอน ถามต่อได้เลยว่าทำไม AI ถึงทายแบบนี้",
  ].join("\n")
}

const SUGGESTIONS = [
  "ทีมที่ผมเชียร์นัดหน้าเจอใคร ฟอร์มเป็นไง",
  "คู่ที่ผมปลดล็อกไว้ AI ทายถูกไหม",
  "ทำไม AI ถึงทายคู่ที่ผมปลดล็อกแบบนั้น",
  "ตารางคะแนนตอนนี้เป็นยังไง",
  "ใครยิงประตูเยอะที่สุด",
]

const HIDDEN_PREFIXES = ["/admin", "/login", "/register", "/forgot-password", "/reset-password", "/verify-otp"]

// Site paths the bot mentions are shown as Thai page names, not raw "/matches".
const PAGE_LABELS: Record<string, string> = {
  "/matches": "โปรแกรมและผลบอล",
  "/standings": "ตารางคะแนน",
  "/stats": "สถิตินักเตะ",
  "/compare": "เปรียบเทียบทีม",
  "/news": "ข่าว",
  "/ai-prediction": "ผลทำนาย AI",
  "/payment": "เติมเหรียญ",
  "/community": "คอมมูนิตี้",
  "/worldcup-2026": "ฟุตบอลโลก 2026",
  "/profile": "โปรไฟล์",
  "/teams": "ทีม",
  "/players": "นักเตะ",
  "/games": "เกม",
}

function pageLabel(path: string) {
  return PAGE_LABELS[path] || PAGE_LABELS[`/${path.split("/")[1]}`] || path
}

// **bold** and site paths like /matches become formatting and links; everything else is text.
function renderInline(text: string) {
  const parts: ReactNode[] = []
  const pattern = /\*\*([^*]+)\*\*|(?<![\w/])(\/(?:matches|standings|stats|compare|news|ai-prediction|payment|community|worldcup-2026|profile|teams|players|games)(?:\/[\w-]+)?)/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text))) {
    if (match.index > last) parts.push(text.slice(last, match.index))
    if (match[1]) parts.push(<strong key={match.index}>{match[1]}</strong>)
    else parts.push(
      <Link key={match.index} href={match[2]} className="font-semibold text-primary underline-offset-2 hover:underline">
        {pageLabel(match[2])}
      </Link>,
    )
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

function MessageText({ text }: { text: string }) {
  const lines = text.replace(/\n{3,}/g, "\n\n").split("\n")
  return (
    <>
      {lines.map((line, index) => {
        const bullet = /^\s*[-*•]\s+/.test(line)
        const content = renderInline(line.replace(/^\s*[-*•]\s+/, "").replace(/^#+\s*/, ""))
        return (
          <Fragment key={index}>
            {bullet ? (
              <span className="flex gap-1.5">
                <span aria-hidden>•</span>
                <span>{content}</span>
              </span>
            ) : line.trim() ? (
              <span className="block">{content}</span>
            ) : (
              <span className="block h-2" />
            )}
          </Fragment>
        )
      })}
    </>
  )
}

export function ChatWidget() {
  const pathname = usePathname() || "/"
  const { token, user } = useAuthSession()
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState("")
  const [streaming, setStreaming] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const userId = user?.id || ""
  const storageKey = userId ? `footballai-chat:${userId}` : ""

  // Keep the conversation for this browser tab (and this account only).
  useEffect(() => {
    if (!storageKey) {
      setMessages([])
      return
    }
    try {
      setMessages(JSON.parse(sessionStorage.getItem(storageKey) || "[]"))
    } catch {
      setMessages([])
    }
  }, [storageKey])

  useEffect(() => {
    if (storageKey && !streaming) sessionStorage.setItem(storageKey, JSON.stringify(messages.slice(-30)))
  }, [messages, storageKey, streaming])

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: streaming ? "auto" : "smooth" })
  }, [messages, streaming, open])

  useEffect(() => {
    if (open) window.setTimeout(() => inputRef.current?.focus(), 150)
  }, [open])

  useEffect(() => {
    if (!token) setOpen(false)
  }, [token])

  if (HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return null

  function toggle() {
    if (!token) {
      requestLogin({
        title: "เข้าสู่ระบบเพื่อคุยกับผู้ช่วย AI",
        description: "ถามผลบอล ตารางคะแนน สถิติ และข่าวพรีเมียร์ลีกได้ทันที",
      })
      return
    }
    setOpen((value) => !value)
  }

  async function send(text: string) {
    const question = text.trim()
    if (!question || streaming || !token) return
    const history = [...messages.filter((message) => !message.error), { role: "user" as const, content: question }]
    setMessages([...messages, { role: "user", content: question }, { role: "assistant", content: "" }])
    setDraft("")
    if (inputRef.current) inputRef.current.style.height = "auto"
    setStreaming(true)
    const controller = new AbortController()
    abortRef.current = controller

    const update = (content: string, error = false) =>
      setMessages((current) => [...current.slice(0, -1), { role: "assistant", content, error }])

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          messages: history.slice(-8).map(({ role, content }) => ({ role, content })),
          // Fixtures turned down with "ไว้ก่อน", so the button is not offered for them again.
          declined: messages.flatMap((message) => (message.offer && message.offerState === "declined" ? [message.offer.fixtureId] : [])),
        }),
        signal: controller.signal,
      })
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => null)
        update(data?.error || data?.message || "ขอโทษครับ ส่งคำถามไม่สำเร็จ ลองใหม่อีกครั้ง", true)
        return
      }
      let offer: UnlockOffer | null = null
      try {
        const header = response.headers.get("X-Chat-Offer")
        offer = header ? (JSON.parse(decodeURIComponent(header)) as UnlockOffer) : null
      } catch {
        offer = null
      }
      let followUps: string[] = []
      try {
        const header = response.headers.get("X-Chat-Followups")
        const parsed = header ? JSON.parse(decodeURIComponent(header)) : []
        followUps = Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string").slice(0, 3) : []
      } catch {
        followUps = []
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let answer = ""
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        answer += decoder.decode(value, { stream: true })
        update(answer)
      }
      // The button appears once the reply has finished.
      if (answer && (offer || followUps.length)) {
        setMessages((current) => [
          ...current.slice(0, -1),
          { role: "assistant", content: answer, ...(offer ? { offer, offerState: "idle" as const } : {}), ...(followUps.length ? { followUps } : {}) },
        ])
      }
    } catch (error) {
      if ((error as Error)?.name === "AbortError") {
        setMessages((current) => {
          const last = current[current.length - 1]
          return last?.content ? current : [...current.slice(0, -1), { role: "assistant", content: "(หยุดการตอบแล้ว)", error: true }]
        })
      } else {
        update("เชื่อมต่อไม่สำเร็จ ลองใหม่อีกครั้งนะครับ", true)
      }
    } finally {
      setStreaming(false)
      abortRef.current = null
    }
  }

  function setOfferState(index: number, offerState: OfferState) {
    setMessages((current) => current.map((message, i) => (i === index ? { ...message, offerState } : message)))
  }

  async function unlock(index: number, offer: UnlockOffer) {
    if (!token) return
    setOfferState(index, "busy")
    try {
      const response = await fetch("/api/ai-prediction/reveal", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ fixtureId: offer.fixtureId }),
      })
      const data = await response.json().catch(() => null)
      if (response.ok && data?.prediction) {
        setMessages((current) => [
          ...current.map((message, i) => (i === index ? { ...message, offerState: "done" as const } : message)),
          { role: "assistant", content: predictionMessage(offer, data.prediction) },
        ])
        return
      }
      setOfferState(index, "idle")
      const text =
        data?.error === "prediction_locked"
          ? "เหรียญไม่พอสำหรับปลดล็อกคู่นี้ครับ เติมเหรียญได้ที่หน้า /payment"
          : data?.message || data?.error || "ปลดล็อกไม่สำเร็จ ลองใหม่อีกครั้งนะครับ"
      setMessages((current) => [...current, { role: "assistant", content: text, error: true }])
    } catch {
      setOfferState(index, "idle")
      setMessages((current) => [...current, { role: "assistant", content: "เชื่อมต่อไม่สำเร็จ ยังไม่ได้หักเหรียญ ลองใหม่อีกครั้งนะครับ", error: true }])
    }
  }

  function clearChat() {
    abortRef.current?.abort()
    setMessages([])
    if (storageKey) sessionStorage.removeItem(storageKey)
  }

  const lastMessage = messages[messages.length - 1]
  const waitingFirstWord = streaming && lastMessage?.role === "assistant" && !lastMessage.content

  return (
    <>
      {open ? (
        <section
          role="dialog"
          aria-label="ผู้ช่วย FootballAI"
          className="fixed inset-0 z-[60] flex flex-col overflow-hidden bg-card shadow-2xl sm:inset-auto sm:bottom-24 sm:right-5 sm:h-[min(600px,calc(100dvh-8rem))] sm:w-[390px] sm:rounded-[22px] sm:border sm:border-border"
        >
          <header className="relative flex shrink-0 items-center gap-3 overflow-hidden bg-primary px-4 py-3 text-white dark:bg-[#123d22]">
            <div className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-brand-accent/25 blur-2xl" />
            <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/12 ring-1 ring-white/25">
              <Bot className="h-5 w-5 text-brand-accent" />
            </span>
            <div className="relative min-w-0 flex-1">
              <p className="text-sm font-bold leading-tight">ผู้ช่วย FootballAI</p>
              <p className="text-[11px] text-white/70">ตอบจากข้อมูลพรีเมียร์ลีกจริงของเว็บ</p>
            </div>
            {messages.length ? (
              <button type="button" onClick={clearChat} aria-label="เริ่มแชทใหม่" title="เริ่มแชทใหม่" className="relative flex h-8 w-8 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white">
                <RotateCcw className="h-4 w-4" />
              </button>
            ) : null}
            <button type="button" onClick={() => setOpen(false)} aria-label="ปิดแชท" className="relative flex h-8 w-8 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </header>

          <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-background/60 px-3 py-4">
            {!messages.length ? (
              <div className="px-1">
                <div className="rounded-2xl bg-card p-4 shadow-sm ring-1 ring-border">
                  <p className="flex items-center gap-1.5 text-sm font-bold text-foreground">
                    <Sparkles className="h-4 w-4 text-primary" />
                    สวัสดีครับ{user?.name ? ` คุณ${user.name}` : ""}
                  </p>
                  <p className="mt-1 text-[13px] leading-6 text-muted-foreground">
                    ถามเรื่องผลบอล โปรแกรม ตารางคะแนน ดาวซัลโว หรือข่าวพรีเมียร์ลีกได้เลย
                  </p>
                </div>
                <p className="mb-2 mt-4 px-1 text-[11px] font-semibold text-muted-foreground">ลองถาม</p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => void send(suggestion)}
                      className="rounded-full border border-primary/25 bg-card px-3 py-1.5 text-left text-[13px] text-foreground transition hover:border-primary/60 hover:bg-primary/5"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((message, index) =>
                message.role === "user" ? (
                  <div key={index} className="flex justify-end">
                    <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm leading-6 text-primary-foreground">
                      {message.content}
                    </p>
                  </div>
                ) : (
                  <div key={index} className="flex items-end gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Bot className="h-4 w-4" />
                    </span>
                    <div className="flex max-w-[85%] flex-col gap-2">
                    <div
                      className={cn(
                        "break-words rounded-2xl rounded-bl-md px-3.5 py-2 text-sm leading-6 shadow-sm ring-1",
                        message.error ? "bg-destructive/10 text-destructive ring-destructive/20" : "bg-card text-foreground ring-border",
                      )}
                    >
                      {message.content ? (
                        <MessageText text={message.content} />
                      ) : (
                        <span className="flex items-center gap-1 py-1.5" aria-label="กำลังพิมพ์">
                          {[0, 150, 300].map((delay) => (
                            <span key={delay} className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/60" style={{ animationDelay: `${delay}ms` }} />
                          ))}
                        </span>
                      )}
                    </div>
                    {message.offer && message.offerState !== "declined" ? (
                      <UnlockCard
                        offer={message.offer}
                        state={message.offerState || "idle"}
                        onUnlock={() => void unlock(index, message.offer!)}
                        onDecline={() => setOfferState(index, "declined")}
                      />
                    ) : null}
                    {message.followUps?.length && index === messages.length - 1 && !streaming ? (
                      <div className="flex flex-wrap gap-1.5">
                        {message.followUps.map((question) => (
                          <button
                            key={question}
                            type="button"
                            onClick={() => void send(question)}
                            className="rounded-full border border-primary/25 bg-card px-3 py-1 text-left text-[12px] text-foreground transition hover:border-primary/60 hover:bg-primary/5"
                          >
                            {question}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    </div>
                  </div>
                ),
              )
            )}
          </div>

          <form
            className="shrink-0 border-t border-border bg-card px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
            onSubmit={(event) => {
              event.preventDefault()
              void send(draft)
            }}
          >
            <div className="flex items-end gap-2 rounded-[20px] bg-muted pl-3.5 pr-1 focus-within:ring-2 focus-within:ring-primary/30">
              <textarea
                ref={inputRef}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value)
                  event.target.style.height = "auto"
                  event.target.style.height = `${Math.min(event.target.scrollHeight, 110)}px`
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    void send(draft)
                  }
                }}
                rows={1}
                maxLength={500}
                placeholder="พิมพ์คำถามเรื่องฟุตบอล..."
                aria-label="พิมพ์คำถาม"
                className="max-h-[110px] min-h-[40px] flex-1 resize-none bg-transparent py-2.5 text-sm outline-none placeholder:text-muted-foreground"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  aria-label="หยุดตอบ"
                  className="mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground transition hover:bg-background"
                >
                  {waitingFirstWord ? <Loader2 className="h-4 w-4 animate-spin" /> : <Square className="h-3.5 w-3.5 fill-current" />}
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!draft.trim()}
                  aria-label="ส่งคำถาม"
                  className="mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-primary transition hover:bg-primary/10 disabled:text-muted-foreground disabled:opacity-60"
                >
                  <SendHorizonal className="h-4 w-4" />
                </button>
              )}
            </div>
            <p className="mt-1.5 text-center text-[10px] text-muted-foreground">AI อาจผิดพลาดได้ ตรวจสอบข้อมูลสำคัญที่หน้าผลบอลและตารางคะแนน</p>
          </form>
        </section>
      ) : null}

      <button
        type="button"
        onClick={toggle}
        aria-label={open ? "ปิดผู้ช่วย AI" : "เปิดผู้ช่วย AI"}
        aria-expanded={open}
        className={cn(
          "fixed bottom-5 right-5 z-[60] flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_12px_30px_rgba(0,0,0,0.25)] transition hover:scale-105 active:scale-95",
          open && "hidden sm:flex",
        )}
      >
        {open ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
        {!open ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 items-center rounded-full bg-brand-accent px-1.5 text-[10px] font-bold text-brand-accent-foreground ring-2 ring-background">
            AI
          </span>
        ) : null}
      </button>
    </>
  )
}

function UnlockCard({ offer, state, onUnlock, onDecline }: { offer: UnlockOffer; state: OfferState; onUnlock: () => void; onDecline: () => void }) {
  if (state === "done") {
    return (
      <p className="flex items-center gap-1.5 px-1 text-[12px] font-semibold text-primary">
        <LockOpen className="h-3.5 w-3.5" />
        ปลดล็อก {offer.home} vs {offer.away} แล้ว
      </p>
    )
  }
  const enough = offer.coins >= 1
  const review = offer.kind === "review"
  return (
    <div className="rounded-2xl border border-primary/25 bg-primary/5 p-3">
      <p className="text-[13px] font-bold text-foreground">
        {review ? `ดูว่า AI ทาย ${offer.home} ${offer.score || ""} ${offer.away} ถูกไหม` : `ปลดล็อกผลทำนาย ${offer.home} vs ${offer.away}`}
      </p>
      <p className="mt-0.5 flex items-center gap-1 text-[12px] text-muted-foreground">
        <Coins className="h-3.5 w-3.5 text-primary" />
        ใช้ 1 เหรียญ · คุณมี {offer.coins.toLocaleString("th-TH")} เหรียญ
      </p>
      <div className="mt-2.5 flex gap-2">
        {enough ? (
          <button
            type="button"
            onClick={onUnlock}
            disabled={state === "busy"}
            className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-primary px-3 text-[13px] font-bold text-primary-foreground transition hover:opacity-90 disabled:opacity-70"
          >
            {state === "busy" ? <Loader2 className="h-4 w-4 animate-spin" /> : <LockOpen className="h-4 w-4" />}
            {review ? "ดูผลทำนาย" : "ปลดล็อกเลย"}
          </button>
        ) : (
          <Link
            href="/payment"
            className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-primary px-3 text-[13px] font-bold text-primary-foreground transition hover:opacity-90"
          >
            <Coins className="h-4 w-4" />
            เติมเหรียญ
          </Link>
        )}
        <button
          type="button"
          onClick={onDecline}
          disabled={state === "busy"}
          className="h-9 rounded-full border border-border bg-card px-3.5 text-[13px] font-semibold text-muted-foreground transition hover:text-foreground disabled:opacity-60"
        >
          ไว้ก่อน
        </button>
      </div>
    </div>
  )
}
