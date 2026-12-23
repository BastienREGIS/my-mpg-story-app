import { NextRequest, NextResponse } from "next/server"
import { getGazetteAdminIds } from "@/lib/gazettes"
import { createClient } from "@/lib/supabase/server"

export async function GET(request: NextRequest) {
  const destination = new URL("/admin/match-results/reset-password", request.url)
  const code = request.nextUrl.searchParams.get("code")
  const [adminId] = getGazetteAdminIds()

  if (code && adminId) {
    const supabase = await createClient()
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error && data.user?.id.toLowerCase() === adminId) return NextResponse.redirect(destination)
    if (data.session) await supabase.auth.signOut({ scope: "local" })
  }

  destination.searchParams.set("erreur", "1")
  return NextResponse.redirect(destination)
}
