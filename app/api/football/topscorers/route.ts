import { NextResponse } from "next/server"

import { getPlayerLeaderboards } from "@/lib/server/player-leaderboards"
import { getThaiPlayerNames } from "@/lib/server/player-names-th"
import { resolveTeamLogo } from "@/lib/team-logos"

import { footballService } from "../service"

const playerPhotoOverrides: Record<string, string> = {
  "1100": "/players/haaland.webp",
  "306": "/mohamed-salah-action.png",
  "2864": "/players/isak.jpg",
  "152982": "/players/palmer.webp",
}

function resolvePlayerPhoto(playerId?: string, fallbackPhoto?: string) {
  if (playerId && playerPhotoOverrides[playerId]) {
    return playerPhotoOverrides[playerId]
  }

  return fallbackPhoto || ""
}

export async function GET() {
  try {
    const raw = await footballService.getTopScorers()
    // Match events only carry short names ("E. Haaland"); the leaderboards know full names and photos.
    const boards = await getPlayerLeaderboards().catch(() => null)
    const known = new Map(Object.values(boards || {}).flat().map((entry) => [entry.id, entry]))
    const scorers = raw.map((item: any) => {
      const entry = known.get(String(item.id))
      return entry ? { ...item, name: entry.name, photo: entry.photo || item.photo } : item
    })
    const thaiNames = await getThaiPlayerNames(scorers.slice(0, 20).map((item: any) => String(item.name || ""))).catch(
      () => ({}) as Record<string, string>,
    )

    const formattedScorers = scorers.slice(0, 20).map((item: any) => {
      const id = String(item.id || "")

      return {
        teamName: String(item.teamName || ""),
        player: {
          id,
          name: item.name || "",
          photo: resolvePlayerPhoto(id, item.photo || ""),
          nationality: item.nationality || "",
          age: null,
        },
        statistics: [
          {
            team: {
              id: "",
              name: item.teamNameThai || item.teamName || "",
              logo: item.teamLogo || resolveTeamLogo(item.teamId, ""),
            },
            games: {
              appearences: 0,
              position: "",
              rating: "0",
            },
            goals: {
              total: item.goals || 0,
              assists: 0,
            },
          },
        ],
      }
    })

    return NextResponse.json({
      data: formattedScorers,
      players: formattedScorers.map((item: any) => ({
        id: item.player.id,
        name: item.player.name,
        nameTh: thaiNames[item.player.name] || "",
        photo: item.player.photo,
        goals: item.statistics[0]?.goals?.total || 0,
        teamName: item.teamName,
        teamNameThai: item.statistics[0]?.team?.name || "",
        teamLogo: item.statistics[0]?.team?.logo || "",
      })),
      source: "internal-football-service",
    })
  } catch (error) {
    return NextResponse.json(
      {
        data: [],
        players: [],
        source: "error",
        error: error instanceof Error ? error.message : "Failed to fetch top scorers",
      },
      { status: 500 },
    )
  }
}
