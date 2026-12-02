import type { SupabaseClient } from "@supabase/supabase-js"
import type { MatchEventType } from "./match-events"

export type BonusInput = { type: string; outcome: string; highlight: boolean }
export type EventInput = { id: string | null; type: MatchEventType; highlight: boolean }

export async function syncOfficialBonus(
  supabase: SupabaseClient, matchId: string, managerId: string, bonus: BonusInput, officialTypes: readonly string[]
): Promise<{ error: string } | { ok: true }> {
  const { data: existing, error: readError } = await supabase.from("match_bonuses")
    .select("id, bonus_type, bonus_outcome, highlight")
    .eq("match_id", matchId).eq("manager_id", managerId).in("bonus_type", [...officialTypes])
  if (readError) return { error: readError.message }
  if ((existing ?? []).length > 1) return { error: "Plusieurs bonus officiels sont déjà enregistrés pour cette équipe et ce match." }
  const current = existing?.[0]
  if (!bonus.type) {
    if (current) {
      const { error } = await supabase.from("match_bonuses").delete().eq("id", current.id)
      if (error) return { error: error.message }
    }
    return { ok: true }
  }
  if (current?.bonus_type === bonus.type && current.bonus_outcome === bonus.outcome && current.highlight === bonus.highlight) return { ok: true }
  const row = { bonus_type: bonus.type, bonus_outcome: bonus.outcome, highlight: bonus.highlight }
  const { error } = current
    ? await supabase.from("match_bonuses").update(row).eq("id", current.id)
    : await supabase.from("match_bonuses").insert({ match_id: matchId, manager_id: managerId, ...row })
  if (error) return { error: error.message }
  return { ok: true }
}

export async function syncMatchEvents(
  supabase: SupabaseClient, matchId: string, teamId: string, managerId: string, desired: EventInput[]
): Promise<{ error: string } | { ok: true }> {
  const { data: existing, error: readError } = await supabase.from("match_events")
    .select("id, event_type, highlight").eq("match_id", matchId).eq("team_id", teamId).eq("is_active", true)
  if (readError) return { error: readError.message }
  if (desired.some((event) => event.id && !existing?.some((row) => row.id === event.id))) {
    return { error: "Un événement a changé depuis le chargement du formulaire. Rechargez la page." }
  }
  const reusedIds = new Set(desired.map((event) =>
    event.id ?? existing?.find((row) => row.event_type === event.type)?.id
  ).filter((id): id is string => Boolean(id)))
  const toDeactivate = (existing ?? []).filter((row) => !reusedIds.has(row.id)).map((row) => row.id)
  if (toDeactivate.length > 0) {
    const { error } = await supabase.from("match_events").update({ is_active: false })
      .in("id", toDeactivate).eq("match_id", matchId).eq("team_id", teamId)
    if (error) return { error: error.message }
  }
  for (const event of desired) {
    const current = event.id
      ? existing?.find((row) => row.id === event.id)
      : existing?.find((row) => row.event_type === event.type)
    if (current) {
      if (current.event_type !== event.type || current.highlight !== event.highlight) {
        const { error } = await supabase.from("match_events").update({ event_type: event.type, highlight: event.highlight })
          .eq("id", current.id).eq("match_id", matchId).eq("team_id", teamId)
        if (error) return { error: error.message }
      }
    } else {
      const { data, error } = await supabase.from("match_events")
        .insert({ match_id: matchId, team_id: teamId, manager_id: managerId, event_type: event.type, highlight: event.highlight })
        .select("id").single()
      if (error || !data?.id) return { error: error?.message ?? "Enregistrement de l’événement impossible." }
    }
  }
  return { ok: true }
}
