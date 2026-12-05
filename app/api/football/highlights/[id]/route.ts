import { NextResponse } from "next/server"

import { findMatchHighlight } from "@/lib/server/youtube-highlights"
import { footballService } from "../../service"

export const runtime = "nodejs"

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    // Teams and kickoff come from our own fixture data, never from the caller.
    const fixtures = await footballService.getFixtures({ type: "all", limit: "380" })
    const fixture = fixtures.find((item: any) => String(item.id) === String(id))
    if (!fixture) return NextResponse.json({ data: null, reason: "unknown-match" }, { status: 404 })
    if (!fixture.status?.isFinished) return NextResponse.json({ data: null, reason: "not-finished" })

    const video = await findMatchHighlight({
      id: String(fixture.id),
      home: String(fixture.teams?.home?.nameEn || fixture.teams?.home?.name || ""),
      away: String(fixture.teams?.away?.nameEn || fixture.teams?.away?.name || ""),
      kickoff: String(fixture.date),
    })
    return NextResponse.json({ data: video, reason: video ? "found" : "not-found" })
  } catch (error) {
    return NextResponse.json({ data: null, reason: "error", error: error instanceof Error ? error.message : "Failed to find highlights" }, { status: 500 })
  }
}
