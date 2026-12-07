import { Schema, model, models } from "mongoose"
import type { NextRequest } from "next/server"

import { errorResponse } from "./http-utils"

// Fixed-window counters kept in MongoDB, so limits hold across pm2 restarts and serverless
// instances. One document per key; MongoDB's TTL monitor removes it after the window ends.

const rateLimitSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    count: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
)
rateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

const RateLimit = models.RateLimit || model("RateLimit", rateLimitSchema)

export type RateLimitResult = { allowed: boolean; retryAfterSeconds: number }

function isDuplicateKeyError(error: any) {
  return error?.code === 11000 || error?.errorResponse?.code === 11000
}

// Counts one hit for `key` and says whether it is still within `limit` per `windowMs`.
// The check and the increment are one atomic update, so parallel requests cannot slip past.
export async function hitRateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const now = new Date()
  const freshExpiry = new Date(now.getTime() + windowMs)
  const update = [
    {
      $set: {
        count: { $cond: [{ $gt: ["$expiresAt", now] }, { $add: ["$count", 1] }, 1] },
        expiresAt: { $cond: [{ $gt: ["$expiresAt", now] }, "$expiresAt", freshExpiry] },
      },
    },
  ]
  let doc: any
  for (let attempt = 0; attempt < 2 && !doc; attempt += 1) {
    try {
      doc = await RateLimit.findOneAndUpdate({ key }, update, { upsert: true, new: true }).lean()
    } catch (error) {
      // Two first hits racing on the upsert: the loser retries as a plain increment.
      if (!isDuplicateKeyError(error) || attempt === 1) throw error
    }
  }
  const retryAfterSeconds = Math.max(1, Math.ceil((new Date(doc.expiresAt).getTime() - now.getTime()) / 1000))
  return { allowed: doc.count <= limit, retryAfterSeconds }
}

// Checks every rule and returns a 429 response for the first one that is over its limit.
export async function enforceRateLimits(rules: Array<{ key: string; limit: number; windowMs: number }>) {
  for (const rule of rules) {
    const result = await hitRateLimit(rule.key, rule.limit, rule.windowMs)
    if (!result.allowed) {
      const minutes = Math.ceil(result.retryAfterSeconds / 60)
      const response = errorResponse(`ลองหลายครั้งเกินไป กรุณารออีก ${minutes} นาทีแล้วลองใหม่`, 429)
      response.headers.set("Retry-After", String(result.retryAfterSeconds))
      return response
    }
  }
  return null
}

// Client IP for rate limiting. Behind a proxy that appends to X-Forwarded-For (Vercel, Cloudflare,
// nginx) the last entry is the address the proxy saw. Without a proxy (the VM serves port 80
// directly) Next only fills this header when the client did not send one, so a client can spoof
// it there: IP limits are a second layer, the per-account limits are the ones that cannot be dodged.
export function clientIp(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for") || ""
  const parts = forwarded.split(",").map((part) => part.trim()).filter(Boolean)
  return parts[parts.length - 1] || request.headers.get("x-real-ip") || "unknown"
}

export const MINUTE = 60 * 1000

