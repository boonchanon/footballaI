import { NextRequest } from "next/server"
import { Types } from "mongoose"

import { footballService } from "@/app/api/football/service"
import { getAuthUser, requireAuthUser } from "@/lib/server/auth"
import { connectDatabase } from "@/lib/server/db"
import { errorResponse, ok } from "@/lib/server/http"
import { MatchPollVote } from "@/lib/server/models"

const CHOICES = ["home", "draw", "away"] as const
type Choice = (typeof CHOICES)[number]

function cleanFixtureId(value: unknown) {
  const id = String(value ?? "").trim()
  return /^[\w-]{1,40}$/.test(id) ? id : ""
}

async function summarize(fixtureId: string, userId?: string) {
  const [grouped, mine] = await Promise.all([
    MatchPollVote.aggregate<{ _id: Choice; count: number }>([{ $match: { fixtureId } }, { $group: { _id: "$choice", count: { $sum: 1 } } }]),
    userId && Types.ObjectId.isValid(userId) ? MatchPollVote.findOne({ fixtureId, user: userId }).select("choice").lean<{ choice: Choice }>() : null,
  ])
  const counts: Record<Choice, number> = { home: 0, draw: 0, away: 0 }
  for (const row of grouped) if (row._id in counts) counts[row._id] = row.count
  return { fixtureId, counts, total: counts.home + counts.draw + counts.away, myChoice: mine?.choice || null }
}

// GET /api/community/match-poll?fixtureId=123 → live vote split for "who wins?"
export async function GET(request: NextRequest) {
  try {
    const fixtureId = cleanFixtureId(request.nextUrl.searchParams.get("fixtureId"))
    if (!fixtureId) return errorResponse("fixtureId is required", 400)
    await connectDatabase()
    const viewer = await getAuthUser(request).catch(() => null)
    return ok(await summarize(fixtureId, viewer?._id?.toString()))
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : "Failed to load poll", 500)
  }
}

// POST { fixtureId, choice } — votes (or changes the vote) until kickoff.
export async function POST(request: NextRequest) {
  try {
    await connectDatabase()
    const user = await requireAuthUser(request)
    const body = await request.json().catch(() => ({}))
    const fixtureId = cleanFixtureId(body?.fixtureId)
    const choice = CHOICES.find((item) => item === body?.choice)
    if (!fixtureId || !choice) return errorResponse("fixtureId and choice (home/draw/away) are required", 400)

    const fixtures = await footballService.getFixtures({ type: "all", limit: "380" }).catch(() => [] as any[])
    const fixture = (fixtures as any[]).find((item) => String(item?.id) === fixtureId)
    if (!fixture) return errorResponse("Match not found", 404)
    const started = Boolean(fixture.status?.isLive || fixture.status?.isFinished) || new Date(fixture.date).getTime() <= Date.now()
    if (started) return errorResponse("ปิดโหวตแล้ว แมตช์เริ่มไปแล้ว", 409)

    await MatchPollVote.findOneAndUpdate({ fixtureId, user: user._id }, { $set: { choice } }, { upsert: true })
    return ok(await summarize(fixtureId, user._id.toString()))
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to vote"
    return errorResponse(message, message === "Authentication required" ? 401 : 500)
  }
}
