/** Les choix éditoriaux des bonus et des événements restent indépendants. */
export function selectEditorialHighlights<
  B extends { bonus_type: string; highlight?: boolean | null },
  E extends { highlight: boolean | null },
>(bonuses: B[], events: E[]): { bonuses: B[]; events: E[] } {
  return {
    bonuses: bonuses.filter((bonus) => bonus.highlight === true && bonus.bonus_type !== "coaching"),
    events: events.filter((event) => event.highlight === true),
  }
}
