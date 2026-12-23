import Link from "next/link"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { getGazetteAdminId } from "@/lib/gazettes"
import { ResetPasswordForm } from "./ResetPasswordForm"

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>
}) {
  const { erreur } = await searchParams
  const canChangePassword = !erreur && Boolean(await getGazetteAdminId())

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <h1 className="text-lg font-semibold">Réinitialiser le mot de passe</h1>
        </CardHeader>
        <CardContent>
          {canChangePassword ? <ResetPasswordForm /> : (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Ce lien est invalide ou a expiré. Demandez un nouveau lien et ouvrez-le dans le même navigateur.
              </p>
              <Link href="/admin/match-results" className="text-sm text-primary underline">
                Revenir à la connexion
              </Link>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
