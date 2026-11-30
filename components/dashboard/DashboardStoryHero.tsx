import Image from "next/image"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import type { StoryTextSegment } from "@/lib/dashboard-story-copy"
import { cn } from "@/lib/utils"
import { MatchdayResultsDialogTrigger } from "@/components/sections/MatchdayNarrative"
import type { ManagerWithTeam, MatchdayScoresRow, StandingsHistoryWithManager } from "@/lib/types"

type Props = {
  leagueName: string
  seasonName: string
  headlineSegments: StoryTextSegment[]
  dek: string
  contextLabel: string
  articleHref?: string | null
  matchdayNumber?: number | null
  matches?: MatchdayScoresRow[]
  managers?: ManagerWithTeam[]
  standingsAfterMatchday?: StandingsHistoryWithManager[]
  imageSrc?: string | null
}

export function DashboardStoryHero({
  leagueName,
  seasonName,
  headlineSegments,
  dek,
  contextLabel,
  articleHref,
  matchdayNumber,
  matches,
  managers,
  standingsAfterMatchday,
  imageSrc,
}: Props) {
  return (
    <section
      className="relative isolate mb-4 flex min-w-0 flex-col overflow-hidden rounded-2xl border border-primary/25 bg-zinc-950 text-zinc-50 shadow-xl shadow-black/20 md:min-h-[490px] md:items-end lg:min-h-[520px]"
      aria-label="À la une"
    >
      {imageSrc ? (
        <div className="relative aspect-video w-full shrink-0 md:absolute md:inset-0 md:aspect-auto">
          <Image
            src={imageSrc}
            alt=""
            fill
            priority
            sizes="(min-width: 1024px) 1100px, 100vw"
            className="object-cover object-[60%_center] md:object-[68%_center]"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(0deg,rgba(9,9,11,0.35),transparent_20%)] md:bg-[linear-gradient(90deg,rgba(9,9,11,0.99)_0%,rgba(9,9,11,0.93)_30%,rgba(9,9,11,0.56)_62%,rgba(9,9,11,0.12)_100%)]"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 hidden bg-[linear-gradient(0deg,rgba(9,9,11,0.58),transparent_44%)] md:block"
          />
        </div>
      ) : (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-0 bg-[radial-gradient(ellipse_at_85%_20%,rgba(61,220,132,0.16),transparent_42%),linear-gradient(125deg,#09090b,#18181b)]"
        />
      )}

      <div className={cn("relative z-10 w-full min-w-0 px-5 py-7 md:px-8 md:py-10 lg:px-10 lg:py-12", imageSrc && "bg-zinc-950 md:bg-transparent")}>
        <div className="max-w-[43rem] min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 md:block">
            <span className="inline-flex bg-primary px-3 py-1 font-display text-sm font-black uppercase tracking-wide text-primary-foreground md:text-base">
              À la une
            </span>
            <p className="font-mono text-[0.7rem] font-bold uppercase tracking-[0.14em] text-zinc-200 md:mt-4 md:text-xs">
              {leagueName} <span className="text-primary" aria-hidden>·</span> {contextLabel}
            </p>
          </div>
          <h1 className="mt-5 max-w-[42rem] break-words text-balance font-display text-[clamp(2rem,9vw,2.65rem)] font-black uppercase italic leading-[0.98] tracking-tight text-white [text-shadow:0_2px_18px_rgba(0,0,0,0.5)] md:mt-4 md:text-[clamp(2.3rem,10vw,4.5rem)] md:not-italic md:leading-[0.95]">
            {headlineSegments.map((segment, index) => (
              <span key={index} className={cn(segment.emphasize && "text-primary")}>{segment.text}</span>
            ))}
          </h1>
          <p className="mt-5 max-w-[36rem] text-pretty text-sm font-medium leading-relaxed text-zinc-100 sm:text-base">
            {dek}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {articleHref ? (
              <Link
                href={articleHref}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-primary px-5 py-2 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Lire la gazette <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            ) : null}
            <MatchdayResultsDialogTrigger
              matchdayNumber={matchdayNumber ?? 0}
              matches={matches}
              managers={managers ?? []}
              standingsAfterMatchday={standingsAfterMatchday}
              surface="newspaper"
            />
          </div>
          <p className="mt-6 font-mono text-[0.65rem] font-bold uppercase tracking-[0.15em] text-zinc-300">
            {seasonName}
          </p>
        </div>
      </div>
    </section>
  )
}
