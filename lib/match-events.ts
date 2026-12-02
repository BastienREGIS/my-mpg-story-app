export const MATCH_EVENT_OPTIONS = [
  { value: "coaching_goal", label: "Coaching gagnant : le joueur entré a marqué" },
  { value: "coaching_assist", label: "Coaching gagnant : le joueur entré a fait une passe décisive" },
  { value: "coaching_scorer_out_win", label: "Coaching gagnant malgré le joueur sorti qui avait marqué" },
  { value: "coaching_scorer_out_loss", label: "Coaching perdant : le joueur sorti avait marqué" },
  { value: "captain_mpg_goal", label: "Capitaine : but MPG obtenu grâce au brassard" },
] as const

export type MatchEventType = (typeof MATCH_EVENT_OPTIONS)[number]["value"]

export function isMatchEventType(value: string): value is MatchEventType {
  return MATCH_EVENT_OPTIONS.some((option) => option.value === value)
}

export type MatchEventRecord = {
  id: string
  match_id: string
  team_id: string
  manager_id: string
  event_type: MatchEventType
  highlight: boolean
  created_at?: string | null
}

export function getMatchEventNarrative(type: MatchEventType, coachName: string): string {
  switch (type) {
    case "coaching_goal":
      return `Coaching gagnant !\n${coachName} fait entrer un joueur et le remplaçant claque un but.\nLe banc avait la solution. Quel flair !`
    case "coaching_assist":
      return `Coaching gagnant !\n${coachName} fait entrer un joueur qui délivre une passe décisive.\nLe banc a changé le match. Quel flair !`
    case "coaching_scorer_out_win":
      return `Coaching gagnant malgré tout !\n${coachName} sort un joueur qui avait marqué, mais son équipe gagne quand même.\nUn but sacrifié, une victoire sauvée par sa bonne étoile.\n#ErreurDebutant #BonneEtoile`
    case "coaching_scorer_out_loss":
      return `Coaching perdant !\n${coachName} sort un joueur qui avait marqué.\nLe but reste sur le banc, les regrets sur le terrain. Looser !`
    case "captain_mpg_goal":
      return `Le brassard fait la différence !\n${coachName} obtient un but MPG grâce à son capitaine.\nUn choix qui pèse au tableau d'affichage.`
  }
}

export function getMatchEventLabel(type: MatchEventType): string {
  return type === "captain_mpg_goal" ? "CAPITAINE" : "COACHING"
}
