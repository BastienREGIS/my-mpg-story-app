"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { getGazetteAdminId, getGazetteAdminIds } from "@/lib/gazettes"
import { createServiceRoleClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

const unavailable = "Connexion indisponible. Réessayez dans un instant."
const rateLimited = "Trop de tentatives. Réessayez dans quelques minutes."

async function getPasswordAccount() {
  const [id] = getGazetteAdminIds()
  const supabase = createServiceRoleClient()
  if (!id || !supabase) return null

  const { data, error } = await supabase.auth.admin.getUserById(id)
  if (error || !data.user?.email) return null

  return { id, email: data.user.email }
}

export async function checkAdminAccess() {
  return Boolean(await getGazetteAdminId())
}

export async function signInAdmin(password: string): Promise<string | null> {
  if (typeof password !== "string" || !password || password.length > 1024) {
    return "Saisissez votre mot de passe."
  }

  const account = await getPasswordAccount()
  if (!account) return unavailable

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signInWithPassword({ email: account.email, password })
  if (error) {
    if (error.status === 429) return rateLimited
    return error.code === "invalid_credentials" ? "Mot de passe incorrect." : unavailable
  }
  if (data.user?.id.toLowerCase() !== account.id) {
    await supabase.auth.signOut({ scope: "local" })
    return unavailable
  }
  return null
}

export async function requestAdminPasswordReset(): Promise<string | null> {
  const origin = (await headers()).get("origin")
  const account = await getPasswordAccount()
  if (!origin || !account) return unavailable

  const redirectTo = new URL("/admin/match-results/reset-password/confirm", origin).href
  const supabase = await createClient()
  const { error } = await supabase.auth.resetPasswordForEmail(account.email, { redirectTo })
  if (error) return error.status === 429 ? rateLimited : "Impossible d’envoyer le lien. Réessayez dans un instant."
  return null
}

export async function changeAdminPassword(_previousError: string | null, formData: FormData): Promise<string | null> {
  if (!(await getGazetteAdminId())) {
    return "Le lien a expiré. Demandez un nouveau lien de réinitialisation."
  }
  const password = formData.get("password")
  if (typeof password !== "string" || !password || password.length > 1024) {
    return "Saisissez un nouveau mot de passe."
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.updateUser({ password })
  if (error?.code === "weak_password") return "Choisissez un mot de passe plus long ou plus difficile à deviner."
  if (error?.code === "same_password") return "Choisissez un mot de passe différent de l’ancien."
  if (error) return "Impossible de modifier le mot de passe. Réessayez dans un instant."
  redirect("/admin/match-results")
}
