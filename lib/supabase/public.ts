import "server-only"

import { createClient as createSupabaseClient } from "@supabase/supabase-js"
import { connection } from "next/server"

/** Lectures publiques indépendantes de la session Auth de l'administrateur. */
export async function createPublicClient() {
  // Les ligues et résultats doivent être relus à chaque requête, y compris après connexion.
  await connection()
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}
