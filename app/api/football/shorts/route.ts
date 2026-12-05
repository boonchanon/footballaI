import { errorResponse, ok } from "@/lib/server/http"
import { listPremierLeagueShorts } from "@/lib/server/youtube-shorts"

export const dynamic = "force-dynamic"

// Premier League Shorts from the Thai rights holder's YouTube channel (embedded, never re-hosted).
export async function GET() {
  try {
    return ok({ data: await listPremierLeagueShorts(20) })
  } catch (error) {
    return errorResponse(error instanceof Error ? error.message : "Failed to load shorts", 500)
  }
}
