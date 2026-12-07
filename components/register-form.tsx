"use client"

import type React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { motion } from "framer-motion"
import { ArrowRight, CheckCircle2, Lock, Mail, Phone, ShieldCheck, Star, User, UserPlus, Users } from "lucide-react"
import { useState } from "react"

import { saveAuthSession } from "@/lib/auth-client"
import type { AuthSession } from "@/lib/auth-client"
import { fetchJson } from "@/lib/api-client"
import { WELCOME_BONUS_TOKENS } from "@/lib/prediction-access"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/hooks/use-toast"

type RegisterField = "name" | "email" | "phone" | "password" | "confirmPassword"

const highlights = [
  {
    icon: Star,
    title: "ประสบการณ์ที่ตรงกับคุณ",
    description: "ติดตามทีมและนักเตะที่คุณสนใจ เพื่อให้หน้าใช้งานตรงกับสไตล์คอบอลของคุณ",
  },
  {
    icon: Users,
    title: "เข้าถึงคอมมูนิตี้",
    description: "โพสต์ แสดงความคิดเห็น และร่วมบทสนทนากับแฟนบอลคนอื่นใน FootballAI",
  },
  {
    icon: ShieldCheck,
    title: "บัญชีเดียวครบทุกการใช้งาน",
    description: "ใช้บัญชีเดียวสำหรับการทำนายผล รายการโปรด โปรไฟล์ และล็อกอินผ่านอีเมลหรือเบอร์โทร",
  },
]

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

function isValidPhone(value: string) {
  const normalized = value.trim().replace(/[^\d+]/g, "")
  return !normalized || /^(\+?\d{9,15})$/.test(normalized)
}

export function RegisterForm() {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [favoriteTeam, setFavoriteTeam] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<RegisterField, string>>>({})
  const router = useRouter()
  const { toast } = useToast()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    const trimmedName = name.trim()
    const trimmedEmail = email.trim()
    const normalizedPhone = phone.trim().replace(/[^\d+]/g, "")
    const trimmedFavoriteTeam = favoriteTeam.trim()
    const nextErrors: Partial<Record<RegisterField, string>> = {}

    if (trimmedName.length < 2) {
      nextErrors.name = "ชื่อต้องมีอย่างน้อย 2 ตัวอักษร"
    }

    if (!isValidEmail(trimmedEmail)) {
      nextErrors.email = "กรุณากรอกอีเมลให้ถูกต้อง"
    }

    if (!isValidPhone(normalizedPhone)) {
      nextErrors.phone = "กรุณากรอกเบอร์โทรให้ถูกต้อง"
    }

    if (password.length < 6) {
      nextErrors.password = "รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร"
    }

    if (password !== confirmPassword) {
      nextErrors.confirmPassword = "รหัสผ่านและยืนยันรหัสผ่านต้องตรงกัน"
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      toast({
        title: "สมัครสมาชิกไม่สำเร็จ",
        description: Object.values(nextErrors)[0],
        variant: "destructive",
      })
      return
    }

    setFieldErrors({})
    setIsLoading(true)

    try {
      const data = await fetchJson<AuthSession>("/auth/register", {
        method: "POST",
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          phone: normalizedPhone,
          password,
          favoriteTeam: trimmedFavoriteTeam,
        }),
      })

      saveAuthSession(data)
      toast({
        title: "สมัครสมาชิกสำเร็จ",
        description: `บัญชีพร้อมใช้งานแล้ว และได้รับ ${WELCOME_BONUS_TOKENS} เหรียญฟรีเข้ากระเป๋า`,
      })
      const next = new URLSearchParams(window.location.search).get("next") || ""
      router.push(next.startsWith("/") && !next.startsWith("//") ? next : "/profile")
    } catch (error) {
      const message = error instanceof Error ? error.message : "เกิดข้อผิดพลาดบางอย่าง"
      toast({
        title: "สมัครสมาชิกไม่สำเร็จ",
        description: message,
        variant: "destructive",
      })
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: "easeOut" }}
      className="w-full max-w-6xl"
    >
      <Card className="overflow-hidden border-border/70 bg-card/90 shadow-[0_30px_80px_rgba(114,95,57,0.14)] backdrop-blur dark:shadow-[0_30px_80px_rgba(0,0,0,0.45)]">
        <CardContent className="grid p-0 lg:grid-cols-[0.98fr_1.02fr]">
          <div className="relative hidden overflow-hidden border-r border-border/70 lg:block">
            <div className="absolute inset-0 bg-background dark:bg-[radial-gradient(circle_at_top_left,rgba(229,184,48,0.22),transparent_35%),radial-gradient(circle_at_80%_20%,rgba(185,28,28,0.22),transparent_28%),linear-gradient(180deg,#0b0b0e_0%,#050507_100%)]" />
            <div className="absolute inset-0 bg-[linear-gradient(130deg,transparent_0%,rgba(255,255,255,0.04)_35%,transparent_70%)]" />
            <div className="relative flex h-full flex-col justify-between p-10">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs uppercase tracking-[0.3em] text-primary">
                  <UserPlus className="h-3.5 w-3.5" />
                  เริ่มต้นใช้งาน
                </div>
                <h1 className="mt-8 max-w-md font-display text-5xl leading-[0.95] text-foreground">
                  สร้างบัญชี
                  <br />
                  แล้วเข้าสู่โลกฟุตบอลกับ FootballAI
                </h1>
                <p className="mt-5 max-w-lg text-sm leading-7 text-muted-foreground">
                  สมัครสมาชิกเพื่อเริ่มใช้งาน FootballAI แบบเต็มรูปแบบ ทั้งการติดตามสถิติ การทำนายผล
                  และคอมมูนิตี้แฟนบอล
                </p>
              </div>

              <div className="space-y-4">
                {highlights.map(({ icon: Icon, title, description }) => (
                  <div key={title} className="flex items-start gap-4 rounded-2xl border border-border/60 bg-card/75 p-4 dark:border-white/8 dark:bg-white/[0.03]">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-foreground">{title}</p>
                      <p className="mt-1 text-sm leading-6 text-muted-foreground">{description}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="relative bg-[linear-gradient(180deg,rgba(184,137,23,0.06),transparent_16%)] p-6 sm:p-8 lg:p-10 dark:bg-[linear-gradient(180deg,rgba(255,255,255,0.02),transparent_16%)]">
            <div className="mx-auto max-w-md">
              <div className="mb-8 text-center lg:text-left">
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/12 text-primary lg:mx-0">
                  <UserPlus className="h-8 w-8" />
                </div>
                <h2 className="font-display text-3xl text-foreground">สมัครสมาชิก</h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  ตั้งค่าบัญชีของคุณ พร้อมผูกเบอร์โทรไว้สำหรับใช้ล็อกอินภายหลังได้
                </p>
                <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-brand-accent px-3 py-1 text-xs font-bold text-brand-accent-foreground">
                  <Star className="h-3.5 w-3.5" />
                  สมัครวันนี้ รับฟรี {WELCOME_BONUS_TOKENS} เหรียญ ไว้ปลดล็อกผลทำนาย AI
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="name" className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                    ชื่อที่แสดง
                  </Label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="name"
                      type="text"
                      placeholder="ชื่อของคุณ"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="h-12 rounded-xl border-border/80 bg-secondary/35 pl-10"
                      required
                    />
                  </div>
                  {fieldErrors.name ? <p className="text-sm text-destructive">{fieldErrors.name}</p> : null}
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="email" className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                      อีเมล
                    </Label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="email"
                        type="email"
                        placeholder="your@email.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="h-12 rounded-xl border-border/80 bg-secondary/35 pl-10"
                        required
                      />
                    </div>
                    {fieldErrors.email ? <p className="text-sm text-destructive">{fieldErrors.email}</p> : null}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="phone" className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                      เบอร์โทร
                    </Label>
                    <div className="relative">
                      <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="phone"
                        type="tel"
                        placeholder="0812345678"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="h-12 rounded-xl border-border/80 bg-secondary/35 pl-10"
                      />
                    </div>
                    {fieldErrors.phone ? <p className="text-sm text-destructive">{fieldErrors.phone}</p> : null}
                  </div>
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="password" className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                      รหัสผ่าน
                    </Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="password"
                        type="password"
                        placeholder="อย่างน้อย 6 ตัวอักษร"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="h-12 rounded-xl border-border/80 bg-secondary/35 pl-10"
                        required
                      />
                    </div>
                    {fieldErrors.password ? <p className="text-sm text-destructive">{fieldErrors.password}</p> : null}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="confirmPassword" className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                      ยืนยันรหัสผ่าน
                    </Label>
                    <div className="relative">
                      <CheckCircle2 className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="confirmPassword"
                        type="password"
                        placeholder="กรอกรหัสผ่านอีกครั้ง"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="h-12 rounded-xl border-border/80 bg-secondary/35 pl-10"
                        required
                      />
                    </div>
                    {fieldErrors.confirmPassword ? (
                      <p className="text-sm text-destructive">{fieldErrors.confirmPassword}</p>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="favoriteTeam" className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                    ทีมโปรด
                  </Label>
                  <Input
                    id="favoriteTeam"
                    type="text"
                    placeholder="ไม่กรอกตอนนี้ก็ได้"
                    value={favoriteTeam}
                    onChange={(e) => setFavoriteTeam(e.target.value)}
                    className="h-12 rounded-xl border-border/80 bg-secondary/35"
                  />
                </div>

                <Button type="submit" className="mt-2 h-12 w-full rounded-xl text-sm font-semibold" disabled={isLoading}>
                  {isLoading ? (
                    "กำลังสร้างบัญชี..."
                  ) : (
                    <>
                      สร้างบัญชี FootballAI
                      <ArrowRight className="ml-2 h-4 w-4" />
                    </>
                  )}
                </Button>
              </form>

              <div className="mt-6 rounded-2xl border border-primary/20 bg-primary/8 p-4 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">มีบัญชีอยู่แล้ว?</p>
                <p className="mt-1 leading-6">เข้าสู่ระบบต่อจากอีเมล เบอร์โทร หรือโซเชียลที่คุณเชื่อมไว้ได้ทันที</p>
                <Link href="/login" className="mt-3 inline-flex items-center font-medium text-primary hover:underline">
                  ไปหน้าเข้าสู่ระบบ
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  )
}
