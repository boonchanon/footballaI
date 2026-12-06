import { NextResponse } from "next/server"

import { getLeagueSnapshot } from "@/lib/server/ai-snapshot"

export const dynamic = "force-dynamic"
export const maxDuration = 120

// League-wide AI Snapshot built from our own standings/results/predictions (see lib/server/ai-snapshot.ts).
export async function GET() {
  try {
    return NextResponse.json(await getLeagueSnapshot())
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to build AI snapshot." }, { status: 500 })
  }
}
