import { NextRequest } from "next/server"

import { connectDatabase } from "@/lib/server/db"
import { errorResponse, ok } from "@/lib/server/http"
import {
  generateOtp,
  hashValue,
  RESET_OTP_TTL_MS,
  sendPasswordResetOtpEmail,
} from "@/lib/server/password-reset"
import { User } from "@/lib/server/models"
import { clientIp, enforceRateLimits, MINUTE } from "@/lib/server/rate-limit"

export async function POST(request: NextRequest) {
  try {
    await connectDatabase()
    const body = await request.json()
    const email = String(body.email || "").trim().toLowerCase()

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return errorResponse("Validation failed", 422, [{ path: "email" }])
    }

    // Each new code resets the per-code attempt counter, so cap how often codes can be issued.
    const limited = await enforceRateLimits([
      { key: `reset-request:${email}`, limit: 3, windowMs: 15 * MINUTE },
      { key: `reset-request-ip:${clientIp(request)}`, limit: 10, windowMs: 15 * MINUTE },
    ])
    if (limited) return limited

    const user = await User.findOne({ email })
    if (!user) {
      return errorResponse("ไม่พบอีเมลนี้ในระบบ", 404)
    }

    const otp = generateOtp()

    user.resetPasswordOtpHash = hashValue(otp)
    user.resetPasswordOtpExpiresAt = new Date(Date.now() + RESET_OTP_TTL_MS)
    user.resetPasswordOtpAttempts = 0
    user.resetPasswordToken = ""
    user.resetPasswordExpiresAt = null
    await user.save()

    const sent = await sendPasswordResetOtpEmail(email, otp)
    let devOtp: string | undefined
    if (!sent) {
      if (process.env.NODE_ENV === "production") {
        return errorResponse("ส่งรหัส OTP ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง", 502)
      }
      devOtp = otp
    }

    return ok({
      message: "ส่งรหัส OTP ไปที่อีเมลแล้ว",
      ...(devOtp ? { devOtp } : {}),
    })
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : "Forgot password failed", 500)
  }
}
