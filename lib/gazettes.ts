import "server-only"

import { createServiceRoleClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import type { FeaturedGazette } from "@/lib/editorial-homepage"

export const GAZETTE_BUCKET = "gazette-covers"

export type GazetteRecord = {
  id: string
  league_id: string
  season_id: string | null
  matchday_number: number | null
  headline: string
  excerpt: string
  image_path: string | null
  status: "draft" | "published"
  published_at: string | null
  created_at: string
  updated_at: string
}

export function getGazetteAdminIds(): string[] {
  return (process.env.ADMIN_GAZETTE_USER_IDS ?? "")
    .split(",")
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean)
}

export async function getGazetteAdminId(): Promise<string | null> {
  const allowed = getGazetteAdminIds()
  if (allowed.length === 0) return null
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user || !allowed.includes(data.user.id.toLowerCase())) return null
  return data.user.id
}

export function gazetteImageUrl(path: string | null): string | null {
  if (!path) return null
  const supabase = createServiceRoleClient()
  return supabase?.storage.from(GAZETTE_BUCKET).getPublicUrl(path).data.publicUrl ?? null
}

/** La présence d'une ligne de sélection prévaut sur l'ancienne sélection codée en dur. */
export async function getDatabaseFeaturedGazette(
  leagueId: string
): Promise<{ configured: boolean; gazette: FeaturedGazette | null }> {
  const supabase = createServiceRoleClient()
  if (!supabase) return { configured: false, gazette: null }
  const { data: feature, error } = await supabase
    .from("editorial_league_features")
    .select("mode, gazette_id")
    .eq("league_id", leagueId)
    .maybeSingle()
  if (error || !feature) return { configured: false, gazette: null }
  if (feature.mode !== "gazette" || !feature.gazette_id) {
    return { configured: true, gazette: null }
  }

  const { data, error: gazetteError } = await supabase
    .from("editorial_gazettes")
    .select("id, league_id, matchday_number, headline, excerpt, image_path, status")
    .eq("id", feature.gazette_id)
    .eq("league_id", leagueId)
    .maybeSingle()
  if (gazetteError || !data || data.status !== "published") {
    return { configured: true, gazette: null }
  }

  return {
    configured: true,
    gazette: {
      title: data.headline,
      excerpt: data.excerpt,
      contextLabel: data.matchday_number ? `Journée ${data.matchday_number}` : "Hors journée",
      matchdayNumber: data.matchday_number,
      image: gazetteImageUrl(data.image_path),
      href: null,
    },
  }
}
