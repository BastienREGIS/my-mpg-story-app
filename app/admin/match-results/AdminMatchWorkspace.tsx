"use client"

import { useEffect, useState, type ReactNode } from "react"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { MatchEntryForm, type LeagueOption } from "./MatchEntryForm"
import { GazetteEditor } from "./GazetteEditor"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

type AdminMatchWorkspaceProps = {
  leagueOptions: LeagueOption[]
  /** Première ligue de la liste (ordre Supabase) */
  defaultLeagueSlug: string
  children: ReactNode
}

export function AdminMatchWorkspace({
  leagueOptions,
  defaultLeagueSlug,
  children,
}: AdminMatchWorkspaceProps) {
  const [leagueSlug, setLeagueSlug] = useState(
    () => defaultLeagueSlug || leagueOptions[0]?.slug || ""
  )

  useEffect(() => {
    if (leagueOptions.length === 0) return
    const ok = leagueOptions.some((l) => l.slug === leagueSlug)
    if (!ok) {
      setLeagueSlug(leagueOptions[0]?.slug ?? "")
    }
  }, [leagueOptions, leagueSlug])

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-card/50 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Ligue active</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Choisissez la ligue, puis la saison dans le formulaire pour saisir ou corriger une journée.
            </p>
          </div>
          {leagueSlug ? (
            <Button asChild variant="outline" className="w-full sm:w-auto">
              <Link href={`/ligue/${leagueSlug}`}>
                Retour au tableau de bord en ligne
                <ArrowUpRight aria-hidden />
              </Link>
            </Button>
          ) : null}
        </div>
        <div className="mt-3">
          {leagueOptions.length > 1 ? (
            <div
              className="flex flex-wrap items-center gap-1 rounded-lg bg-secondary/40 p-1"
              role="tablist"
              aria-label="Choisir la ligue"
            >
              {leagueOptions.map((l) => (
                <button
                  key={l.slug}
                  type="button"
                  role="tab"
                  aria-selected={l.slug === leagueSlug}
                  onClick={() => setLeagueSlug(l.slug)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    l.slug === leagueSlug
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {l.name}
                  {l.teams.length < 2 ? (
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      (équipes insuffisantes)
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm font-semibold text-foreground">{leagueOptions[0]?.name}</p>
          )}
        </div>
      </section>

      <MatchEntryForm key={leagueSlug} leagueOptions={leagueOptions} leagueSlug={leagueSlug} />

      <details className="rounded-xl border border-border bg-card/50 p-4 sm:p-5">
        <summary className="cursor-pointer text-sm font-semibold text-foreground">Publication hors journée · mercato ou interview</summary>
        <div className="mt-4">
          <GazetteEditor
            key={`${leagueSlug}:outside`}
            leagueSlug={leagueSlug}
            leagueName={leagueOptions.find((item) => item.slug === leagueSlug)?.name ?? leagueSlug}
            seasonId={leagueOptions.find((item) => item.slug === leagueSlug)?.seasonId ?? ""}
            seasonName={leagueOptions.find((item) => item.slug === leagueSlug)?.seasonName ?? "Saison courante"}
            matchdayNumber={null}
            outside
          />
        </div>
      </details>

      {children}
    </div>
  )
}
