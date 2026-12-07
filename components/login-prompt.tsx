"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState } from "react"
import { Check, Lock, Sparkles } from "lucide-react"

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { WELCOME_BONUS_TOKENS } from "@/lib/prediction-access"

// One sign-up popup for the whole site. Any page can open it with requestLogin({ description })
// instead of showing a red "please log in" toast.

const EVENT = "footballai:request-login"

export type LoginPromptOptions = {
  title?: string
  description?: string
  next?: string
  benefits?: string[]
}

const DEFAULT_BENEFITS = [
  "โพสต์ คอมเมนต์ และกดถูกใจในคอมมูนิตี้",
  "ติดตามทีมโปรดและบันทึกข่าวที่ชอบ",
  "ปลดล็อกผลทำนายสกอร์จาก AI ด้วยเหรียญ",
]

export function requestLogin(options: LoginPromptOptions = {}) {
  if (typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent<LoginPromptOptions>(EVENT, { detail: options }))
}

// Turns an old-style message ("กรุณาเข้าสู่ระบบเพื่อกดถูกใจ") into a popup title.
export function requestLoginFor(message: string) {
  const action = message.replace(/^กรุณา/, "").replace(/ก่อน\s*$/, "").trim()
  requestLogin({ title: action && action !== "เข้าสู่ระบบ" ? action : undefined })
}

export function LoginPromptHost() {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<LoginPromptOptions>({})

  useEffect(() => {
    function onRequest(event: Event) {
      setOptions((event as CustomEvent<LoginPromptOptions>).detail || {})
      setOpen(true)
    }
    window.addEventListener(EVENT, onRequest)
    return () => window.removeEventListener(EVENT, onRequest)
  }, [])

  const next =
    options.next ||
    (typeof window !== "undefined" ? `${window.location.pathname}${window.location.search}` : pathname || "/")
  const nextParam = next.startsWith("/") && !next.startsWith("//") ? `?next=${encodeURIComponent(next)}` : ""
  const benefits = options.benefits?.length ? options.benefits : DEFAULT_BENEFITS

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-[400px] gap-0 overflow-hidden rounded-[28px] border-border p-0 shadow-2xl sm:max-w-[400px] [&>[data-slot=dialog-close]]:text-white [&>[data-slot=dialog-close]]:opacity-80">
        <div className="relative overflow-hidden bg-primary px-6 pb-7 pt-8 text-center text-white dark:bg-[#123d22]">
          <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-brand-accent/25 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-16 -left-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-white/15" />
          <div className="relative mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white/12 ring-1 ring-white/25 backdrop-blur">
            <Lock className="h-6 w-6 text-brand-accent" />
          </div>
          <DialogTitle className="relative mt-4 font-display text-xl font-bold text-white">
            {options.title || "เข้าสู่ระบบเพื่อใช้งานต่อ"}
          </DialogTitle>
          <DialogDescription className="relative mt-1.5 text-sm leading-6 text-balance text-white/80">
            {options.description || "สมัครสมาชิกฟรี ใช้เวลาไม่ถึงนาที"}
          </DialogDescription>
          <span className="relative mt-4 inline-flex items-center gap-1.5 rounded-full bg-brand-accent px-3 py-1 text-xs font-bold text-brand-accent-foreground">
            <Sparkles className="h-3.5 w-3.5" />
            สมัครวันนี้ รับฟรี {WELCOME_BONUS_TOKENS} เหรียญ
          </span>
        </div>

        <div className="space-y-5 bg-card px-6 pb-6 pt-5">
          <ul className="space-y-2.5">
            {benefits.map((benefit) => (
              <li key={benefit} className="flex items-start gap-2.5 text-sm text-foreground">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Check className="h-3.5 w-3.5" strokeWidth={3} />
                </span>
                {benefit}
              </li>
            ))}
          </ul>

          <div className="space-y-2">
            <Link
              href={`/register${nextParam}`}
              onClick={() => setOpen(false)}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
            >
              <Sparkles className="h-4 w-4 text-brand-accent dark:text-primary-foreground" />
              สมัครสมาชิกฟรี
            </Link>
            <Link
              href={`/login${nextParam}`}
              onClick={() => setOpen(false)}
              className="flex h-12 w-full items-center justify-center rounded-full border border-border bg-background text-sm font-semibold text-foreground transition hover:border-primary/40 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              มีบัญชีแล้ว? เข้าสู่ระบบ
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setOpen(false)}
            className="mx-auto block text-xs text-muted-foreground transition hover:text-foreground"
          >
            ไว้ทีหลัง
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
