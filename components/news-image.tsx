"use client"

import { useEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"

// News pictures come straight from each publisher's CDN. Some refuse to be shown on other sites,
// some are slow, a few are dead links. A stadium picture of our own sits underneath, so the card
// is never an empty box: the real picture fades in on top once it has actually loaded.

export const NEWS_FALLBACK_IMAGE = {
  premierLeague: "/premier-league-news.jpg",
  worldcup: "/worldcup-2026-popup-bg.jpg",
} as const

export function NewsImage({
  src,
  alt,
  fallback = NEWS_FALLBACK_IMAGE.premierLeague,
  className,
  eager = false,
}: {
  src?: string | null
  alt: string
  fallback?: string
  // Extra classes for the picture itself (object-fit, hover zoom).
  className?: string
  // The first, above-the-fold picture: load it straight away.
  eager?: boolean
}) {
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading")
  const usable = Boolean(src && src !== "#" && src !== fallback)
  const imageRef = useRef<HTMLImageElement>(null)

  function check(image: HTMLImageElement) {
    // Tracking pixels and "image removed" stubs load fine but are tiny.
    setStatus(image.naturalWidth < 40 || image.naturalHeight < 40 ? "failed" : "loaded")
  }

  useEffect(() => {
    // A cached picture can finish before React attaches onLoad, so look at it directly too.
    const image = imageRef.current
    if (image?.complete) {
      if (image.naturalWidth) check(image)
      else setStatus("failed")
    } else {
      setStatus("loading")
    }
  }, [src])

  return (
    <span className="absolute inset-0 block overflow-hidden bg-muted">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={fallback} alt="" aria-hidden className={cn("absolute inset-0 h-full w-full object-cover", className)} />
      {usable && status !== "failed" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imageRef}
          src={src!}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          // Many publishers block pictures requested from another site's pages; without the
          // referrer the request looks like a direct visit and is served.
          referrerPolicy="no-referrer"
          onLoad={(event) => check(event.currentTarget)}
          onError={() => setStatus("failed")}
          className={cn(
            "absolute inset-0 h-full w-full object-cover transition-opacity duration-300",
            status === "loaded" ? "opacity-100" : "opacity-0",
            className,
          )}
        />
      ) : null}
    </span>
  )
}
