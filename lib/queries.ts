import { createPublicClient as createClient } from '@/lib/supabase/public'
import type {
  League,
  Season,
  Article,
  TimelineEvent,
  Matchday,
  Match,
  DashboardData,
  ManagerWithTeam,
  Manager,
  Team,
  StandingsHistoryWithManager,
  MatchResult,
  DashboardMatchDataStatus,
  ValidatedMatchRow,
  ManagerCard,
  SeasonRecap,
} from '@/lib/types'
import { computeStandingsHistoryFromMatches, maxMatchdayFromMatches } from '@/lib/compute-standings-from-matches'
import { validateSeasonMatchResults } from '@/lib/match-results-validation'
import {
  getLoreForCoach,
  getManagerSeasonCount,
  getPalmarèsCountsForTeam,
  normalizeTeamName,
  PALMARES,
} from '@/lib/league-lore'
import type { BonusHighlightBlock } from '@/lib/types'
import {
  computeMatchdayBonusHighlight,
  type MatchBonusRecord,
} from '@/lib/matchday-narrative'
import type { MatchEventRecord } from '@/lib/match-events'
import { OFFICIAL_BONUS_TYPES } from '@/lib/official-bonuses'

/** Options for loading dashboard data (multi-league ready). */
export type GetDashboardDataOptions = {
  /** When set, loads that league by `slug`. When omitted, uses default resolution (see `resolveDashboardLeague`). */
  leagueSlug?: string | null
}

export async function listLeagues(): Promise<League[]> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('leagues')
    .select('*')
    .order('name', { ascending: true })

  if (error) {
    console.error('Error listing leagues:', error)
    return []
  }

  return (data ?? []) as League[]
}

export async function getLeagueBySlug(slug: string): Promise<League | null> {
  const trimmed = slug.trim()
  if (!trimmed) return null

  const supabase = await createClient()

  const { data, error } = await supabase
    .from('leagues')
    .select('*')
    .eq('slug', trimmed)
    .maybeSingle()

  if (error) {
    console.error('Error fetching league by slug:', error)
    return null
  }

  return data as League | null
}

/**
 * Resolves which league to show on the dashboard.
 * - With `leagueSlug`: that league only (if it exists).
 * - Without: all leagues loaded, then `NEXT_PUBLIC_DEFAULT_LEAGUE_SLUG` if set, otherwise first by name.
 */
export async function resolveDashboardLeague(leagueSlug?: string | null): Promise<League | null> {
  if (leagueSlug != null && String(leagueSlug).trim() !== '') {
    return getLeagueBySlug(String(leagueSlug))
  }

  const leagues = await listLeagues()
  if (leagues.length === 0) return null

  const preferred = process.env.NEXT_PUBLIC_DEFAULT_LEAGUE_SLUG?.trim()
  if (preferred) {
    const match = leagues.find((l) => l.slug === preferred)
    if (match) return match
  }

  return leagues[0]
}

const SEASON_SELECT = 'id, name, is_current, is_finished, league_id, total_matchdays'

export function getTotalMatchdaysFromSeason(season: Season | null): number | null {
  return season?.total_matchdays ?? null
}

function hasCompleteScore(row: Pick<MatchResult, 'home_score' | 'away_score'>): boolean {
  return row.home_score != null && row.away_score != null
}

export async function getCurrentSeason(leagueId: string): Promise<Season | null> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('seasons')
    .select(SEASON_SELECT)
    .eq('league_id', leagueId)
    .eq('is_current', true)
    .limit(1)
    .maybeSingle()

  if (error) {
    console.error('Error fetching current season:', error)
  }

  if (data) return data as Season

  const { data: fallback, error: fallbackError } = await supabase
    .from('seasons')
    .select(SEASON_SELECT)
    .eq('league_id', leagueId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (fallbackError) {
    console.error('Error fetching fallback season:', fallbackError)
    return null
  }

  return fallback as Season | null
}

export async function getSeasonsForLeague(leagueId: string): Promise<Season[]> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('seasons')
    .select(SEASON_SELECT)
    .eq('league_id', leagueId)
    .order('is_current', { ascending: false })
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Error fetching seasons for league:', error)
    return []
  }

  return (data ?? []) as Season[]
}

export async function getSeasonByIdForLeague(
  leagueId: string,
  seasonId: string
): Promise<Season | null> {
  const sid = seasonId.trim()
  if (!sid) return null

  const supabase = await createClient()

  const { data, error } = await supabase
    .from('seasons')
    .select(SEASON_SELECT)
    .eq('league_id', leagueId)
    .eq('id', sid)
    .maybeSingle()

  if (error) {
    console.error('Error fetching season by id for league:', error)
    return null
  }

  return data as Season | null
}

/** Participants de la saison ; le rattachement historique du manager ne filtre jamais l'effectif. */
export async function getManagers(leagueId: string, seasonId: string): Promise<ManagerWithTeam[]> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('teams')
    .select('*, manager:managers!inner(*), season:seasons!inner(league_id, league:leagues!inner(slug))')
    .eq('season_id', seasonId)
    .eq('season.league_id', leagueId)

  if (error) {
    console.error('Error fetching season participants:', error)
    return []
  }

  type ParticipantRow = Team & {
    manager: Manager
    season: { league_id: string; league: { slug: string } }
  }

  return ((data ?? []) as unknown as ParticipantRow[])
    .map(({ manager, season, ...team }): ManagerWithTeam => ({
      ...manager,
      team,
      seasonLeague: season.league.slug === 'jakattak_ligue1' ? 'L1'
        : season.league.slug === 'jakattak_ligue2' ? 'L2' : null,
    }))
    .sort((a, b) => (a.display_name ?? a.name).localeCompare(b.display_name ?? b.name))
}

/**
 * @legacy Table `standings_history` — **non utilisée par le dashboard** (`/ligue/[slug]`).
 * Conservée pour scripts de migration ou outils externes uniquement.
 */
export async function getStandingsHistory(seasonId: string): Promise<StandingsHistoryWithManager[]> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('standings_history')
    .select(`
      *,
      manager:managers(*)
    `)
    .eq('season_id', seasonId)
    .order('matchday_number', { ascending: true })

  if (error) {
    console.error('Error fetching standings history:', error)
    return []
  }

  return (data || []) as StandingsHistoryWithManager[]
}

type PalmarèsCounts = ManagerCard['palmares']

/**
 * Lore nominative (carte managers) — comparaison sur `identity_label` normalisé.
 */
function namedManagerLoreDescription(teamName: string, palmares: PalmarèsCounts): string | null {
  const n = normalizeTeamName(teamName)
  if (n === normalizeTeamName('Jakattak')) {
    return 'Le Fondateur, exilé en L2 en S7, de retour pour récupérer son trône.'
  }
  if (n === normalizeTeamName('Golden Roosters')) {
    const titles = palmares.l1Titles
    if (titles >= 6) {
      return `${titles} titres. La dynastie Rolandesque est immortelle. La ligue leur appartient.`
    }
    return `${titles} titres, une domination sans partage. La dynastie Rolandesque plane encore sur chaque journée de championnat.`
  }
  if (n === normalizeTeamName('Deepblue')) {
    return "Yo-yo perpétuel entre L1 et L2. La régularité n'est pas son fort."
  }
  if (n === normalizeTeamName('Bab olympique')) {
    return "Premier champion de l'histoire, le fantôme du passé cherche son retour en L1."
  }
  if (n === normalizeTeamName('Madinviet')) {
    return "Champion en S8, relégué en S9. Est-ce une anomalie statistique ou un champion déchu qui aura sa revanche ?"
  }
  return null
}

/**
 * Phrase d’accroche (1 ligne) pour la carte manager — règles éditoriales JAKATTAK.
 * `managerIndex` = position dans le tableau **trié** (L1 par rang, puis L2 par rang).
 */
function buildManagerLoreDescription(
  teamName: string,
  palmares: PalmarèsCounts,
  coachName: string,
  managerIndex: number
): string {
  const named = namedManagerLoreDescription(teamName, palmares)
  if (named) return named

  const seasonsPlayed = getManagerSeasonCount(teamName, PALMARES)
  const even = managerIndex % 2 === 0

  if (palmares.l1Titles >= 1) {
    return even
      ? "Champion de L1. La preuve que les outsiders peuvent aussi écrire l'histoire."
      : "Un titre L1 au palmarès. Pas le plus attendu, mais le plus mérité."
  }

  if (palmares.l2Titles >= 1 && palmares.l1Titles === 0) {
    return even
      ? 'Un titre L2 en poche. Le vrai défi commence en L1.'
      : "Le titre L2, c'est fait. Maintenant il faut confirmer là où ça compte vraiment."
  }

  if (seasonsPlayed >= 3 && palmares.l1Titles === 0 && palmares.l2Titles === 0) {
    return even
      ? "Pour l'instant, la salle des trophées sert surtout de débarras."
      : 'Le trophée se fait attendre. La vitrine est prête mais prend la poussière.'
  }

  if (seasonsPlayed <= 2 && palmares.l1Titles === 0 && palmares.l2Titles === 0) {
    return even
      ? `${coachName} construit sa légende, journée après journée.`
      : 'Toujours en quête du premier sacre.'
  }

  return even
    ? `${coachName} construit sa légende, journée après journée.`
    : 'Toujours en quête du premier sacre.'
}

function compareManagerCardsForDisplay(a: ManagerCard, b: ManagerCard): number {
  if (a.currentLeague !== b.currentLeague) {
    return a.currentLeague === 'L1' ? -1 : 1
  }
  const ra = a.rank
  const rb = b.rank
  if (ra === null && rb === null) return 0
  if (ra === null) return 1
  if (rb === null) return -1
  return ra - rb
}

function sortManagerCardsForDisplay(cards: ManagerCard[]): ManagerCard[] {
  return [...cards].sort(compareManagerCardsForDisplay)
}

function finalizeManagerCardLoreDescriptions(sortedCards: ManagerCard[]): ManagerCard[] {
  return sortedCards.map((m, index) => ({
    ...m,
    loreDescription: buildManagerLoreDescription(m.loreTeamName, m.palmares, m.coachName, index),
  }))
}

/**
 * Managers de la ligue avec stats **de la dernière journée déjà jouée** (dérivées des matchs
 * validés, comme le dashboard — cohérent avec `computeStandingsHistoryFromMatches`).
 * Si `season.is_finished === true`, le palmarès est augmenté dynamiquement des résultats finaux
 * de la saison courante (rang 1 L1 → +1 titre L1, bas du tableau L1 → +1 relégation, etc.).
 */
export async function getManagersWithStats(
  seasonId: string,
  leagueId: string,
  season?: Season | null
): Promise<ManagerCard[]> {
  const managers = await getManagers(leagueId, seasonId)
  const bundle = await getMatchResults(seasonId)
  const { rows: matchResults, error: loadError } = bundle

  const recap = season?.is_finished === true ? await getSeasonRecap(seasonId) : null

  const lastByManager = new Map<string, StandingsHistoryWithManager>()

  if (!loadError && matchResults.length > 0) {
    const { issues, validRows } = validateSeasonMatchResults(managers, matchResults)
    if (issues.length === 0 && validRows.length > 0) {
      const standings = computeStandingsHistoryFromMatches(seasonId, managers, validRows)
      const lastMd = maxMatchdayFromMatches(validRows)
      if (lastMd > 0) {
        for (const r of standings) {
          if (r.matchday_number === lastMd) {
            lastByManager.set(r.manager_id, r)
          }
        }
      }
    }
  }

  const cards = managers.flatMap((m): ManagerCard[] => {
    const currentLeague = m.seasonLeague
    if (!currentLeague) return []
    const coachName = m.display_name ?? m.name
    const teamName = (m.team?.name ?? '').trim()
    const loreTeamName = (m.identity_label ?? '').trim() || teamName
    const row = lastByManager.get(m.id)
    const palmares = { ...getPalmarèsCountsForTeam(loreTeamName) }

    if (recap) {
      if (recap.l1Champion?.id === m.id) palmares.l1Titles++
      if (recap.l1Relegated.some((r) => r.id === m.id)) palmares.relegations++
      if (recap.l2Champion?.id === m.id) palmares.l2Titles++
      if (recap.l2Promoted.some((r) => r.id === m.id)) palmares.promotions++
    }

    return [{
      id: m.id,
      name: m.name,
      coachName,
      teamName,
      loreTeamName,
      currentLeague,
      rank: row?.rank ?? null,
      points: row?.points ?? null,
      goalsFor: row?.goals_for ?? null,
      goalsAgainst: row?.goals_against ?? null,
      matchesPlayed: row?.matches_played ?? null,
      form: row?.form ?? null,
      winStreak: row?.win_streak ?? 0,
      loseStreak: row?.lose_streak ?? 0,
      loreTag: getLoreForCoach(loreTeamName),
      loreDescription: null,
      palmares,
    }]
  })

  return finalizeManagerCardLoreDescriptions(sortManagerCardsForDisplay(cards))
}

/** Slugs Supabase des deux divisions JAKATTAK (page `/managers` multiligue). */
const ALL_MANAGERS_LEAGUE_SLUGS = ['jakattak_ligue1', 'jakattak_ligue2'] as const

/**
 * Tous les managers L1 + L2 : stats par ligue (saison courante de chaque slug),
 * `currentLeague` issu de la ligue de la saison de chaque équipe.
 * Tri : L1 d’abord par rang, puis L2 par rang ; rangs absents en dernier dans chaque groupe.
 */
export async function getAllManagersWithStats(): Promise<ManagerCard[]> {
  const chunks = await Promise.all(
    ALL_MANAGERS_LEAGUE_SLUGS.map(async (slug) => {
      const league = await getLeagueBySlug(slug)
      if (!league) return [] as ManagerCard[]
      const season = await getCurrentSeason(league.id)
      if (!season) return [] as ManagerCard[]
      return getManagersWithStats(season.id, league.id, season)
    })
  )

  const merged = chunks.flat()
  const sorted = sortManagerCardsForDisplay(merged)
  return finalizeManagerCardLoreDescriptions(sorted)
}

/**
 * Source de vérité : table **`matches`**, filtrée par saison via **`matchdays`**.
 * Schéma réel : `matches.matchday_id` → `matchdays.id`, `matchdays.season_id` → saison courante.
 * `matchday_number` est résolu depuis `matchdays.number` (pas de colonne `season_id` sur `matches`).
 */
export async function getMatchResults(seasonId: string): Promise<{
  rows: MatchResult[]
  error: string | null
}> {
  const supabase = await createClient()

  const { data: seasonMatchdays, error: mdError } = await supabase
    .from('matchdays')
    .select('id, number')
    .eq('season_id', seasonId)
    .order('number', { ascending: true })

  if (mdError) {
    console.error('Error fetching matchdays for season:', mdError)
    return { rows: [], error: mdError.message || String(mdError) }
  }

  const mds = seasonMatchdays ?? []
  const numberByMatchdayId = new Map(mds.map((m) => [m.id, m.number]))
  const matchdayIds = mds.map((m) => m.id)

  if (matchdayIds.length === 0) {
    return { rows: [], error: null }
  }

  const { data: rawMatches, error: mError } = await supabase
    .from('matches')
    .select('id, matchday_id, home_team_id, away_team_id, home_score, away_score, created_at')
    .in('matchday_id', matchdayIds)

  if (mError) {
    console.error('Error fetching matches:', mError)
    return { rows: [], error: mError.message || String(mError) }
  }

  const rows: MatchResult[] = (rawMatches ?? []).map((m) => {
    const n = numberByMatchdayId.get(m.matchday_id)
    return {
      id: m.id,
      matchday_id: m.matchday_id,
      matchday_number: typeof n === 'number' && Number.isFinite(n) ? n : 0,
      home_team_id: m.home_team_id,
      away_team_id: m.away_team_id,
      home_score: m.home_score != null ? Number(m.home_score) : null,
      away_score: m.away_score != null ? Number(m.away_score) : null,
      created_at: m.created_at ?? null,
    }
  })

  rows.sort((a, b) => {
    if (a.matchday_number !== b.matchday_number) return a.matchday_number - b.matchday_number
    return a.id.localeCompare(b.id)
  })

  return { rows, error: null }
}

/** Bonus MPG liés à des matchs (lecture anon via RLS). */
export async function getMatchBonusesForMatchIds(matchIds: string[]): Promise<MatchBonusRecord[]> {
  if (matchIds.length === 0) return []

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('match_bonuses')
    .select('match_id, manager_id, bonus_type, bonus_outcome, created_at, highlight')
    .in('match_id', matchIds)
    .in('bonus_type', [...OFFICIAL_BONUS_TYPES])

  if (error) {
    console.error('Error fetching match_bonuses:', error)
    return []
  }

  return (data ?? []) as MatchBonusRecord[]
}

/** Bonus mis en avant pour la synthèse (`highlight = true`). */
export async function getHighlightedMatchBonusesForMatchIds(matchIds: string[]): Promise<MatchBonusRecord[]> {
  if (matchIds.length === 0) return []

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('match_bonuses')
    .select('match_id, manager_id, bonus_type, bonus_outcome, created_at, highlight')
    .in('match_id', matchIds)
    .eq('highlight', true)
    .in('bonus_type', [...OFFICIAL_BONUS_TYPES])

  if (error) {
    console.error('Error fetching highlighted match_bonuses:', error)
    return []
  }

  return (data ?? []) as MatchBonusRecord[]
}

/** Événements complémentaires mis en avant, indépendants du bonus MPG. */
export async function getHighlightedMatchEventsForMatchIds(matchIds: string[]): Promise<MatchEventRecord[]> {
  if (matchIds.length === 0) return []

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('match_events')
    .select('id, match_id, team_id, manager_id, event_type, highlight, created_at')
    .in('match_id', matchIds)
    .eq('highlight', true)
    .eq('is_active', true)

  if (error) {
    if (error.code === 'PGRST205') {
      // Garder les anciens coachings en Une tant que la migration n'a pas été appliquée.
      const { data: legacy, error: legacyError } = await supabase
        .from('match_bonuses')
        .select('id, match_id, manager_id, bonus_outcome, highlight, created_at')
        .in('match_id', matchIds)
        .eq('bonus_type', 'coaching')
        .eq('highlight', true)
      if (legacyError) {
        console.error('Error fetching legacy coaching events:', legacyError)
        return []
      }
      const eventTypes = {
        coaching_winning: 'coaching_goal',
        coaching_winning_despite_scorer_out: 'coaching_scorer_out_win',
        coaching_losing: 'coaching_scorer_out_loss',
      } as const
      return (legacy ?? []).flatMap((row) => {
        const eventType = eventTypes[row.bonus_outcome as keyof typeof eventTypes]
        return eventType ? [{
          id: row.id,
          match_id: row.match_id,
          team_id: '',
          manager_id: row.manager_id,
          event_type: eventType,
          highlight: true,
          created_at: row.created_at,
        }] : []
      })
    }
    console.error('Error fetching match_events:', error)
    return []
  }

  return (data ?? []) as MatchEventRecord[]
}

export async function getArticles(seasonId: string): Promise<Article[]> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('articles')
    .select('*')
    .eq('season_id', seasonId)
    .order('published_at', { ascending: false })
    .limit(10)

  if (error) {
    console.error('Error fetching articles:', error)
    return []
  }

  return (data || []) as Article[]
}

export async function getTimelineEvents(seasonId: string): Promise<TimelineEvent[]> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('timeline_events')
    .select('*')
    .eq('season_id', seasonId)
    .order('matchday_number', { ascending: true })

  if (error) {
    console.error('Error fetching timeline events:', error)
    return []
  }

  return (data || []) as TimelineEvent[]
}

/**
 * Liste des journées d’une saison (utilitaire / hors `getDashboardData`).
 * Le dashboard résout les matchs via la même table en interne dans `getMatchResults`.
 */
export async function getMatchdays(seasonId: string): Promise<Matchday[]> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('matchdays')
    .select('*')
    .eq('season_id', seasonId)
    .order('number', { ascending: true })

  if (error) {
    console.error('Error fetching matchdays:', error)
    return []
  }

  return (data || []) as Matchday[]
}

export async function getMatchdayBySeasonAndNumber(
  seasonId: string,
  number: number
): Promise<Matchday | null> {
  if (!Number.isFinite(number) || number < 1) return null

  const supabase = await createClient()

  const { data, error } = await supabase
    .from('matchdays')
    .select('*')
    .eq('season_id', seasonId)
    .eq('number', number)
    .maybeSingle()

  if (error) {
    console.error('Error fetching matchday by season and number:', error)
    return null
  }

  return data as Matchday | null
}

/** Journée avec matchs embarqués (requête unique `matchdays` + `matches`). */
export type MatchdayWithMatches = Matchday & { matches: Match[] }

/** PostgREST peut renvoyer un seul enfant comme objet au lieu d’un tableau. */
function normalizeEmbeddedMatches(raw: unknown): Match[] {
  if (raw == null) return []
  if (Array.isArray(raw)) return raw as Match[]
  if (typeof raw === 'object') return [raw as Match]
  return []
}

/**
 * Toutes les journées d’une saison avec leurs matchs.
 * Essaie d’abord un embed `matchdays → matches` via la FK **`matches.matchday_id`** (comme `getMatchResults`).
 * Si l’embed échoue (relation non exposée, autre nom de contrainte, etc.), repli sur le même schéma que
 * `getMatchResults` : `matchdays` puis `matches` avec `.in('matchday_id', …)`.
 */
export async function getMatchdaysWithMatchesForSeason(
  seasonId: string
): Promise<{ matchdays: MatchdayWithMatches[]; error: string | null }> {
  const supabase = await createClient()

  const matchColumns =
    'id, matchday_id, home_team_id, away_team_id, home_score, away_score, created_at'

  const embedded = await supabase
    .from('matchdays')
    .select(`*, matches ( ${matchColumns} )`)
    .eq('season_id', seasonId)
    .order('number', { ascending: false })

  if (!embedded.error && embedded.data) {
    const matchdays: MatchdayWithMatches[] = embedded.data.map((row) => {
      const raw = row as Matchday & { matches?: unknown }
      const { matches: embeddedRaw, ...md } = raw
      return {
        ...(md as Matchday),
        matches: normalizeEmbeddedMatches(embeddedRaw),
      }
    })
    return { matchdays, error: null }
  }

  if (embedded.error) {
    console.warn(
      'matchdays+matches embed indisponible, repli sur requêtes séparées (matchday_id) :',
      embedded.error.message
    )
  }

  const { data: mdsRaw, error: mdErr } = await supabase
    .from('matchdays')
    .select('*')
    .eq('season_id', seasonId)
    .order('number', { ascending: false })

  if (mdErr) {
    console.error('Error fetching matchdays (historique fallback):', mdErr)
    return {
      matchdays: [],
      error: embedded.error?.message ?? mdErr.message,
    }
  }

  const mds = (mdsRaw ?? []) as Matchday[]
  const matchdayIds = mds.map((m) => m.id)
  if (matchdayIds.length === 0) {
    return { matchdays: [], error: null }
  }

  const { data: matchesRaw, error: mErr } = await supabase
    .from('matches')
    .select(matchColumns)
    .in('matchday_id', matchdayIds)

  if (mErr) {
    console.error('Error fetching matches (historique fallback):', mErr)
    return { matchdays: [], error: mErr.message }
  }

  const byMd = new Map<string, Match[]>()
  for (const row of matchesRaw ?? []) {
    const m = row as Match
    const id = m.matchday_id
    if (!byMd.has(id)) byMd.set(id, [])
    byMd.get(id)!.push(m)
  }

  const matchdays: MatchdayWithMatches[] = mds.map((md) => ({
    ...md,
    matches: byMd.get(md.id) ?? [],
  }))

  return { matchdays, error: null }
}

/**
 * Punchline éditoriale (table `punchlines` : `season_id`, `matchday_number`, `text`).
 */
export async function getPunchlineForSeasonMatchday(
  seasonId: string,
  matchdayNumber: number
): Promise<string | null> {
  const sid = seasonId?.trim()
  if (!sid || !Number.isFinite(matchdayNumber) || matchdayNumber < 1) return null

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('punchlines')
    .select('text')
    .eq('season_id', sid)
    .eq('matchday_number', matchdayNumber)
    .limit(1)
    .maybeSingle()

  if (error) {
    return null
  }

  const row = data as { text?: string } | null
  const t = row?.text
  return typeof t === 'string' && t.trim() !== '' ? t.trim() : null
}

export async function getMatchesForMatchday(matchdayId: string): Promise<Match[]> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('matches')
    .select('*')
    .eq('matchday_id', matchdayId)
    .order('created_at', { ascending: true })

  if (error) {
    console.error('Error fetching matches for matchday:', error)
    return []
  }

  return (data ?? []).map((m) => ({
    id: m.id,
    matchday_id: m.matchday_id,
    home_team_id: m.home_team_id,
    away_team_id: m.away_team_id,
    home_score: m.home_score != null ? Number(m.home_score) : null,
    away_score: m.away_score != null ? Number(m.away_score) : null,
    summary: m.summary ?? null,
    hero_name: m.hero_name ?? null,
    flop_name: m.flop_name ?? null,
    created_at: m.created_at ?? null,
  })) as Match[]
}

export type MatchdayEpisodePageData = {
  league: League
  season: Season
  matchday: Matchday
  /** Numéros de journée présents dans `matchdays` pour cette saison (triés), pour la navigation épisode. */
  navMatchdayNumbers: number[]
  managers: ManagerWithTeam[]
  matchesForMatchday: Match[]
  validatedMatchRows: ValidatedMatchRow[]
  standingsHistory: StandingsHistoryWithManager[]
  matchDataStatus: DashboardMatchDataStatus
  matchDataIssues: string[]
  matchesLoadError: string | null
  bonusHighlight: BonusHighlightBlock | null
}

/**
 * Données pour la page épisode `/ligue/[slug]/j/[matchday]`.
 * Retourne `null` si la ligue, la saison courante ou la journée (numéro dans la saison) n’existe pas.
 */
export async function getMatchdayEpisodePageData(
  leagueSlug: string,
  matchdayNumber: number,
  options: { seasonId?: string | null } = {}
): Promise<MatchdayEpisodePageData | null> {
  const league = await getLeagueBySlug(leagueSlug)
  if (!league) return null

  const season = options.seasonId
    ? await getSeasonByIdForLeague(league.id, options.seasonId)
    : await getCurrentSeason(league.id)
  if (!season) return null

  const matchday = await getMatchdayBySeasonAndNumber(season.id, matchdayNumber)
  if (!matchday) return null

  const [managers, matchBundle, matchesForMatchday, seasonMatchdays] = await Promise.all([
    getManagers(league.id, season.id),
    getMatchResults(season.id),
    getMatchesForMatchday(matchday.id),
    getMatchdays(season.id),
  ])

  const navMatchdayNumbers = [...new Set(seasonMatchdays.map((m) => m.number))]
    .filter((n) => Number.isFinite(n) && n >= 1)
    .sort((a, b) => a - b)

  const { rows: matchResults, error: matchesLoadError } = matchBundle

  let matchDataStatus: DashboardMatchDataStatus = 'empty'
  let matchDataIssues: string[] = []
  let validatedMatchRows: ValidatedMatchRow[] = []
  let standingsHistory: StandingsHistoryWithManager[] = []

  if (matchesLoadError) {
    matchDataStatus = 'load_error'
    matchDataIssues = [
      `Impossible de charger les résultats (tables « matchdays » / « matches »). Détail : ${matchesLoadError}`,
    ]
  } else if (matchResults.length === 0) {
    matchDataStatus = 'empty'
  } else {
    const { issues, validRows } = validateSeasonMatchResults(managers, matchResults)
    if (issues.length > 0) {
      matchDataStatus = 'invalid'
      matchDataIssues = issues
    } else {
      matchDataStatus = 'ready'
      validatedMatchRows = validRows
      standingsHistory = computeStandingsHistoryFromMatches(season.id, managers, validatedMatchRows)
    }
  }

  const matchIds = matchesForMatchday.map((m) => m.id)
  const [bonusRows, eventRows] = await Promise.all([
    getHighlightedMatchBonusesForMatchIds(matchIds),
    getHighlightedMatchEventsForMatchIds(matchIds),
  ])
  const bonusHighlight = computeMatchdayBonusHighlight(bonusRows, managers, eventRows)

  return {
    league,
    season,
    matchday,
    navMatchdayNumbers,
    managers,
    matchesForMatchday,
    validatedMatchRows,
    standingsHistory,
    matchDataStatus,
    matchDataIssues,
    matchesLoadError,
    bonusHighlight,
  }
}

/** @legacy Non utilisé par `getDashboardData` ; calendrier éditorial optionnel hors scope dashboard. */
export async function getCurrentMatchday(seasonId: string): Promise<Matchday | null> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('matchdays')
    .select('*')
    .eq('season_id', seasonId)
    .in('status', ['completed', 'in_progress'])
    .order('number', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    console.error('Error fetching current matchday:', error)
  }

  if (data) return data as Matchday

  const { data: fallback, error: fallbackError } = await supabase
    .from('matchdays')
    .select('*')
    .eq('season_id', seasonId)
    .order('number', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (fallbackError) {
    console.error('Error fetching fallback matchday:', fallbackError)
    return null
  }

  return fallback as Matchday | null
}

function normalizeDashboardOptions(
  leagueSlugOrOptions?: string | GetDashboardDataOptions | null
): string | null | undefined {
  if (leagueSlugOrOptions == null) return undefined
  if (typeof leagueSlugOrOptions === 'string') return leagueSlugOrOptions
  return leagueSlugOrOptions.leagueSlug ?? undefined
}

function emptyDashboard(
  allLeagues: League[],
  overrides: Partial<Omit<DashboardData, 'allLeagues'>> = {}
): DashboardData {
  return {
    league: null,
    season: null,
    allLeagues,
    managers: [],
    standingsHistory: [],
    matchResults: [],
    validatedMatchRows: [],
    matchDataStatus: 'empty',
    matchDataIssues: [],
    matchesLoadError: null,
    articles: [],
    timelineEvents: [],
    currentMatchday: null,
    matchdayPunchlineFromTable: null,
    bonusHighlight: null,
    totalMatchdays: null,
    matchdayHighlightedBonuses: [],
    seasonRecap: null,
    ...overrides,
  }
}

/**
 * Charge le dashboard ligue. **Source de vérité : `matches`** via **`matchdays`** (même saison).
 * N’utilise pas `standings_history` en repli. `matchdays` sert à lier `matches` à la saison et à résoudre le numéro de J.
 *
 * Saisie hebdomadaire : `docs/WEEKLY_WORKFLOW.md` et route `/admin/match-results`.
 *
 * @param leagueSlugOrOptions — slug ou `{ leagueSlug }` ; sinon résolution par défaut (scripts).
 */
export async function getDashboardData(
  leagueSlugOrOptions?: string | GetDashboardDataOptions | null
): Promise<DashboardData> {
  const allLeagues = await listLeagues()
  const leagueSlug = normalizeDashboardOptions(leagueSlugOrOptions)
  const league = await resolveDashboardLeague(leagueSlug)

  if (!league) {
    return emptyDashboard(allLeagues)
  }

  const season = await getCurrentSeason(league.id)

  if (!season) {
    return emptyDashboard(allLeagues, { league, season: null })
  }

  const [managers, matchBundle, articles, timelineEvents] = await Promise.all([
    getManagers(league.id, season.id),
    getMatchResults(season.id),
    getArticles(season.id),
    getTimelineEvents(season.id),
  ])

  const { rows: matchResults, error: matchesLoadError } = matchBundle
  const playedMatchResults = matchResults.filter(hasCompleteScore)

  let matchDataStatus: DashboardMatchDataStatus = 'empty'
  let matchDataIssues: string[] = []
  let validatedMatchRows: ValidatedMatchRow[] = []
  let standingsHistory: StandingsHistoryWithManager[] = []
  let currentMatchday: Matchday | null = null
  let matchdayPunchlineFromTable: string | null = null
  let bonusHighlight: BonusHighlightBlock | null = null
  let matchdayHighlightedBonuses: Awaited<ReturnType<typeof getHighlightedMatchBonusesForMatchIds>> = []

  if (matchesLoadError) {
    matchDataStatus = 'load_error'
    matchDataIssues = [
      `Impossible de charger les résultats (tables « matchdays » / « matches »). Vérifiez le schéma, la migration SQL et les politiques RLS. Détail : ${matchesLoadError}`,
    ]
  } else if (playedMatchResults.length === 0) {
    matchDataStatus = 'empty'
  } else {
    const { issues, validRows } = validateSeasonMatchResults(managers, playedMatchResults)
    if (issues.length > 0) {
      matchDataStatus = 'invalid'
      matchDataIssues = issues
    } else {
      matchDataStatus = 'ready'
      validatedMatchRows = validRows
      standingsHistory = computeStandingsHistoryFromMatches(season.id, managers, validatedMatchRows)
      const n = maxMatchdayFromMatches(validatedMatchRows)
      if (n > 0) {
        const dbMd = await getMatchdayBySeasonAndNumber(season.id, n)
        currentMatchday =
          dbMd ??
          ({
            id: `derived-md-${season.id}`,
            season_id: season.id,
            number: n,
            title: null,
            status: 'completed',
            created_at: null,
          } as Matchday)
      }
    }
  }

  if (season && currentMatchday && currentMatchday.number >= 1) {
    matchdayPunchlineFromTable = await getPunchlineForSeasonMatchday(season.id, currentMatchday.number)
    const mdNum = currentMatchday.number
    const idsThisMd = playedMatchResults.filter((r) => r.matchday_number === mdNum).map((r) => r.id)
    const [bonusRows, eventRows] = await Promise.all([
      getHighlightedMatchBonusesForMatchIds(idsThisMd),
      getHighlightedMatchEventsForMatchIds(idsThisMd),
    ])
    matchdayHighlightedBonuses = bonusRows
    bonusHighlight = computeMatchdayBonusHighlight(bonusRows, managers, eventRows)
  }

  let seasonRecap: SeasonRecap | null = null
  if (season.is_finished === true) {
    seasonRecap = await getSeasonRecap(season.id)
  }

  return {
    league,
    season,
    allLeagues,
    managers,
    standingsHistory,
    matchResults,
    validatedMatchRows,
    matchDataStatus,
    matchDataIssues,
    matchesLoadError,
    articles,
    timelineEvents,
    currentMatchday,
    matchdayPunchlineFromTable,
    bonusHighlight,
    totalMatchdays: season.total_matchdays ?? null,
    matchdayHighlightedBonuses,
    seasonRecap,
  }
}

export async function getSeasonRecap(seasonId: string): Promise<SeasonRecap> {
  const empty: SeasonRecap = {
    l1Champion: null,
    l1RunnerUp: null,
    l1Relegated: [],
    l2Champion: null,
    l2Promoted: [],
    topScorer: null,
    bestDefense: null,
    biggestWin: null,
  }

  const supabase = await createClient()
  const { data: seasonRow } = await supabase
    .from('seasons')
    .select('league_id')
    .eq('id', seasonId)
    .maybeSingle()
  if (!seasonRow?.league_id) return empty

  const { data: leagueRow } = await supabase
    .from('leagues')
    .select('slug')
    .eq('id', seasonRow.league_id)
    .maybeSingle()
  const isL1 = leagueRow?.slug?.includes('ligue1') ?? false

  const managers = await getManagers(seasonRow.league_id, seasonId)
  if (managers.length === 0) return empty

  const { rows: matchResults, error } = await getMatchResults(seasonId)
  if (error || matchResults.length === 0) return empty

  const { issues, validRows } = validateSeasonMatchResults(managers, matchResults)
  if (issues.length > 0 || validRows.length === 0) return empty

  const standings = computeStandingsHistoryFromMatches(seasonId, managers, validRows)
  const lastMd = maxMatchdayFromMatches(validRows)
  const final = standings
    .filter((s) => s.matchday_number === lastMd)
    .sort((a, b) => a.rank - b.rank)

  const findMgr = (mid: string): import('@/lib/types').Manager | null =>
    managers.find((m) => m.id === mid) ?? null

  const rank1 = final[0] ? findMgr(final[0].manager_id) : null
  const rank2 = final[1] ? findMgr(final[1].manager_id) : null

  const l1Champion = isL1 ? rank1 : null
  const l1RunnerUp = isL1 ? rank2 : null
  const l1Relegated = isL1
    ? final
        .filter((s) => s.rank === 7 || s.rank === 8)
        .map((s) => findMgr(s.manager_id))
        .filter((m): m is import('@/lib/types').Manager => m !== null)
    : []

  const l2Champion = !isL1 ? rank1 : null
  const l2Promoted = !isL1
    ? final
        .filter((s) => s.rank === 1 || s.rank === 2)
        .map((s) => findMgr(s.manager_id))
        .filter((m): m is import('@/lib/types').Manager => m !== null)
    : []

  // Top scorer: highest goals_for in final standings
  const topScorerRow = final.reduce<typeof final[0] | null>((best, cur) => {
    if (!best) return cur
    return (cur.goals_for ?? 0) > (best.goals_for ?? 0) ? cur : best
  }, null)
  const topScorerMgr = topScorerRow ? findMgr(topScorerRow.manager_id) : null
  const topScorer = topScorerMgr && topScorerRow
    ? { manager: topScorerMgr, goals: topScorerRow.goals_for ?? 0 }
    : null

  // Best defense: lowest goals_against in final standings
  const bestDefRow = final.reduce<typeof final[0] | null>((best, cur) => {
    if (!best) return cur
    const g = cur.goals_against ?? Infinity
    const bg = best.goals_against ?? Infinity
    return g < bg ? cur : best
  }, null)
  const bestDefMgr = bestDefRow ? findMgr(bestDefRow.manager_id) : null
  const bestDefense = bestDefMgr && bestDefRow
    ? { manager: bestDefMgr, goalsAgainst: bestDefRow.goals_against ?? 0 }
    : null

  // Biggest win: highest goal margin
  let biggestWin: SeasonRecap['biggestWin'] = null
  let bestMargin = 0
  for (const row of validRows) {
    const margin = Math.abs(row.home_score - row.away_score)
    if (margin > bestMargin) {
      bestMargin = margin
      const hm = managers.find((m) => m.team?.id === row.home_team_id)
      const am = managers.find((m) => m.team?.id === row.away_team_id)
      biggestWin = {
        home: hm?.team?.name ?? hm?.name ?? '?',
        away: am?.team?.name ?? am?.name ?? '?',
        homeScore: row.home_score,
        awayScore: row.away_score,
      }
    }
  }

  return { l1Champion, l1RunnerUp, l1Relegated, l2Champion, l2Promoted, topScorer, bestDefense, biggestWin }
}
