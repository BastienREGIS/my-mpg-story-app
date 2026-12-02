/** Seuls ces types consomment une utilisation dans l'inventaire MPG. */
export const OFFICIAL_BONUS_TYPES = [
  "zahia", "suarez", "cheat_code", "4decat", "miroir",
  "tonton_pat", "valise_nanard", "mcdo_plus", "capitaine",
] as const

export function isOfficialBonusType(value: string): boolean {
  return OFFICIAL_BONUS_TYPES.some((type) => type === value)
}
