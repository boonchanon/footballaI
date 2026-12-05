import { timingSafeEqual } from "node:crypto"
import { NextRequest } from "next/server"

import { getVideoAnalysisBase, normalizeServiceUrl, saveVideoAnalysisBase } from "@/lib/server/video-analysis-base"

export const runtime = "nodejs"

const serviceToken = process.env.VIDEO_ANALYSIS_SERVICE_TOKEN?.trim() || ""

function tokenMatches(given: string | null) {
  if (!serviceToken || !given) return false
  const a = Buffer.from(given.trim())
  const b = Buffer.from(serviceToken)
  return a.length === b.length && timingSafeEqual(a, b)
}

// Called by the laptop that runs the analysis service each time it starts (and periodically),
// so the server always knows the laptop's current VPN address.
export async function POST(request: NextRequest) {
  if (!tokenMatches(request.headers.get("x-service-token"))) {
    return Response.json({ error: "Invalid service token" }, { status: 401 })
  }
  const body = await request.json().catch(() => null)
  const url = normalizeServiceUrl(body?.url)
  if (!url) return Response.json({ error: "url must be an http(s) URL on a private network address" }, { status: 400 })
  try {
    await saveVideoAnalysisBase(url)
  } catch (error) {
    console.error("Failed to save video analysis URL", error)
    return Response.json({ error: "Could not save the URL" }, { status: 500 })
  }
  return Response.json({ ok: true, url })
}

export async function GET(request: NextRequest) {
  if (!tokenMatches(request.headers.get("x-service-token"))) {
    return Response.json({ error: "Invalid service token" }, { status: 401 })
  }
  return Response.json({ url: await getVideoAnalysisBase() })
}
