import { NextResponse } from "next/server"

import { listRecentHighlights } from "@/lib/server/youtube-highlights"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  try {
    return NextResponse.json({ data: await listRecentHighlights(8) })
  } catch (error) {
    return NextResponse.json({ data: [], error: error instanceof Error ? error.message : "Failed to list highlights" }, { status: 500 })
  }
}
