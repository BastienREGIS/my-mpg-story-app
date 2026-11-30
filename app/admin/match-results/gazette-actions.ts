"use server"

import { randomUUID } from "node:crypto"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { createServiceRoleClient } from "@/lib/supabase/admin"
import { GAZETTE_BUCKET, gazetteImageUrl, getGazetteAdminId, type GazetteRecord } from "@/lib/gazettes"

type GazetteActionResult = { ok: boolean; message: string; id?: string }
type GazetteWorkspaceState = {
  authorized: boolean
  ready: boolean
  message?: string
  records: (GazetteRecord & { image_url: string | null })[]
  activeId: string | null
  automatic: boolean
}

const inputSchema = z.object({
  leagueSlug: z.string().min(1),
  seasonId: z.string().uuid(),
  matchdayNumber: z.union([z.literal(""), z.coerce.number().int().min(1).max(100)]),
  id: z.union([z.literal(""), z.string().uuid()]),
  headline: z.string().trim().min(1).max(220),
  excerpt: z.string().trim().min(1).max(1800),
  intent: z.enum(["draft", "publish"]),
})

async function leagueAndSeason(leagueSlug: string, seasonId: string) {
  const db = createServiceRoleClient()
  if (!db) return null
  const { data: league } = await db.from("leagues").select("id, slug").eq("slug", leagueSlug).maybeSingle()
  if (!league) return null
  const { data: season } = await db.from("seasons").select("id, league_id").eq("id", seasonId).maybeSingle()
  if (!season || season.league_id !== league.id) return null
  return { db, league }
}

export async function getGazetteWorkspaceState(
  leagueSlug: string,
  seasonId: string
): Promise<GazetteWorkspaceState> {
  const empty: GazetteWorkspaceState = { authorized: false, ready: false, records: [], activeId: null, automatic: false }
  if (!(await getGazetteAdminId())) {
    return { ...empty, message: "Connectez-vous avec le compte administrateur Supabase Auth autorisé." }
  }
  const context = await leagueAndSeason(leagueSlug, seasonId)
  if (!context) return { ...empty, authorized: true, message: "Ligue ou saison introuvable." }
  const { db, league } = context
  const [gazettes, feature] = await Promise.all([
    db.from("editorial_gazettes")
      .select("id, league_id, season_id, matchday_number, headline, excerpt, image_path, status, published_at, created_at, updated_at")
      .eq("league_id", league.id).eq("season_id", seasonId)
      .order("created_at", { ascending: false }).limit(100),
    db.from("editorial_league_features")
      .select("mode, gazette_id").eq("league_id", league.id).maybeSingle(),
  ])
  if (gazettes.error || feature.error) {
    return { ...empty, authorized: true, message: "La publication des gazettes n’est pas encore installée dans Supabase. Appliquez le fichier scripts/010_editorial_gazettes.sql." }
  }
  return {
    authorized: true,
    ready: true,
    records: ((gazettes.data ?? []) as GazetteRecord[]).map((row) => ({
      ...row,
      image_url: gazetteImageUrl(row.image_path),
    })),
    activeId: feature.data?.mode === "gazette" ? feature.data.gazette_id : null,
    automatic: feature.data?.mode === "automatic",
  }
}

function imageExtension(mime: string, bytes: Uint8Array): string | null {
  if (mime === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg"
  if (mime === "image/png" && bytes.slice(0, 8).every((n, i) => n === [137, 80, 78, 71, 13, 10, 26, 10][i])) return "png"
  if (mime === "image/webp" && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "webp"
  return null
}

const mimeByExtension: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
}

export async function createGazetteImageUploadAction(
  leagueSlug: string,
  seasonId: string,
  mime: string,
  size: number
): Promise<{ ok: boolean; message: string; path?: string; token?: string }> {
  if (!(await getGazetteAdminId())) return { ok: false, message: "Accès non autorisé ou session expirée." }
  const context = await leagueAndSeason(leagueSlug, seasonId)
  if (!context) return { ok: false, message: "Ligue ou saison invalide." }
  if (!Number.isInteger(size) || size < 1 || size > 5 * 1024 * 1024 || !Object.values(mimeByExtension).includes(mime)) {
    return { ok: false, message: "Utilisez une image JPEG, PNG ou WebP de 5 Mo maximum." }
  }
  const ext = Object.entries(mimeByExtension).find(([, value]) => value === mime)?.[0]
  if (!ext) return { ok: false, message: "Type d’image invalide." }
  const path = `${context.league.id}/${randomUUID()}.${ext}`
  const { data, error } = await context.db.storage.from(GAZETTE_BUCKET).createSignedUploadUrl(path)
  if (error || !data?.token) {
    return {
      ok: false,
      message: error?.message === "Bucket not found" || error?.message === "The related resource does not exist"
        ? "Le stockage des images n’est pas encore installé dans Supabase. Appliquez le fichier scripts/010_editorial_gazettes.sql."
        : `Préparation de l’image impossible : ${error?.message ?? "erreur inconnue"}`,
    }
  }
  return { ok: true, message: "", path, token: data.token }
}

export async function saveGazetteAction(formData: FormData): Promise<GazetteActionResult> {
  const adminId = await getGazetteAdminId()
  if (!adminId) return { ok: false, message: "Accès non autorisé ou session expirée." }
  const parsed = inputSchema.safeParse({
    leagueSlug: formData.get("leagueSlug"),
    seasonId: formData.get("seasonId"),
    matchdayNumber: formData.get("matchdayNumber") ?? "",
    id: formData.get("id") ?? "",
    headline: formData.get("headline"),
    excerpt: formData.get("excerpt"),
    intent: formData.get("intent"),
  })
  if (!parsed.success) return { ok: false, message: "Manchette, chapô ou rattachement invalide." }
  const input = parsed.data
  const context = await leagueAndSeason(input.leagueSlug, input.seasonId)
  if (!context) return { ok: false, message: "Ligue ou saison invalide." }
  const { db, league } = context
  const day = input.matchdayNumber === "" ? null : input.matchdayNumber
  const id = input.id || null
  let existing: GazetteRecord | null = null
  if (id) {
    const { data, error } = await db.from("editorial_gazettes").select("*")
      .eq("id", id).eq("league_id", league.id).eq("season_id", input.seasonId).maybeSingle()
    if (error || !data || data.matchday_number !== day) {
      return { ok: false, message: "Gazette introuvable pour cette ligue et cette journée." }
    }
    existing = data as GazetteRecord
  } else if (day !== null) {
    const { data } = await db.from("editorial_gazettes").select("*")
      .eq("league_id", league.id).eq("season_id", input.seasonId).eq("matchday_number", day).maybeSingle()
    existing = data as GazetteRecord | null
  }
  if (input.intent === "draft" && existing?.status === "published") {
    return { ok: false, message: "Cette gazette est publiée. Utilisez « Publier » pour enregistrer ses modifications." }
  }

  let imagePath = existing?.image_path ?? null
  const submittedImagePath = String(formData.get("imagePath") ?? "").trim()
  if (submittedImagePath) {
    const match = /^([a-f0-9-]{36})\/([a-f0-9-]{36})\.(jpg|png|webp)$/.exec(submittedImagePath)
    if (!match || match[1] !== league.id) return { ok: false, message: "Chemin d’image invalide." }
    const { data: blob, error } = await db.storage.from(GAZETTE_BUCKET).download(submittedImagePath)
    if (error || !blob || blob.size > 5 * 1024 * 1024) {
      return { ok: false, message: "Image absente ou trop volumineuse dans Storage." }
    }
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const expectedMime = mimeByExtension[match[3]]
    if (imageExtension(expectedMime, bytes) !== match[3]) {
      return { ok: false, message: "Le fichier importé n’est pas une image valide." }
    }
    imagePath = submittedImagePath
  }

  const now = new Date().toISOString()
  const fields = {
    headline: input.headline,
    excerpt: input.excerpt,
    image_path: imagePath,
    status: input.intent === "publish" ? "published" : "draft",
    published_at: input.intent === "publish" ? (existing?.published_at ?? now) : null,
    updated_by: adminId,
    updated_at: now,
  }
  const write = existing
    ? await db.from("editorial_gazettes").update(fields).eq("id", existing.id).eq("league_id", league.id).select("id").single()
    : await db.from("editorial_gazettes").insert({
        ...fields, league_id: league.id, season_id: input.seasonId,
        matchday_number: day, created_by: adminId,
      }).select("id").single()
  if (write.error || !write.data?.id) {
    return { ok: false, message: `Enregistrement impossible : ${write.error?.message ?? "erreur inconnue"}` }
  }

  const savedId = write.data.id as string
  if (input.intent === "publish") {
    const wantsFeature = formData.get("feature") === "on"
    if (wantsFeature) {
      const { error } = await db.from("editorial_league_features").upsert({
        league_id: league.id, mode: "gazette", gazette_id: savedId,
        updated_by: adminId, updated_at: now,
      }, { onConflict: "league_id" })
      if (error) return { ok: false, id: savedId, message: `Gazette publiée, mais la mise à la Une a échoué : ${error.message}` }
    } else {
      const { data: feature } = await db.from("editorial_league_features")
        .select("gazette_id").eq("league_id", league.id).maybeSingle()
      if (feature?.gazette_id === savedId) {
        const { error } = await db.from("editorial_league_features").upsert({
          league_id: league.id, mode: "automatic", gazette_id: null,
          updated_by: adminId, updated_at: now,
        }, { onConflict: "league_id" })
        if (error) return { ok: false, id: savedId, message: `Gazette publiée, mais la désactivation de la Une a échoué : ${error.message}` }
      }
    }
  }
  revalidatePath(`/ligue/${input.leagueSlug}`)
  return { ok: true, id: savedId, message: input.intent === "publish" ? "Gazette publiée." : "Brouillon enregistré." }
}

export async function useAutomaticHeadlineAction(leagueSlug: string, seasonId: string): Promise<GazetteActionResult> {
  const adminId = await getGazetteAdminId()
  if (!adminId) return { ok: false, message: "Accès non autorisé ou session expirée." }
  const context = await leagueAndSeason(leagueSlug, seasonId)
  if (!context) return { ok: false, message: "Ligue ou saison invalide." }
  const { error } = await context.db.from("editorial_league_features").upsert({
    league_id: context.league.id, mode: "automatic", gazette_id: null,
    updated_by: adminId, updated_at: new Date().toISOString(),
  }, { onConflict: "league_id" })
  if (error) return { ok: false, message: `Retour à la Une automatique impossible : ${error.message}` }
  revalidatePath(`/ligue/${leagueSlug}`)
  return { ok: true, message: "Une automatique rétablie." }
}
