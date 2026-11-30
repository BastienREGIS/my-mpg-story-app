"use client"

import { useEffect, useState, type FormEvent } from "react"
import { checkAdminAccess } from "@/app/admin/match-results/access-actions"
import { getBrowserSupabase } from "@/lib/supabase/browser"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardHeader } from "@/components/ui/card"

export function AccessGate({ children }: { children: React.ReactNode }) {
  const [authorized, setAuthorized] = useState(false)
  const [checking, setChecking] = useState(true)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)

  useEffect(() => {
    let active = true
    checkAdminAccess()
      .then((allowed) => { if (active) setAuthorized(allowed) })
      .catch(() => { if (active) setError("Connexion indisponible. Réessayez dans un instant.") })
      .finally(() => { if (active) setChecking(false) })
    return () => { active = false }
  }, [])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setError("")
    try {
      const supabase = getBrowserSupabase()
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
      setPassword("")
      if (signInError) {
        setError("Connexion refusée. Vérifiez votre adresse et votre mot de passe.")
        return
      }
      if (await checkAdminAccess()) {
        setAuthorized(true)
      } else {
        await supabase.auth.signOut()
        setError("Ce compte n’est pas autorisé à administrer La Gazzattak.")
      }
    } catch {
      setError("Connexion indisponible. Réessayez dans un instant.")
    } finally {
      setPending(false)
    }
  }

  if (checking) return null
  if (authorized) return <>{children}</>

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="space-y-1 pb-4">
          <p className="text-lg font-semibold text-foreground">Administration</p>
          <p className="text-sm text-muted-foreground">Une connexion pour les résultats et les gazettes.</p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="admin-email">Adresse e-mail</Label>
              <Input id="admin-email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="admin-password">Mot de passe</Label>
              <Input id="admin-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            </div>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? "Connexion…" : "Se connecter"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
