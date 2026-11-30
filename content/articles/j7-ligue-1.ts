import type { EditorialArticle, EditorialArticleBlock } from "@/lib/articles"

const p = (text: string): EditorialArticleBlock => ({
  type: "paragraph",
  content: [{ text }],
})

const strong = (before: string, emphasis: string, after = "", emphasisFirst = false): EditorialArticleBlock => ({
  type: "paragraph",
  content: emphasisFirst
    ? [{ text: emphasis, strong: true }, { text: before }, ...(after ? [{ text: after }] : [])]
    : [{ text: before }, { text: emphasis, strong: true }, ...(after ? [{ text: after }] : [])],
})

export const j7Ligue1Gazette: EditorialArticle = {
  slug: "gazzattak-j7-2026-ligue-1",
  leagueSlug: "jakattak_ligue1",
  category: "GAZZETTE · JOURNÉE 7",
  eyebrow: "ÉDITION DU LUNDI 23 NOVEMBRE 2026 · LIGUE 1 & LIGUE 2",
  title: "LE GALACTIQUE TOMBE DE SON TRÔNE, BAB PERD SA PLACE DANS L'ASCENSEUR !",
  excerpt:
    "Un champion humilié, un dauphin qui prend sa revanche, des entraîneurs inspirés sur le banc et une course à la montée complètement relancée. La septième journée a redistribué les cartes dans les deux divisions. Et certains vont passer une semaine compliquée devant la presse.",
  publishedAt: "2026-11-23",
  author: "La Gazzattak",
  heroImage: "/images/editorial/j7-ligue-1.png",
  heroImageDimensions: { width: 1774, height: 887 },
  content: [
    { type: "heading", text: "📰 LA GAZZATTAK — J7" },
    p("ÉDITION DU LUNDI 23 NOVEMBRE 2026 · LIGUE 1 & LIGUE 2"),
    p("Un champion humilié, un dauphin qui prend sa revanche, des entraîneurs inspirés sur le banc et une course à la montée complètement relancée. La septième journée a redistribué les cartes dans les deux divisions. Et certains vont passer une semaine compliquée devant la presse."),
    { type: "heading", text: "🏆 LIGUE 1 — LE ROI EST À TERRE, LE CHAMPIONNAT EST VIVANT !" },
    { type: "heading", text: "OMT 3-0 GOLDEN ROOSTERS : THOMAS FAIT TOMBER LE GALACTIQUE !" },
    p("Il aura fallu attendre sept journées pour voir le champion en titre mordre la poussière. Mais quitte à tomber, autant le faire avec fracas !"),
    strong("", "Trois buts à zéro. Aucun but marqué.", " Les Golden Roosters ont été balayés par un OMT qui n'a laissé aucune chance à son adversaire."),
    p("Lopez, Gouiri et Koleosho ont signé les trois buts d'une victoire qui pourrait bien changer le cours du championnat."),
    p("L'entraîneur Thomas avait pourtant sorti le grand jeu en préparant un miroir tactique. Problème : Seb n'avait absolument rien prévu à refléter. Un dispositif sophistiqué pour finalement gagner à l'ancienne, avec des buts."),
    p("Après avoir longtemps subi la domination du Galactique, Thomas tient enfin sa revanche."),
    strong("Et le plus inquiétant pour Seb, c'est le classement : ", "cinq points d'avance vendredi, seulement deux ce lundi."),
    p("Le réseau d'influence des Rolando va devoir trouver autre chose que des excuses pour expliquer cette débâcle."),
    { type: "heading", text: "JAKATTAK 3-2 FILOU FC : XAVIER SAUVÉ PAR SON BANC !" },
    p("Après sa défaite lors du derby familial face à Seb, l'entraîneur Xavier devait impérativement réagir."),
    p("Mission accomplie, mais dans la douleur !"),
    p("Face à Filou FC, Jakattak s'impose 3-2 grâce notamment à une décision décisive :"),
    strong(" Sans ce changement, la victoire lui échappait.", "faire entrer Ousmane Dembélé, auteur du troisième but.", "", true),
    p("Une inspiration qui permet à Xavier de rester troisième, à quatre points de son frère."),
    p("Chez les Rolando, l'ambiance des prochains repas de famille pourrait bien changer. Le grand frère a perdu, le petit a gagné. Et seulement quatre points les séparent désormais."),
    { type: "heading", text: "JPP 1-3 RED STAR : LE MIROIR, LE BANC ET LA CATASTROPHE !" },
    p("Il y a des journées où rien ne fonctionne. Et puis il y a celle de l'entraîneur Mous."),
    p("Face au Red Star, JPP avait préparé son coup avec un Cheat Code. Mais l'entraîneur Ben avait installé un miroir."),
    strong("Résultat : ", "le piège se retourne contre JPP", ", avec un malus de 0,5 point qui permet au Red Star d'inscrire un deuxième but virtuel."),
    p("Et comme si cela ne suffisait pas, Mous avait laissé un buteur sur le banc."),
    strong(" À ce niveau-là, la commission technique ne parle plus d'erreur de coaching. Elle envisage un audit complet.", "Un bonus retourné contre lui, un buteur oublié et une défaite 3-1 à domicile.", "", true),
    p("Pour Ben, en revanche, l'opération est parfaite. Le Red Star remonte à la quatrième place et revient à cinq points du leader."),
    { type: "heading", text: "MAT FC 2-1 FC GOUDAL : MATHIEU A TROUVÉ LA BONNE FORMULE !" },
    p("Dans un match serré, Mat FC a fait la différence grâce à son banc."),
    p("L'entraîneur Mathieu a eu le nez creux en faisant entrer un buteur, permettant à son équipe de s'imposer 2-1."),
    p("Le McDo+ préparé avant la rencontre n'a finalement eu aucune influence sur le résultat. Le véritable ingrédient gagnant se trouvait sur le banc."),
    p("En face, FC Goudal poursuit sa descente aux enfers avec une quatrième défaite consécutive."),
    strong(" Pour l'entraîneur Alex, le maintien commence à ressembler à une opération de sauvetage.", "Cinq défaites en sept matchs et une dernière place au classement.", "", true),
  ],
}
