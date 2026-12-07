// World Cup 2026 knockout fixtures. Shared by the prediction panel and /api/worldcup-prediction,
// so the server decides which teams a fixture id stands for (the client only sends the id).

export type FixtureRoundKey = "round32" | "round16" | "quarterfinals" | "semifinals" | "thirdplace" | "final"

export type FeaturedFixture = {
  id: string
  stage: string
  dateLabel: string
  venue: string
  home_team: string
  away_team: string
  neutral: boolean
  tournament_weight: number
  preview: {
    home: number
    draw: number
    away: number
  }
}

export const fixturesByRound: Record<FixtureRoundKey, FeaturedFixture[]> = {
  round32: [
    { id: "wc26-r32-bra-jpn", stage: "รอบ 32 ทีม", dateLabel: "June 29, 2026", venue: "Houston Stadium", home_team: "Brazil", away_team: "Japan", neutral: true, tournament_weight: 8, preview: { home: 54, draw: 24, away: 22 } },
    { id: "wc26-r32-ger-par", stage: "รอบ 32 ทีม", dateLabel: "June 29, 2026", venue: "Boston Stadium", home_team: "Germany", away_team: "Paraguay", neutral: true, tournament_weight: 8, preview: { home: 49, draw: 26, away: 25 } },
    { id: "wc26-r32-ned-mar", stage: "รอบ 32 ทีม", dateLabel: "June 29, 2026", venue: "Monterrey Stadium", home_team: "Netherlands", away_team: "Morocco", neutral: true, tournament_weight: 8, preview: { home: 37, draw: 30, away: 33 } },
    { id: "wc26-r32-civ-nor", stage: "รอบ 32 ทีม", dateLabel: "June 30, 2026", venue: "Dallas Stadium", home_team: "Ivory Coast", away_team: "Norway", neutral: true, tournament_weight: 8, preview: { home: 28, draw: 31, away: 41 } },
    { id: "wc26-r32-fra-swe", stage: "รอบ 32 ทีม", dateLabel: "June 30, 2026", venue: "New York/New Jersey Stadium", home_team: "France", away_team: "Sweden", neutral: true, tournament_weight: 8, preview: { home: 56, draw: 23, away: 21 } },
    { id: "wc26-r32-mex-ecu", stage: "รอบ 32 ทีม", dateLabel: "June 30, 2026", venue: "Mexico City Stadium", home_team: "Mexico", away_team: "Ecuador", neutral: false, tournament_weight: 8, preview: { home: 42, draw: 29, away: 29 } },
    { id: "wc26-r32-eng-cod", stage: "รอบ 32 ทีม", dateLabel: "July 1, 2026", venue: "Atlanta Stadium", home_team: "England", away_team: "DR Congo", neutral: true, tournament_weight: 8, preview: { home: 62, draw: 20, away: 18 } },
    { id: "wc26-r32-bel-sen", stage: "รอบ 32 ทีม", dateLabel: "July 1, 2026", venue: "Seattle Stadium", home_team: "Belgium", away_team: "Senegal", neutral: true, tournament_weight: 8, preview: { home: 43, draw: 28, away: 29 } },
    { id: "wc26-r32-usa-bih", stage: "รอบ 32 ทีม", dateLabel: "July 1, 2026", venue: "San Francisco Bay Stadium", home_team: "United States", away_team: "Bosnia and Herzegovina", neutral: false, tournament_weight: 8, preview: { home: 45, draw: 27, away: 28 } },
    { id: "wc26-r32-esp-aut", stage: "รอบ 32 ทีม", dateLabel: "July 2, 2026", venue: "Los Angeles Stadium", home_team: "Spain", away_team: "Austria", neutral: true, tournament_weight: 8, preview: { home: 58, draw: 22, away: 20 } },
    { id: "wc26-r32-por-cro", stage: "รอบ 32 ทีม", dateLabel: "July 2, 2026", venue: "Toronto Stadium", home_team: "Portugal", away_team: "Croatia", neutral: true, tournament_weight: 8, preview: { home: 39, draw: 30, away: 31 } },
    { id: "wc26-r32-sui-alg", stage: "รอบ 32 ทีม", dateLabel: "July 2, 2026", venue: "BC Place Vancouver", home_team: "Switzerland", away_team: "Algeria", neutral: true, tournament_weight: 8, preview: { home: 47, draw: 27, away: 26 } },
    { id: "wc26-r32-aus-egy", stage: "รอบ 32 ทีม", dateLabel: "July 3, 2026", venue: "Dallas Stadium", home_team: "Australia", away_team: "Egypt", neutral: true, tournament_weight: 8, preview: { home: 30, draw: 31, away: 39 } },
    { id: "wc26-r32-arg-cpv", stage: "รอบ 32 ทีม", dateLabel: "July 3, 2026", venue: "Miami Stadium", home_team: "Argentina", away_team: "Cabo Verde", neutral: true, tournament_weight: 8, preview: { home: 53, draw: 25, away: 22 } },
    { id: "wc26-r32-col-gha", stage: "รอบ 32 ทีม", dateLabel: "July 3, 2026", venue: "Kansas City Stadium", home_team: "Colombia", away_team: "Ghana", neutral: true, tournament_weight: 8, preview: { home: 46, draw: 28, away: 26 } },
  ],
  round16: [
    { id: "wc26-r16-mar-can", stage: "รอบ 16 ทีม", dateLabel: "July 4, 2026", venue: "Mexico City Stadium", home_team: "Morocco", away_team: "Canada", neutral: true, tournament_weight: 5, preview: { home: 38, draw: 28, away: 34 } },
    { id: "wc26-r16-fra-par", stage: "รอบ 16 ทีม", dateLabel: "July 4, 2026", venue: "New York/New Jersey Stadium", home_team: "France", away_team: "Paraguay", neutral: true, tournament_weight: 5, preview: { home: 53, draw: 25, away: 22 } },
    { id: "wc26-r16-bra-nor", stage: "รอบ 16 ทีม", dateLabel: "July 5, 2026", venue: "Houston Stadium", home_team: "Brazil", away_team: "Norway", neutral: true, tournament_weight: 5, preview: { home: 49, draw: 24, away: 27 } },
    { id: "wc26-r16-mex-eng", stage: "รอบ 16 ทีม", dateLabel: "July 5, 2026", venue: "Monterrey Stadium", home_team: "Mexico", away_team: "England", neutral: true, tournament_weight: 5, preview: { home: 27, draw: 29, away: 44 } },
    { id: "wc26-r16-usa-bel", stage: "รอบ 16 ทีม", dateLabel: "July 6, 2026", venue: "Atlanta Stadium", home_team: "United States", away_team: "Belgium", neutral: true, tournament_weight: 5, preview: { home: 31, draw: 30, away: 39 } },
    { id: "wc26-r16-por-esp", stage: "รอบ 16 ทีม", dateLabel: "July 6, 2026", venue: "Los Angeles Stadium", home_team: "Portugal", away_team: "Spain", neutral: true, tournament_weight: 5, preview: { home: 34, draw: 31, away: 35 } },
    { id: "wc26-r16-arg-egy", stage: "รอบ 16 ทีม", dateLabel: "July 7, 2026", venue: "Miami Stadium", home_team: "Argentina", away_team: "Egypt", neutral: true, tournament_weight: 5, preview: { home: 58, draw: 23, away: 19 } },
    { id: "wc26-r16-sui-col", stage: "รอบ 16 ทีม", dateLabel: "July 7, 2026", venue: "BC Place Vancouver", home_team: "Switzerland", away_team: "Colombia", neutral: true, tournament_weight: 5, preview: { home: 29, draw: 31, away: 40 } },
  ],
  quarterfinals: [
    { id: "wc26-qf-fra-mar", stage: "รอบ 8 ทีม", dateLabel: "July 9, 2026", venue: "Los Angeles Stadium", home_team: "France", away_team: "Morocco", neutral: true, tournament_weight: 5, preview: { home: 53, draw: 24, away: 23 } },
    { id: "wc26-qf-esp-bel", stage: "รอบ 8 ทีม", dateLabel: "July 10, 2026", venue: "Mexico City Stadium", home_team: "Spain", away_team: "Belgium", neutral: true, tournament_weight: 5, preview: { home: 46, draw: 27, away: 27 } },
    { id: "wc26-qf-eng-nor", stage: "รอบ 8 ทีม", dateLabel: "July 10, 2026", venue: "Atlanta Stadium", home_team: "Norway", away_team: "England", neutral: true, tournament_weight: 5, preview: { home: 19, draw: 24, away: 57 } },
    { id: "wc26-qf-arg-sui", stage: "รอบ 8 ทีม", dateLabel: "July 11, 2026", venue: "Miami Stadium", home_team: "Argentina", away_team: "Switzerland", neutral: true, tournament_weight: 5, preview: { home: 55, draw: 24, away: 21 } },
  ],
  semifinals: [
    { id: "wc26-sf-fra-esp", stage: "รอบ 4 ทีม", dateLabel: "July 14, 2026", venue: "Dallas Stadium", home_team: "France", away_team: "Spain", neutral: true, tournament_weight: 5, preview: { home: 44, draw: 28, away: 28 } },
    { id: "wc26-sf-eng-arg", stage: "รอบ 4 ทีม", dateLabel: "July 15, 2026", venue: "New York/New Jersey Stadium", home_team: "England", away_team: "Argentina", neutral: true, tournament_weight: 5, preview: { home: 31, draw: 29, away: 40 } },
  ],
  thirdplace: [
    { id: "wc26-3p-fra-eng", stage: "ชิงอันดับ 3", dateLabel: "July 18, 2026", venue: "Miami Stadium", home_team: "France", away_team: "England", neutral: true, tournament_weight: 5, preview: { home: 37, draw: 30, away: 33 } },
  ],
  final: [
    { id: "wc26-final-esp-arg", stage: "นัดชิงชนะเลิศ", dateLabel: "July 19, 2026", venue: "New York/New Jersey Stadium", home_team: "Spain", away_team: "Argentina", neutral: true, tournament_weight: 5, preview: { home: 34, draw: 29, away: 37 } },
  ],
}

export function findWorldCupFixture(id: string) {
  for (const fixtures of Object.values(fixturesByRound)) {
    const found = fixtures.find((fixture) => fixture.id === id)
    if (found) return found
  }
  return null
}

export function worldCupRoundName(id: string) {
  if (id.includes("-qf-")) return "QF"
  if (id.includes("-sf-")) return "SF"
  if (id.includes("-3p-")) return "Third Place"
  if (id.includes("-final-")) return "Final"
  return undefined
}
