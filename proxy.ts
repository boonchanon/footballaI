import { NextResponse, type NextRequest } from "next/server"

// The ML pipeline writes the season's prediction files into public/ (predictions_*.csv and
// predictions_manifest.json), and the server reads them from disk. Anything in public/ is also
// served as a static file, which handed out every paid prediction for free. Block those URLs
// before the static file handler runs; server code reading the files from disk is unaffected.
//
// The check is done here rather than in the matcher because matchers are case-sensitive while
// Windows (the VM) serves "/PREDICTIONS_2026_2027.csv" from the same file.
const BLOCKED_FILE = /(^|\/)predictions_[^/]*$/

export function proxy(request: NextRequest) {
  let pathname = request.nextUrl.pathname
  try {
    pathname = decodeURIComponent(pathname)
  } catch {
    // Malformed escapes: check the raw path.
  }
  const normalized = pathname.toLowerCase().replace(/\\/g, "/").replace(/\/+$/, "")
  if (BLOCKED_FILE.test(normalized)) {
    return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } })
  }
  return NextResponse.next()
}

export const config = {
  // Only requests that look like files (have an extension), outside Next's own build assets.
  matcher: ["/((?!_next/).*\\.[^/]*)"],
}
