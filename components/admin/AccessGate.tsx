"use client"

import { useEffect, useState, type FormEvent } from "react"
import { checkAdminAccess, requestAdminPasswordReset, signInAdmin } from "@/app/admin/match-results/access-actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardHeader } from "@/components/ui/card"

export function AccessGate({ children }: { children: React.ReactNode }) {
  const [authorized, setAuthorized] = useState(false)
  const [checking, setChecking] = useState(true)
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [pending, setPending] = useState<"sign-in" | "reset" | null>(null)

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
    setPending("sign-in")
    setError("")
    setNotice("")
    try {
      const signInError = await signInAdmin(password)
      setPassword("")
      if (signInError) {
        setError(signInError)
        return
      }
      setAuthorized(true)
    } catch {
      setError("Connexion indisponible. Réessayez dans un instant.")
    } finally {
      setPending(null)
    }
  }

  async function handleReset() {
    if (pending) return
    setPending("reset")
    setError("")
    setNotice("")
    try {
      const resetError = await requestAdminPasswordReset()
      if (resetError) {
        setError(resetError)
        return
      }
      setNotice("Un lien a été envoyé à l’adresse du compte administrateur. Ouvrez-le dans ce même navigateur.")
    } catch {
      setError("Impossible d’envoyer le lien. Réessayez dans un instant.")
    } finally {
      setPending(null)
    }
  }

  if (checking) return null
  if (authorized) return <>{children}</>

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="space-y-1 pb-4">
          <p className="text-lg font-semibold text-foreground">Administration</p>
          <p className="text-sm text-muted-foreground">Saisissez votre mot de passe pour accéder aux résultats et aux gazettes.</p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="admin-password">Mot de passe</Label>
              <Input id="admin-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            </div>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            {notice ? <p role="status" className="text-sm text-muted-foreground">{notice}</p> : null}
            <Button type="submit" className="w-full" disabled={pending !== null}>
              {pending === "sign-in" ? "Connexion…" : "Se connecter"}
            </Button>
            <Button type="button" variant="link" className="w-full" onClick={handleReset} disabled={pending !== null}>
              {pending === "reset" ? "Envoi du lien…" : "Mot de passe oublié ?"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
