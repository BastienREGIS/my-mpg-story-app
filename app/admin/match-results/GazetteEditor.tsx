"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { DashboardStoryHero } from "@/components/dashboard/DashboardStoryHero"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SaveConfirmation } from "./SaveConfirmation"
import { getBrowserSupabase } from "@/lib/supabase/browser"
import type { GazetteRecord } from "@/lib/gazettes"
import { createGazetteImageUploadAction, getGazetteWorkspaceState, saveGazetteAction, useAutomaticHeadlineAction } from "./gazette-actions"

type RecordWithImage = GazetteRecord & { image_url: string | null }
type Props = {
  leagueSlug: string
  leagueName: string
  seasonId: string
  seasonName: string
  matchdayNumber: number | null
  outside?: boolean
  onSelectMatchday?: (number: string) => void
}

type EditorDraft = { headline: string; excerpt: string; feature: boolean }
type Confirmation = { title: string; description: string; dashboardHref?: string }
const emptyDraft: EditorDraft = { headline: "", excerpt: "", feature: true }

export function GazetteEditor({
  leagueSlug, leagueName, seasonId, seasonName, matchdayNumber, outside = false, onSelectMatchday,
}: Props) {
  const [auth, setAuth] = useState<"checking" | "denied" | "unavailable" | "authorized">("checking")
  const [records, setRecords] = useState<RecordWithImage[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selectedIdRef = useRef<string | null>(null)
  const [draft, setDraft] = useState<EditorDraft>(emptyDraft)
  const [image, setImage] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState("")
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)

  const contextKey = `${leagueSlug}:${seasonId}:${outside ? "outside" : matchdayNumber ?? "none"}`
  const storageKey = (id: string | null) => `gazzattak:gazette-draft:${contextKey}:${id ?? "new"}`
  const currentRecord = records.find((row) => row.id === selectedId) ?? null
  const relevantHistory = useMemo(
    () => records.filter((row) => outside ? row.matchday_number === null : row.matchday_number !== null),
    [records, outside]
  )

  const restoreDraft = useCallback((record: RecordWithImage | null, featuredId: string | null) => {
    const base = {
      headline: record?.headline ?? "",
      excerpt: record?.excerpt ?? "",
      feature: record ? record.id === featuredId : true,
    }
    try {
      const raw = localStorage.getItem(storageKey(record?.id ?? null))
      if (raw) {
        const saved = JSON.parse(raw) as Partial<EditorDraft>
        if (typeof saved.headline === "string" && typeof saved.excerpt === "string" && typeof saved.feature === "boolean") {
          setDraft({ headline: saved.headline, excerpt: saved.excerpt, feature: saved.feature })
          return
        }
      }
    } catch { /* stockage local indisponible */ }
    setDraft(base)
  }, [contextKey])

  const load = useCallback(async () => {
    if (!seasonId) return
    const result = await getGazetteWorkspaceState(leagueSlug, seasonId)
    if (!result.authorized) {
      setAuth("denied")
      setMessage(result.message ?? "Connexion administrateur requise.")
      return
    }
    if (!result.ready) {
      setAuth("unavailable")
      setMessage(result.message ?? "Publication indisponible.")
      return
    }
    setAuth("authorized")
    setRecords(result.records)
    setActiveId(result.activeId)
    setMessage(result.message ?? "")
    const row = outside
      ? result.records.find((item) => item.id === selectedIdRef.current) ?? null
      : result.records.find((item) => item.matchday_number === matchdayNumber) ?? null
    selectedIdRef.current = row?.id ?? null
    setSelectedId(row?.id ?? null)
    restoreDraft(row, result.activeId)
    setReady(true)
  }, [leagueSlug, seasonId, outside, matchdayNumber, restoreDraft])

  useEffect(() => {
    void load().catch(() => {
      setAuth("denied")
      setMessage("Publication indisponible. Rechargez la page et réessayez.")
    })
  }, [load])

  useEffect(() => {
    if (!ready) return
    try { localStorage.setItem(storageKey(selectedId), JSON.stringify(draft)) } catch { /* stockage local indisponible */ }
  }, [draft, selectedId, ready, contextKey])

  useEffect(() => {
    if (!image) { setPreviewUrl(null); return }
    const url = URL.createObjectURL(image)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [image])

  function changeDraft(next: EditorDraft) {
    setConfirmation(null)
    setMessage("")
    setDraft(next)
    try { localStorage.setItem(storageKey(selectedIdRef.current), JSON.stringify(next)) } catch { /* stockage local indisponible */ }
  }

  async function save(intent: "draft" | "publish") {
    setPending(true)
    setMessage("")
    try {
      const data = new FormData()
      data.set("leagueSlug", leagueSlug)
      data.set("seasonId", seasonId)
      data.set("matchdayNumber", outside ? "" : String(matchdayNumber ?? ""))
      data.set("id", selectedId ?? "")
      data.set("headline", draft.headline)
      data.set("excerpt", draft.excerpt)
      data.set("intent", intent)
      if (draft.feature) data.set("feature", "on")
      if (image) {
        const signed = await createGazetteImageUploadAction(leagueSlug, seasonId, image.type, image.size)
        if (!signed.ok || !signed.path || !signed.token) {
          setMessage(signed.message)
          return
        }
        const { error } = await getBrowserSupabase().storage.from("gazette-covers")
          .uploadToSignedUrl(signed.path, signed.token, image, { contentType: image.type })
        if (error) {
          setMessage(`Import de l’image impossible : ${error.message}`)
          return
        }
        data.set("imagePath", signed.path)
      }
      const result = await saveGazetteAction(data)
      if (result.ok) {
        try { localStorage.removeItem(storageKey(selectedId)) } catch { /* ignore */ }
        selectedIdRef.current = result.id ?? selectedId
        setSelectedId(selectedIdRef.current)
        setImage(null)
        await load()
        setMessage("")
        setConfirmation(intent === "draft"
          ? { title: "Brouillon enregistré", description: `${leagueName} · ${outside ? "Hors journée" : `Journée ${matchdayNumber}`} : votre gazette est sauvegardée et pourra être reprise plus tard.` }
          : {
              title: draft.feature ? "Gazette publiée et mise à la Une" : "Gazette publiée",
              description: `${leagueName} · ${outside ? "Hors journée" : `Journée ${matchdayNumber}`} : ${draft.feature ? "la nouvelle manchette est visible sur le tableau de bord." : "la gazette est enregistrée. Elle ne remplace pas la Une actuelle."}`,
              dashboardHref: `/ligue/${leagueSlug}`,
            })
      } else {
        setConfirmation(null)
        setMessage(result.message)
      }
    } catch {
      setMessage("Enregistrement indisponible. Votre texte reste dans ce navigateur.")
    } finally {
      setPending(false)
    }
  }

  async function showAutomatic() {
    setPending(true)
    try {
      const result = await useAutomaticHeadlineAction(leagueSlug, seasonId)
      if (result.ok) {
        await load()
        setMessage("")
        setConfirmation({
          title: "Une automatique rétablie",
          description: `${leagueName} : la publication manuelle n’est plus en Une. Les gazettes restent dans l’historique.`,
          dashboardHref: `/ligue/${leagueSlug}`,
        })
      } else {
        setConfirmation(null)
        setMessage(result.message)
      }
    } catch {
      setMessage("Retour à la Une automatique indisponible. Réessayez dans un instant.")
    } finally {
      setPending(false)
    }
  }

  function selectRecord(record: RecordWithImage) {
    if (!outside && record.matchday_number !== matchdayNumber) {
      onSelectMatchday?.(String(record.matchday_number))
      return
    }
    selectedIdRef.current = record.id
    setConfirmation(null)
    setSelectedId(record.id)
    restoreDraft(record, activeId)
    setImage(null)
    setMessage("")
  }

  if (!seasonId) return <p className="text-sm text-muted-foreground">Choisissez une ligue avec une saison courante.</p>
  if (!outside && !matchdayNumber) return <p className="text-sm text-muted-foreground">Choisissez d’abord une journée dans le formulaire de résultats.</p>

  if (auth !== "authorized") return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{auth === "checking" ? "Chargement des gazettes…" : auth === "unavailable" ? "La publication des gazettes doit être installée avant de pouvoir enregistrer une image ou un texte." : "Session administrateur expirée. Rechargez la page et reconnectez-vous."}</p>
      {message ? <p role="alert" className="text-sm text-destructive">{message}</p> : null}
    </div>
  )

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Rattachement : <strong className="text-foreground">{leagueName} · {seasonName} · {outside ? "hors journée" : `journée ${matchdayNumber}`}</strong>
      </p>
      <div className="grid gap-4">
        <div className="space-y-2">
          <Label htmlFor={`gazette-headline-${outside}`}>Manchette</Label>
          <Input id={`gazette-headline-${outside}`} maxLength={220} value={draft.headline} onChange={(e) => changeDraft({ ...draft, headline: e.target.value })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`gazette-excerpt-${outside}`}>Chapô</Label>
          <textarea id={`gazette-excerpt-${outside}`} rows={5} maxLength={1800} value={draft.excerpt} onChange={(e) => changeDraft({ ...draft, excerpt: e.target.value })} className="border-input w-full rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`gazette-image-${outside}`}>Image de Une (JPEG, PNG ou WebP, 5 Mo maximum)</Label>
          <Input id={`gazette-image-${outside}`} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setImage(e.target.files?.[0] ?? null)} />
          {currentRecord?.image_path && !image ? <p className="text-xs text-muted-foreground">Image existante conservée si aucun fichier n’est choisi.</p> : null}
        </div>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={draft.feature} onChange={(e) => changeDraft({ ...draft, feature: e.target.checked })} />
          Afficher à la Une lors de la publication
        </label>
      </div>

      <details className="rounded-lg border border-border/70 p-3">
        <summary className="cursor-pointer text-sm font-semibold">Prévisualiser la Une</summary>
        <div className="mt-4">
          <DashboardStoryHero
            leagueName={leagueName} seasonName={seasonName}
            contextLabel={outside ? "Hors journée" : `Journée ${matchdayNumber}`}
            headlineSegments={[{ text: draft.headline || "Votre manchette" }]}
            dek={draft.excerpt || "Votre chapô apparaîtra ici."}
            imageSrc={previewUrl ?? currentRecord?.image_url ?? null}
          />
          <p className="text-xs text-muted-foreground">Aperçu à la largeur de cet écran. Une gazette courte n’ajoute pas de page d’article.</p>
        </div>
      </details>

      <div className="flex flex-wrap gap-2">
        {currentRecord?.status !== "published" ? (
          <Button type="button" variant="outline" disabled={pending || !draft.headline.trim() || !draft.excerpt.trim()} onClick={() => void save("draft")}>Enregistrer le brouillon</Button>
        ) : null}
        <Button type="button" disabled={pending || !draft.headline.trim() || !draft.excerpt.trim()} onClick={() => void save("publish")}>{pending ? "Enregistrement…" : "Publier la gazette"}</Button>
        {activeId ? (
          <Button type="button" variant="ghost" disabled={pending} onClick={() => void showAutomatic()}>Revenir à la Une automatique</Button>
        ) : null}
      </div>
      {message ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{message}</p> : null}
      {confirmation ? <SaveConfirmation {...confirmation} /> : null}

      {relevantHistory.length > 0 ? (
        <div className="space-y-2 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Historique des gazettes</h3>
          <ul className="space-y-2">
            {relevantHistory.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{row.matchday_number ? `J${row.matchday_number} · ` : ""}{row.headline}</span>
                <span className="text-xs text-muted-foreground">{row.id === activeId ? "À la Une" : row.status === "draft" ? "Brouillon" : "Publiée"}</span>
                <Button type="button" variant="outline" size="sm" onClick={() => selectRecord(row)}>Modifier</Button>
              </li>
            ))}
          </ul>
          {outside && selectedId ? <Button type="button" variant="ghost" size="sm" onClick={() => { selectedIdRef.current = null; setSelectedId(null); restoreDraft(null, activeId); setImage(null) }}>Nouvelle publication hors journée</Button> : null}
        </div>
      ) : null}
    </div>
  )
}
