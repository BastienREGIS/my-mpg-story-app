import { notFound } from "next/navigation"
import { getDashboardData } from "@/lib/queries"
import { DashboardClient } from "@/components/DashboardClient"
import { PreviousArticles } from "@/components/articles/PreviousArticles"
import { getFeaturedGazette } from "@/lib/editorial-homepage"
import { getDatabaseFeaturedGazette } from "@/lib/gazettes"

type PageProps = {
  params: Promise<{ slug: string }>
}

export default async function LeagueBySlugPage({ params }: PageProps) {
  const { slug } = await params
  const data = await getDashboardData({ leagueSlug: slug })

  if (!data.league) {
    notFound()
  }

  const databaseFeature = await getDatabaseFeaturedGazette(data.league.id)
  const featuredGazette = databaseFeature.configured
    ? databaseFeature.gazette
    : getFeaturedGazette(data.league.slug)

  return (
    <DashboardClient
      data={data}
      featuredGazette={featuredGazette}
      previousArticles={<PreviousArticles leagueSlug={data.league.slug} />}
    />
  )
}
