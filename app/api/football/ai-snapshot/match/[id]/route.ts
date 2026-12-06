import { NextResponse } from "next/server"

import { getMatchSnapshot } from "@/lib/server/ai-snapshot"

export const dynamic = "force-dynamic"
export const maxDuration = 120

// Per-match AI preview / recap, written only from the facts we compute for that fixture.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    if (!/^[\w-]{1,40}$/.test(id)) return NextResponse.json({ error: "Invalid match id" }, { status: 400 })
    const snapshot = await getMatchSnapshot(id)
    if (!snapshot) return NextResponse.json({ error: "Match not found" }, { status: 404 })
    return NextResponse.json(snapshot)
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to build AI snapshot." }, { status: 500 })
  }
}
