import { PaymentEntitlement } from "@/lib/server/models"
import { listCoinPredictionUnlocks } from "@/lib/server/tokens"

// What the chatbot may know about the signed-in user. Read-only: nothing here consumes coins
// or credits. Unlocked fixtures follow the same rules as /api/ai-prediction/reveal.

export type ChatViewer = {
  name: string
  coins: number
  favoriteTeamIds: string[]
  favoriteTeamName: string
  // "all" while a day pass is active; otherwise the Premier League fixture ids the user paid for.
  unlocked: "all" | Set<string>
}

type ViewerSource = {
  _id: unknown
  name?: string
  tokenBalance?: number
  favoriteTeam?: string
  favoriteTeamIds?: unknown[]
}

function isActive(item: { active?: boolean; expiresAt?: Date | string | null }, now: number) {
  if (!item?.active) return false
  return !item.expiresAt || new Date(item.expiresAt).getTime() > now
}

export async function loadChatViewer(user: ViewerSource): Promise<ChatViewer> {
  const userId = String(user._id)
  const now = Date.now()
  const [entitlements, coinUnlocks] = await Promise.all([
    PaymentEntitlement.find({ user: user._id, active: true, targetId: "prediction-access" }).lean<any[]>().catch(() => []),
    listCoinPredictionUnlocks("premier", userId).catch(() => [] as string[]),
  ])

  const base: Omit<ChatViewer, "unlocked"> = {
    name: String(user.name || "").slice(0, 40),
    coins: Number(user.tokenBalance || 0),
    favoriteTeamIds: Array.isArray(user.favoriteTeamIds) ? user.favoriteTeamIds.map(String).filter(Boolean).slice(0, 3) : [],
    favoriteTeamName: String(user.favoriteTeam || "").slice(0, 60),
  }

  if (entitlements.some((item) => item.targetType === "daypass" && isActive(item, now))) return { ...base, unlocked: "all" }

  const ids = new Set<string>()
  for (const item of entitlements) {
    if (item.targetType !== "credits" || !isActive(item, now)) continue
    for (const id of Array.isArray(item.metadata?.unlockedFixtureIds) ? item.metadata.unlockedFixtureIds : []) ids.add(String(id))
  }
  for (const id of coinUnlocks) ids.add(id)
  return { ...base, unlocked: ids }
}
