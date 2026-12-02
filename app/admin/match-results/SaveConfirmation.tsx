import Link from "next/link"
import { ArrowUpRight, CheckCircle2 } from "lucide-react"
import { Button } from "@/components/ui/button"

type Props = {
  title: string
  description: string
  dashboardHref?: string
}

export function SaveConfirmation({ title, description, dashboardHref }: Props) {
  return (
    <section
      role="status"
      className="flex flex-col gap-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
    >
      <div className="flex min-w-0 items-start gap-3">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-400" aria-hidden />
        <div className="min-w-0 space-y-1">
          <h3 className="font-semibold text-foreground">{title}</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
        </div>
      </div>
      {dashboardHref ? (
        <Button asChild className="w-full sm:w-auto">
          <Link href={dashboardHref}>
            Voir le tableau de bord en ligne
            <ArrowUpRight aria-hidden />
          </Link>
        </Button>
      ) : null}
    </section>
  )
}
