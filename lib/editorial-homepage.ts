import { getArticle } from "@/lib/articles"

type FeaturedGazetteSelection = {
  slug: string
  headline?: string
  excerpt?: string
  /** Image paysage dédiée à la Une, distincte de l'image éventuelle dans l'article. */
  image?: string
  matchdayNumber?: number
}

/**
 * Sélection explicite par division. `null` laisse le débrief automatique à la Une.
 * La sélection peut remplacer la manchette et le chapô d'article affichés dans le hero.
 */
const featuredGazetteByLeague: Record<string, FeaturedGazetteSelection | null> = {
  jakattak_ligue1: {
    slug: "gazzattak-j7-2026-ligue-1",
    headline: "LE GALACTIQUE, UN GENOU À TERRE, LA LIGUE 1 RESSUSCITE !",
    excerpt:
      "Il aura fallu sept journées pour faire tomber le champion. Mais l’entraîneur Thomas n’a pas fait les choses à moitié : un 3-0 infligé aux Golden Roosters, et voilà tout le championnat relancé !",
    image: "/images/editorial/j7-ligue-1.png",
    matchdayNumber: 7,
  },
  jakattak_ligue2: null,
}

export type FeaturedGazette = {
  title: string
  excerpt: string
  contextLabel: string
  matchdayNumber: number | null
  image: string | null
  href: string | null
}

export function getFeaturedGazette(leagueSlug: string): FeaturedGazette | null {
  const selection = featuredGazetteByLeague[leagueSlug]
  if (!selection) return null

  // getArticle vérifie aussi que l'article appartient bien à cette division.
  const article = getArticle(leagueSlug, selection.slug)
  if (!article) return null

  return {
    title: selection.headline ?? article.title,
    excerpt: selection.excerpt ?? article.excerpt,
    contextLabel: selection.matchdayNumber
      ? `Journée ${selection.matchdayNumber}`
      : article.eyebrow,
    matchdayNumber: selection.matchdayNumber ?? null,
    image: selection.image ?? null,
    href: `/ligue/${encodeURIComponent(leagueSlug)}/articles/${encodeURIComponent(article.slug)}`,
  }
}
