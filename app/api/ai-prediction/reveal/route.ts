import { NextRequest, NextResponse } from "next/server"

import { footballService } from "@/app/api/football/service"
import { getDisplayTeamName } from "@/lib/premier-league-predictions"
import { requireAuthUser } from "@/lib/server/auth"
import { connectDatabase } from "@/lib/server/db"
import { PaymentEntitlement } from "@/lib/server/models"
import { findPremierLeaguePrediction } from "@/lib/server/premier-league-predictions"
import { consumeToken, hasLegacyPredictionUnlock, predictionUnlockKey } from "@/lib/server/tokens"

function isEntitlementActive(item: any, now: Date) {
  if (!item?.active) return false
  if (!item?.expiresAt) return true
  return new Date(item.expiresAt).getTime() > now.getTime()
}

export async function POST(request: NextRequest) {
  let body: Record<string, any>

  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 })
  }

  // Only the fixture id comes from the client. Date and teams are looked up on the server:
  // the unlock is keyed by fixture id, so trusting client team names let one paid unlock
  // reveal any other match by resending the same id with different teams.
  const fixtureId = String(body.fixtureId || "").trim()
  if (!fixtureId) {
    return NextResponse.json({ error: "Missing fixture payload" }, { status: 422 })
  }

  try {
    await connectDatabase()
    const user = await requireAuthUser(request)
    const now = new Date()

    const fixtures = (await footballService.getFixtures({ type: "all", limit: "380" })) as any[]
    const fixture = fixtures.find((item) => String(item?.id) === fixtureId)
    if (!fixture?.date || !fixture?.teams?.home || !fixture?.teams?.away) {
      return NextResponse.json({ error: "prediction_not_found", message: "Fixture was not found" }, { status: 404 })
    }
    const lookup = {
      fixtureDate: String(fixture.date).slice(0, 10),
      homeTeam: getDisplayTeamName(fixture.teams.home.nameEn || fixture.teams.home.name),
      awayTeam: getDisplayTeamName(fixture.teams.away.nameEn || fixture.teams.away.name),
      homeName: getDisplayTeamName(fixture.teams.home.name),
      awayName: getDisplayTeamName(fixture.teams.away.name),
    }
    const availablePrediction = await findPremierLeaguePrediction(lookup)

    // Check the source data before consuming an entitlement or Token.
    if (!availablePrediction) {
      console.warn("[ai-prediction/reveal] prediction not found", { fixtureId, ...lookup })
      return NextResponse.json({ error: "prediction_not_found", message: "Prediction data was not found for this fixture" }, { status: 404 })
    }

    const entitlements = await PaymentEntitlement.find({
      user: user._id,
      active: true,
    }).sort({ createdAt: 1 })

    const fullAccess = entitlements.find(
      (item: any) =>
        item.targetId === "prediction-access" &&
        item.targetType === "daypass" &&
        isEntitlementActive(item, now),
    )

    let unlocked = Boolean(fullAccess)
    let creditEntitlementToConsume: any = null

    if (!unlocked) {
      for (const entitlement of entitlements) {
        if (entitlement.targetId !== "prediction-access") continue
        if (entitlement.targetType !== "credits" || !isEntitlementActive(entitlement, now)) continue

        const metadata = (entitlement.metadata || {}) as Record<string, any>
        const unlockedFixtureIds = Array.isArray(metadata.unlockedFixtureIds) ? metadata.unlockedFixtureIds.map(String) : []
        const remainingCredits = typeof metadata.remainingCredits === "number" ? metadata.remainingCredits : 0

        if (unlockedFixtureIds.includes(fixtureId)) {
          unlocked = true
          break
        }

        if (!creditEntitlementToConsume && remainingCredits > 0) {
          creditEntitlementToConsume = entitlement
        }
      }
    }

    if (!unlocked && !creditEntitlementToConsume) {
      const userId = user._id.toString()
      unlocked = await hasLegacyPredictionUnlock("premier", userId, fixtureId)
      if (!unlocked) {
        const tokenTransaction = await consumeToken(userId, predictionUnlockKey("premier", userId, fixtureId), { fixtureId })
        unlocked = Boolean(tokenTransaction)
      }
    }

    if (!unlocked && !creditEntitlementToConsume) {
      return NextResponse.json(
        {
          error: "prediction_locked",
          message: "คู่นี้ยังถูกล็อกอยู่ ต้องซื้อเหรียญหรือแพ็กปลดล็อกก่อน",
        },
        { status: 403 },
      )
    }

    if (!unlocked && creditEntitlementToConsume) {
      const metadata = (creditEntitlementToConsume.metadata || {}) as Record<string, any>
      const unlockedFixtureIds = Array.isArray(metadata.unlockedFixtureIds) ? metadata.unlockedFixtureIds.map(String) : []
      const remainingCredits = typeof metadata.remainingCredits === "number" ? metadata.remainingCredits : 0

      creditEntitlementToConsume.metadata = {
        ...metadata,
        unlockedFixtureIds: [...new Set([...unlockedFixtureIds, fixtureId])],
        remainingCredits: Math.max(0, remainingCredits - 1),
      }
      await creditEntitlementToConsume.save()
    }

    return NextResponse.json({ prediction: availablePrediction })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Authentication required"
    return NextResponse.json(
      {
        error: message === "Authentication required" ? "authentication_required" : "request_failed",
        message: message === "Authentication required" ? "กรุณาเข้าสู่ระบบก่อนดูผลทำนาย" : message,
      },
      { status: message === "Authentication required" ? 401 : 500 },
    )
  }
}
