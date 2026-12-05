import { NextResponse } from "next/server"

import { refreshHighlightFeed } from "@/lib/server/youtube-highlights"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Safe to call often: it reads public channel feeds at most once per 15 minutes.
export async function GET() {
  try {
    return NextResponse.json(await refreshHighlightFeed())
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to refresh highlight feed" }, { status: 500 })
  }
}
