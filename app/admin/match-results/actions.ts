"use server"

import { revalidatePath } from "next/cache"
import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"
import { getCurrentSeason, getLeagueBySlug, getSeasonByIdForLeague } from "@/lib/queries"
import { createServiceRoleClient } from "@/lib/supabase/admin"
import { getGazetteAdminId } from "@/lib/gazettes"
import { isMatchEventType } from "@/lib/match-events"
import { syncOfficialBonus, syncMatchEvents, type BonusInput, type EventInput } from "@/lib/match-entry-persistence"
import { isOfficialBonusType, OFFICIAL_BONUS_TYPES } from "@/lib/official-bonuses"

export type MatchEntryActionState = {
  ok: boolean
  message: string
  leagueSlug?: string
  matchdayNumber?: number
}

const MAX_BULK_ROWS = 40

async function ensureMatchdayId(
  supabase: SupabaseClient,
  seasonId: string,
  number: number
): Promise<{ id: string } | { error: string }> {
  const { data: existing, error: selErr } = await supabase
    .from("matchdays")
    .select("id")
    .eq("season_id", seasonId)
    .eq("number", number)
    .maybeSingle()

  if (selErr) {
    return { error: `Lecture des journées impossible : ${selErr.message}` }
  }
  if (existing?.id) {
    return { id: existing.id }
  }

  const { data: inserted, error: insErr } = await supabase
    .from("matchdays")
    .insert({
      season_id: seasonId,
      number,
      title: null,
      status: null,
    })
    .select("id")
    .single()

  if (!insErr && inserted?.id) {
    return { id: inserted.id }
  }

  const dup =
    insErr?.code === "23505" ||
    (typeof insErr?.message === "string" && /duplicate|unique/i.test(insErr.message))

  if (dup) {
    const { data: again, error: againErr } = await supabase
      .from("matchdays")
      .select("id")
      .eq("season_id", seasonId)
      .eq("number", number)
      .maybeSingle()
    if (againErr) {
      return { error: `Lecture des journées impossible : ${againErr.message}` }
    }
    if (again?.id) {
      return { id: again.id }
    }
  }

  return { error: insErr?.message ?? "Création de la journée impossible." }
}

async function upsertMatch(
  supabase: SupabaseClient,
  matchdayId: string,
  home_team_id: string,
  away_team_id: string,
  home_score: number,
  away_score: number
): Promise<{ error: string } | { ok: true; matchId: string }> {
  const { data, error } = await supabase
    .from("matches")
    .upsert(
      {
        matchday_id: matchdayId,
        home_team_id,
        away_team_id,
        home_score,
        away_score,
      },
      {
        onConflict: "matchday_id,home_team_id,away_team_id",
        ignoreDuplicates: false,
      }
    )
    .select("id")
    .single()

  if (error || !data?.id) {
    return { error: error?.message ?? "Enregistrement du match impossible." }
  }
  return { ok: true, matchId: data.id }
}

const STANDARD_BONUS_OUTCOMES = new Set(["win", "loss_or_draw"])
const MIROIR_OUTCOMES = new Set(["mirror_wasted", "mirror_genius", "mirror_draw", "mirror_loss"])
const VALISE_OUTCOMES = new Set(["valise_decisive", "valise_loss", "valise_win_anyway", "no_goal_but_win", "no_goal_to_cancel"])

function isValidBonusOutcome(bonusType: string, outcome: string): boolean {
  const t = bonusType.toLowerCase()
  const o = outcome.toLowerCase()
  if (!isOfficialBonusType(t)) return false
  if (t === "miroir") return MIROIR_OUTCOMES.has(o)
  if (t === "valise_nanard") return VALISE_OUTCOMES.has(o)
  return STANDARD_BONUS_OUTCOMES.has(o)
}

function parseEvents(formData: FormData, side: "home" | "away", rowIndex: number): EventInput[] | { error: string } {
  const count = Number(String(formData.get(`${side}_event_count_${rowIndex}`) ?? "0"))
  if (!Number.isInteger(count) || count < 0 || count > 5) return { error: "Nombre d’événements invalide." }
  const events: EventInput[] = []
  const seen = new Set<string>()
  for (let j = 0; j < count; j++) {
    const type = String(formData.get(`${side}_event_type_${rowIndex}_${j}`) ?? "")
    const id = String(formData.get(`${side}_event_id_${rowIndex}_${j}`) ?? "")
    if (!isMatchEventType(type)) return { error: "Choisissez un type pour chaque événement ajouté." }
    if (seen.has(type)) return { error: "Le même événement est saisi deux fois pour cette équipe." }
    if (id && !uuid.safeParse(id).success) return { error: "Identifiant d’événement invalide." }
    seen.add(type)
    events.push({ id: id || null, type, highlight: formData.get(`${side}_event_highlight_${rowIndex}_${j}`) === "on" })
  }
  return events
}

const bulkMetaSchema = z.object({
  leagueSlug: z.string().min(1, "Ligue requise"),
  matchday_number: z.coerce.number().int().min(1, "Journée ≥ 1"),
  row_count: z.coerce.number().int().min(1).max(MAX_BULK_ROWS),
})

const uuid = z.string().uuid()

/**
 * Enregistre plusieurs matchs après vérification du compte administrateur Auth.
 * Crée la ligne `matchdays` si elle n’existe pas pour la saison + numéro.
 * Met à jour le score si un match existe déjà pour la même journée et la même paire d’équipes.
 */
export async function submitBulkMatchResults(
  _prev: MatchEntryActionState,
  formData: FormData
): Promise<MatchEntryActionState> {
  if (!(await getGazetteAdminId())) {
    return { ok: false, message: "Session administrateur expirée ou non autorisée. Rechargez la page et reconnectez-vous." }
  }
  const supabase = createServiceRoleClient()
  if (!supabase) {
    return {
      ok: false,
      message:
        "SUPABASE_SERVICE_ROLE_KEY manquant : impossible d’écrire dans « matches » depuis l’app (voir docs/WEEKLY_WORKFLOW.md).",
    }
  }

  const { error: eventsTableError } = await supabase.from("match_events").select("id").limit(1)
  const eventsTableAvailable = !eventsTableError
  if (eventsTableError && eventsTableError.code !== "PGRST205") {
    return { ok: false, message: `Vérification des événements impossible : ${eventsTableError.message}` }
  }

  const rawMeta = {
    leagueSlug: String(formData.get("leagueSlug") ?? ""),
    matchday_number: formData.get("matchday_number"),
    row_count: formData.get("row_count"),
  }

  const parsedMeta = bulkMetaSchema.safeParse(rawMeta)
  if (!parsedMeta.success) {
    const msg = parsedMeta.error.flatten().fieldErrors
    const first = Object.values(msg).flat()[0]
    return { ok: false, message: first ?? "Données invalides." }
  }

  const { leagueSlug, matchday_number, row_count } = parsedMeta.data

  const seasonIdFromForm = String(formData.get("seasonId") ?? "").trim()

  const league = await getLeagueBySlug(leagueSlug)
  if (!league) {
    return { ok: false, message: "Ligue introuvable." }
  }

  const season = seasonIdFromForm
    ? await getSeasonByIdForLeague(league.id, seasonIdFromForm)
    : await getCurrentSeason(league.id)
  if (!season) {
    return { ok: false, message: "Saison introuvable pour cette ligue. Rechargez la page." }
  }

  type ParsedRow =
    | { skip: true }
    | {
        skip: false
        home_team_id: string
        away_team_id: string
        home_score: number
        away_score: number
        lineIndex: number
      }

  const rows: ParsedRow[] = []

  for (let i = 0; i < row_count; i++) {
    const homeRaw = String(formData.get(`home_team_id_${i}`) ?? "").trim()
    const awayRaw = String(formData.get(`away_team_id_${i}`) ?? "").trim()
    const hsRaw = String(formData.get(`home_score_${i}`) ?? "").trim()
    const asRaw = String(formData.get(`away_score_${i}`) ?? "").trim()

    const hsEmpty = hsRaw === ""
    const asEmpty = asRaw === ""

    if (hsEmpty && asEmpty) {
      rows.push({ skip: true })
      continue
    }

    if (hsEmpty !== asEmpty) {
      return {
        ok: false,
        message: `Ligne ${i + 1} : renseignez les deux scores ou laissez la ligne entièrement vide.`,
      }
    }

    const homeParsed = uuid.safeParse(homeRaw)
    const awayParsed = uuid.safeParse(awayRaw)
    if (!homeParsed.success || !awayParsed.success) {
      return {
        ok: false,
        message: `Ligne ${i + 1} : choisissez les deux équipes pour enregistrer les scores.`,
      }
    }

    const home_team_id = homeParsed.data
    const away_team_id = awayParsed.data

    if (home_team_id === away_team_id) {
      return {
        ok: false,
        message: `Ligne ${i + 1} : domicile et extérieur doivent être deux équipes différentes.`,
      }
    }

    const homeNum = Number(hsRaw)
    const awayNum = Number(asRaw)
    if (!Number.isInteger(homeNum) || homeNum < 0 || !Number.isInteger(awayNum) || awayNum < 0) {
      return {
        ok: false,
        message: `Ligne ${i + 1} : scores entiers ≥ 0 requis.`,
      }
    }

    rows.push({
      skip: false,
      home_team_id,
      away_team_id,
      home_score: homeNum,
      away_score: awayNum,
      lineIndex: i + 1,
    })
  }

  const toSave = rows.filter((r): r is Exclude<ParsedRow, { skip: true }> => !r.skip)
  if (toSave.length === 0) {
    return {
      ok: false,
      message: "Aucun match à enregistrer (toutes les lignes sont vides ou sans scores complets).",
    }
  }

  const teamIds = new Set<string>()
  for (const r of toSave) {
    teamIds.add(r.home_team_id)
    teamIds.add(r.away_team_id)
  }

  const { data: teams, error: teamErr } = await supabase
    .from("teams")
    .select("id, manager_id")
    .eq("season_id", season.id)
    .in("id", [...teamIds])

  if (teamErr) {
    return { ok: false, message: `Vérification des équipes impossible : ${teamErr.message}` }
  }
  const okIds = new Set((teams ?? []).map((t) => t.id))
  for (const r of toSave) {
    if (!okIds.has(r.home_team_id) || !okIds.has(r.away_team_id)) {
      return {
        ok: false,
        message: `Ligne ${r.lineIndex} : une ou deux équipes n’appartiennent pas à la saison de cette ligue.`,
      }
    }
  }

  const prepared = new Map<number, {
    homeBonus: BonusInput; awayBonus: BonusInput; homeEvents: EventInput[]; awayEvents: EventInput[]
  }>()
  for (const r of toSave) {
    const i = r.lineIndex - 1
    const homeBonus: BonusInput = {
      type: String(formData.get(`home_bonus_type_${i}`) ?? "").trim().toLowerCase(),
      outcome: String(formData.get(`home_bonus_outcome_${i}`) ?? "").trim().toLowerCase(),
      highlight: formData.get(`home_bonus_highlight_${i}`) === "on",
    }
    const awayBonus: BonusInput = {
      type: String(formData.get(`away_bonus_type_${i}`) ?? "").trim().toLowerCase(),
      outcome: String(formData.get(`away_bonus_outcome_${i}`) ?? "").trim().toLowerCase(),
      highlight: formData.get(`away_bonus_highlight_${i}`) === "on",
    }
    for (const [label, bonus] of [["domicile", homeBonus], ["extérieur", awayBonus]] as const) {
      if (bonus.type && !isValidBonusOutcome(bonus.type, bonus.outcome)) {
        return { ok: false, message: `Ligne ${r.lineIndex} : bonus ${label}, combinaison type / résultat invalide.` }
      }
    }
    const homeEvents = parseEvents(formData, "home", i)
    const awayEvents = parseEvents(formData, "away", i)
    if ("error" in homeEvents) return { ok: false, message: `Ligne ${r.lineIndex}, domicile : ${homeEvents.error}` }
    if ("error" in awayEvents) return { ok: false, message: `Ligne ${r.lineIndex}, extérieur : ${awayEvents.error}` }
    prepared.set(i, { homeBonus, awayBonus, homeEvents, awayEvents })
  }

  if (!eventsTableAvailable && [...prepared.values()].some((row) => row.homeEvents.length || row.awayEvents.length)) {
    return { ok: false, message: "Pour enregistrer des événements complémentaires, appliquez scripts/011_match_events.sql dans Supabase." }
  }

  const md = await ensureMatchdayId(supabase, season.id, matchday_number)
  if ("error" in md) {
    return { ok: false, message: md.error }
  }

  for (const r of toSave) {
    const res = await upsertMatch(
      supabase,
      md.id,
      r.home_team_id,
      r.away_team_id,
      r.home_score,
      r.away_score
    )
    if ("error" in res) {
      return {
        ok: false,
        message: `Ligne ${r.lineIndex} : ${res.error}`,
      }
    }

    const input = prepared.get(r.lineIndex - 1)!
    for (const [side, teamId, bonus, events] of [
      ["domicile", r.home_team_id, input.homeBonus, input.homeEvents],
      ["extérieur", r.away_team_id, input.awayBonus, input.awayEvents],
    ] as const) {
      const managerId = teams?.find((team) => team.id === teamId)?.manager_id
      if (!managerId) return { ok: false, message: `Ligne ${r.lineIndex} : entraîneur ${side} introuvable.` }
      const bonusSync = await syncOfficialBonus(supabase, res.matchId, managerId, bonus, OFFICIAL_BONUS_TYPES)
      if ("error" in bonusSync) return { ok: false, message: `Ligne ${r.lineIndex} : ${bonusSync.error}` }
      if (eventsTableAvailable) {
        const eventSync = await syncMatchEvents(supabase, res.matchId, teamId, managerId, events)
        if ("error" in eventSync) return { ok: false, message: `Ligne ${r.lineIndex} : ${eventSync.error}` }
      }
    }
  }

  revalidatePath(`/ligue/${leagueSlug}`)
  revalidatePath(`/ligue/${leagueSlug}/j/${matchday_number}`)
  revalidatePath("/admin/match-results")

  return {
    ok: true,
    message: "Résultats enregistrés (ajout ou mise à jour)",
    leagueSlug,
    matchdayNumber: matchday_number,
  }
}

export type ExistingMatchEntry = {
  homeScore: number
  awayScore: number
  homeBonus: BonusInput
  awayBonus: BonusInput
  homeEvents: EventInput[]
  awayEvents: EventInput[]
}

export async function getExistingMatchEntryAction(
  seasonId: string,
  matchdayNumber: number,
  homeTeamId: string,
  awayTeamId: string
): Promise<ExistingMatchEntry | { error: string } | null> {
  if (!(await getGazetteAdminId())) return null
  const supabase = createServiceRoleClient()
  if (!supabase) return null

  const { data: md } = await supabase
    .from("matchdays")
    .select("id")
    .eq("season_id", seasonId)
    .eq("number", matchdayNumber)
    .maybeSingle()
  if (!md?.id) return null

  const { data: match } = await supabase
    .from("matches")
    .select("id, home_score, away_score")
    .eq("matchday_id", md.id)
    .eq("home_team_id", homeTeamId)
    .eq("away_team_id", awayTeamId)
    .maybeSingle()
  if (!match) return null

  const { data: teams, error: teamError } = await supabase.from("teams")
    .select("id, manager_id").in("id", [homeTeamId, awayTeamId]).eq("season_id", seasonId)
  if (teamError || teams?.length !== 2) return { error: teamError?.message ?? "Équipes introuvables." }
  const homeManagerId = teams.find((team) => team.id === homeTeamId)?.manager_id
  const awayManagerId = teams.find((team) => team.id === awayTeamId)?.manager_id
  const [{ data: bonuses, error: bonusError }, { data: events, error: eventError }] = await Promise.all([
    supabase.from("match_bonuses").select("manager_id, bonus_type, bonus_outcome, highlight")
      .eq("match_id", match.id).in("bonus_type", [...OFFICIAL_BONUS_TYPES]),
    supabase.from("match_events").select("id, team_id, event_type, highlight").eq("match_id", match.id).eq("is_active", true),
  ])
  if (bonusError || (eventError && eventError.code !== "PGRST205")) {
    return { error: bonusError?.message ?? eventError?.message ?? "Chargement impossible." }
  }
  const bonusFor = (managerId: string | undefined): BonusInput => {
    const row = bonuses?.find((item) => item.manager_id === managerId)
    return { type: row?.bonus_type ?? "", outcome: row?.bonus_outcome ?? "", highlight: row?.highlight === true }
  }
  const eventsFor = (teamId: string): EventInput[] => (events ?? [])
    .filter((item) => item.team_id === teamId && isMatchEventType(item.event_type))
    .map((item) => ({ id: item.id, type: item.event_type as EventInput["type"], highlight: item.highlight === true }))

  return {
    homeScore: match.home_score ?? 0,
    awayScore: match.away_score ?? 0,
    homeBonus: bonusFor(homeManagerId),
    awayBonus: bonusFor(awayManagerId),
    homeEvents: eventsFor(homeTeamId),
    awayEvents: eventsFor(awayTeamId),
  }
}

export async function closeSeasonAction(
  leagueSlug: string
): Promise<{ success: boolean; error?: string }> {
  if (!(await getGazetteAdminId())) {
    return { success: false, error: "Session administrateur expirée ou non autorisée. Rechargez la page et reconnectez-vous." }
  }
  const supabase = createServiceRoleClient()
  if (!supabase) {
    return { success: false, error: "SUPABASE_SERVICE_ROLE_KEY manquant." }
  }

  const league = await getLeagueBySlug(leagueSlug)
  if (!league) return { success: false, error: "Ligue introuvable." }

  const season = await getCurrentSeason(league.id)
  if (!season) return { success: false, error: "Aucune saison courante pour cette ligue." }

  const { error } = await supabase
    .from("seasons")
    .update({ is_finished: true })
    .eq("id", season.id)

  if (error) return { success: false, error: error.message }

  revalidatePath(`/ligue/${leagueSlug}`)
  revalidatePath("/admin/match-results")
  return { success: true }
}

export async function reopenSeasonAction(
  leagueSlug: string
): Promise<{ success: boolean; error?: string }> {
  if (!(await getGazetteAdminId())) {
    return { success: false, error: "Session administrateur expirée ou non autorisée. Rechargez la page et reconnectez-vous." }
  }
  const supabase = createServiceRoleClient()
  if (!supabase) {
    return { success: false, error: "SUPABASE_SERVICE_ROLE_KEY manquant." }
  }

  const league = await getLeagueBySlug(leagueSlug)
  if (!league) return { success: false, error: "Ligue introuvable." }

  const season = await getCurrentSeason(league.id)
  if (!season) return { success: false, error: "Aucune saison courante pour cette ligue." }

  const { error } = await supabase
    .from("seasons")
    .update({ is_finished: false })
    .eq("id", season.id)

  if (error) return { success: false, error: error.message }

  revalidatePath(`/ligue/${leagueSlug}`)
  revalidatePath("/admin/match-results")
  return { success: true }
}
