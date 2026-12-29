"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import confetti from "canvas-confetti"
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  HelpCircle,
  Image as ImageIcon,
  Lightbulb,
  RotateCcw,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
} from "lucide-react"
import { playPronunciation } from "@/lib/dictionary"
import { playKidSound } from "@/lib/kids-utils"
import {
  anyDeckUsesArasaac,
  deckUsesArasaac,
  resolveVisualImageUrl,
  VOCAB_FLASHCARD_DECKS,
  type VocabDeckAccent,
  type VocabFlashcardDeck,
  type VocabFlashcardItem,
} from "@/lib/vocab-flashcards"
import {
  getDeckSrsStats,
  loadVocabSrs,
  orderDeckCardsForSession,
  recordVocabCardRating,
  resetDeckSrs,
  type VocabSrsMap,
} from "@/lib/vocab-srs"

export type VocabStudyMode = "picture" | "audio" | "es_to_en"

export type VocabFlashcardsProps = {
  theme?: "kids" | "classic"
  onBack?: () => void
  backLabel?: string
  onDeckComplete?: (deckId: string, masteredCount: number) => void
  muted?: boolean
}

const ACCENT_STYLES: Record<
  VocabDeckAccent,
  { card: string; badge: string; bar: string; iconBg: string }
> = {
  rose: {
    card: "border-rose-300 bg-gradient-to-b from-rose-50 to-white hover:border-rose-400",
    badge: "bg-rose-100 text-rose-800",
    bar: "bg-rose-500",
    iconBg: "bg-rose-100",
  },
  emerald: {
    card: "border-emerald-300 bg-gradient-to-b from-emerald-50 to-white hover:border-emerald-400",
    badge: "bg-emerald-100 text-emerald-800",
    bar: "bg-emerald-500",
    iconBg: "bg-emerald-100",
  },
  sky: {
    card: "border-sky-300 bg-gradient-to-b from-sky-50 to-white hover:border-sky-400",
    badge: "bg-sky-100 text-sky-800",
    bar: "bg-sky-500",
    iconBg: "bg-sky-100",
  },
  amber: {
    card: "border-amber-300 bg-gradient-to-b from-amber-50 to-white hover:border-amber-400",
    badge: "bg-amber-100 text-amber-900",
    bar: "bg-amber-500",
    iconBg: "bg-amber-100",
  },
  violet: {
    card: "border-violet-300 bg-gradient-to-b from-violet-50 to-white hover:border-violet-400",
    badge: "bg-violet-100 text-violet-800",
    bar: "bg-violet-500",
    iconBg: "bg-violet-100",
  },
  orange: {
    card: "border-orange-300 bg-gradient-to-b from-orange-50 to-white hover:border-orange-400",
    badge: "bg-orange-100 text-orange-800",
    bar: "bg-orange-500",
    iconBg: "bg-orange-100",
  },
  teal: {
    card: "border-teal-300 bg-gradient-to-b from-teal-50 to-white hover:border-teal-400",
    badge: "bg-teal-100 text-teal-800",
    bar: "bg-teal-500",
    iconBg: "bg-teal-100",
  },
  indigo: {
    card: "border-indigo-300 bg-gradient-to-b from-indigo-50 to-white hover:border-indigo-400",
    badge: "bg-indigo-100 text-indigo-800",
    bar: "bg-indigo-500",
    iconBg: "bg-indigo-100",
  },
  pink: {
    card: "border-pink-300 bg-gradient-to-b from-pink-50 to-white hover:border-pink-400",
    badge: "bg-pink-100 text-pink-800",
    bar: "bg-pink-500",
    iconBg: "bg-pink-100",
  },
  cyan: {
    card: "border-cyan-300 bg-gradient-to-b from-cyan-50 to-white hover:border-cyan-400",
    badge: "bg-cyan-100 text-cyan-800",
    bar: "bg-cyan-500",
    iconBg: "bg-cyan-100",
  },
}

function speakEnglish(text: string, slow = false) {
  if (typeof window === "undefined") return
  if (!slow) {
    void playPronunciation(text)
    return
  }
  if (!("speechSynthesis" in window)) return
  try {
    window.speechSynthesis.cancel()
    const utt = new SpeechSynthesisUtterance(text)
    utt.lang = "en-US"
    utt.rate = 0.65
    window.speechSynthesis.speak(utt)
  } catch {
    void playPronunciation(text)
  }
}

function buildLetterHint(word: string): string {
  const clean = word.split("/")[0]?.trim() || word.trim()
  return clean
    .split(/\s+/)
    .map((part) => {
      if (part.length <= 1) return part
      return `${part[0]} ${Array(Math.max(1, part.length - 1)).fill("_").join(" ")}`
    })
    .join("   ")
}

function CardVisual({
  card,
  size = "lg",
}: {
  card: VocabFlashcardItem
  size?: "lg" | "sm"
}) {
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [card.id])

  if (card.visual.kind === "color") {
    const dim = size === "lg" ? "size-44 sm:size-52 rounded-[2rem]" : "size-20 sm:size-24 rounded-2xl"
    return (
      <div
        className={`${dim} shrink-0 shadow-lg ring-1 ring-black/5 transition-transform`}
        style={{
          backgroundColor: card.visual.hex,
          border: card.visual.borderHex ? `4px solid ${card.visual.borderHex}` : "4px solid rgba(255,255,255,0.9)",
        }}
        role="img"
        aria-label="Color para adivinar"
      />
    )
  }

  const imageUrl = resolveVisualImageUrl(card.visual)
  const containerClass =
    size === "lg"
      ? "size-48 sm:size-56 rounded-3xl bg-white p-3 shadow-md ring-1 ring-slate-200/80 flex items-center justify-center"
      : "size-20 sm:size-24 rounded-2xl bg-white p-1.5 shadow-sm ring-1 ring-slate-200/80 flex items-center justify-center"

  if (!imageUrl || imgFailed) {
    return (
      <div className={containerClass} aria-label="Ilustración para adivinar">
        <span className={size === "lg" ? "text-8xl leading-none select-none" : "text-5xl leading-none select-none"}>
          {card.fallbackEmoji}
        </span>
      </div>
    )
  }

  return (
    <div className={containerClass}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageUrl}
        alt=""
        onError={() => setImgFailed(true)}
        className="h-full w-full object-contain select-none pointer-events-none"
        draggable={false}
      />
    </div>
  )
}

function ArasaacCredit({ isKids }: { isKids: boolean }) {
  return (
    <p
      className={`text-center text-[11px] leading-relaxed ${
        isKids ? "text-slate-500" : "text-muted-foreground"
      }`}
    >
      Pictogramas:{" "}
      <a
        href="https://arasaac.org"
        target="_blank"
        rel="noopener noreferrer"
        className="underline hover:text-primary"
      >
        ARASAAC
      </a>{" "}
      (Sergio Palao · Gobierno de Aragón) · Licencia{" "}
      <a
        href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.es"
        target="_blank"
        rel="noopener noreferrer"
        className="underline hover:text-primary"
      >
        CC BY-NC-SA 4.0
      </a>
    </p>
  )
}

export function VocabFlashcards({
  theme = "kids",
  onBack,
  backLabel = "Volver",
  onDeckComplete,
  muted = false,
}: VocabFlashcardsProps) {
  const isKids = theme === "kids"
  const [srs, setSrs] = useState<VocabSrsMap>({})
  const [activeDeckId, setActiveDeckId] = useState<string | null>(null)
  const [studyMode, setStudyMode] = useState<VocabStudyMode>("picture")
  const [autoAudio, setAutoAudio] = useState(true)
  const [queue, setQueue] = useState<VocabFlashcardItem[]>([])
  const [sessionMasteredIds, setSessionMasteredIds] = useState<string[]>([])
  const [flipped, setFlipped] = useState(false)
  const [showHint, setShowHint] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    setSrs(loadVocabSrs())
  }, [])

  const activeDeck = useMemo(
    () => VOCAB_FLASHCARD_DECKS.find((d) => d.id === activeDeckId) ?? null,
    [activeDeckId],
  )

  const totalCardsAllDecks = useMemo(
    () => VOCAB_FLASHCARD_DECKS.reduce((acc, d) => acc + d.cards.length, 0),
    [],
  )

  const totalMasteredAllDecks = useMemo(
    () =>
      VOCAB_FLASHCARD_DECKS.reduce(
        (acc, d) => acc + getDeckSrsStats(d, srs).mastered,
        0,
      ),
    [srs],
  )

  const startDeck = useCallback(
    (deck: VocabFlashcardDeck, forceShuffleAll = false) => {
      const freshSrs = loadVocabSrs()
      setSrs(freshSrs)
      const ordered = forceShuffleAll
        ? [...deck.cards].sort(() => Math.random() - 0.5)
        : orderDeckCardsForSession(deck.cards, freshSrs)
      setActiveDeckId(deck.id)
      setQueue(ordered)
      setSessionMasteredIds([])
      setFlipped(false)
      setShowHint(false)
      setDone(false)
    },
    [],
  )

  const current = queue[0] ?? null

  const handleFlip = useCallback(() => {
    if (!current) return
    setFlipped((prev) => {
      const next = !prev
      if (next && autoAudio) {
        speakEnglish(current.en, false)
      }
      return next
    })
  }, [current, autoAudio])

  const handleRate = useCallback(
    (rating: "again" | "hard" | "know") => {
      if (!current || !activeDeck) return

      const updatedSrs = recordVocabCardRating(current.id, rating)
      setSrs(updatedSrs)

      const rest = queue.slice(1)
      let nextQueue: VocabFlashcardItem[]

      if (rating === "know") {
        if (isKids) playKidSound("correct", muted)
        const nextMastered = sessionMasteredIds.includes(current.id)
          ? sessionMasteredIds
          : [...sessionMasteredIds, current.id]
        setSessionMasteredIds(nextMastered)
        nextQueue = rest
        if (nextQueue.length === 0) {
          setDone(true)
          onDeckComplete?.(activeDeck.id, nextMastered.length)
          confetti({
            particleCount: 100,
            spread: 75,
            origin: { y: 0.62 },
            colors: isKids
              ? ["#ff6b6b", "#ffd93d", "#4ecdc4", "#38bdf8", "#a855f7"]
              : ["#1f4d3e", "#d6a84b"],
          })
        }
      } else if (rating === "again") {
        const insertAt = Math.min(2, rest.length)
        nextQueue = [...rest.slice(0, insertAt), current, ...rest.slice(insertAt)]
      } else {
        nextQueue = [...rest, current]
      }

      setFlipped(false)
      setShowHint(false)
      setQueue(nextQueue)

      if (nextQueue.length > 0 && studyMode === "audio" && autoAudio) {
        const upcoming = nextQueue[0]
        setTimeout(() => speakEnglish(upcoming.en, false), 150)
      }
    },
    [activeDeck, autoAudio, current, isKids, muted, onDeckComplete, queue, sessionMasteredIds, studyMode],
  )

  // Keyboard shortcuts during active session
  useEffect(() => {
    if (!activeDeck || done) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === " " || e.key === "Enter") {
        if (!flipped) {
          e.preventDefault()
          handleFlip()
        }
      } else if (flipped && e.key === "1") {
        e.preventDefault()
        handleRate("again")
      } else if (flipped && e.key === "2") {
        e.preventDefault()
        handleRate("hard")
      } else if (flipped && e.key === "3") {
        e.preventDefault()
        handleRate("know")
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [activeDeck, done, flipped, handleFlip, handleRate])

  // =========================================================================
  // VIEW A: DECK BROWSER
  // =========================================================================
  if (!activeDeck) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8 md:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className={isKids ? "kids-btn-secondary py-2 px-4 text-sm" : "button-back"}
            >
              <ArrowLeft size={16} /> {backLabel}
            </button>
          ) : (
            <span />
          )}
          <span
            className={
              isKids
                ? "inline-flex items-center gap-1.5 rounded-full border-2 border-emerald-300 bg-emerald-50 px-3.5 py-1.5 text-xs font-extrabold text-emerald-800"
                : "tag font-mono"
            }
          >
            <CheckCircle2 size={14} /> {totalMasteredAllDecks}/{totalCardsAllDecks} dominadas
          </span>
        </div>

        <div
          className={
            isKids
              ? "kids-card flex flex-col gap-2 bg-gradient-to-r from-amber-50 via-white to-sky-50"
              : "rounded-xl border border-border bg-card p-6 shadow-sm flex flex-col gap-2"
          }
        >
          <span
            className={
              isKids
                ? "inline-flex self-start rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900"
                : "tag self-start text-[10px] font-mono"
            }
          >
            {VOCAB_FLASHCARD_DECKS.length} temas visuales · SRS
          </span>
          <h1
            className={
              isKids
                ? "font-kids text-3xl font-bold text-slate-900"
                : "font-serif text-3xl text-foreground"
            }
          >
            Flashcards Visuales por Tema
          </h1>
          <p className={isKids ? "text-sm font-medium text-slate-600" : "text-sm text-muted-foreground"}>
            Mirá la imagen, pensá la palabra en inglés y dala vuelta para comprobar con audio normal o lento.
            Tu progreso se guarda tarjeta por tarjeta.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {VOCAB_FLASHCARD_DECKS.map((deck) => {
            const stats = getDeckSrsStats(deck, srs)
            const pct = Math.round((stats.mastered / Math.max(stats.total, 1)) * 100)
            const accent = ACCENT_STYLES[deck.accentColor] ?? ACCENT_STYLES.sky
            const isComplete = stats.total > 0 && stats.mastered === stats.total

            return (
              <button
                key={deck.id}
                type="button"
                onClick={() => startDeck(deck)}
                className={
                  isKids
                    ? `flex flex-col justify-between gap-4 rounded-3xl border-4 ${accent.card} p-5 text-left shadow-md transition-transform hover:-translate-y-1`
                    : "flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-5 text-left shadow-sm transition-colors hover:border-primary/50 hover:bg-secondary/20"
                }
              >
                <div className="flex items-start justify-between gap-3">
                  <span
                    className={`flex size-14 shrink-0 items-center justify-center rounded-2xl text-3xl ${accent.iconBg}`}
                  >
                    {deck.icon}
                  </span>
                  <div className="flex flex-col items-end gap-1">
                    <span
                      className={
                        isKids
                          ? `rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${accent.badge}`
                          : "tag text-[10px] font-mono"
                      }
                    >
                      {deck.cards.length} tarjetas
                    </span>
                    {isComplete && (
                      <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-amber-600">
                        <Star size={12} className="fill-amber-400 text-amber-500" /> ¡Completo!
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <h2
                    className={
                      isKids
                        ? "font-kids text-2xl font-bold text-slate-900 leading-tight"
                        : "font-serif text-xl font-semibold text-foreground leading-tight"
                    }
                  >
                    {deck.titleEn}
                  </h2>
                  <p className="text-xs font-bold text-slate-600 mt-0.5">{deck.titleEs}</p>
                  <p className="text-xs text-slate-500 mt-1.5 leading-snug">{deck.descriptionEs}</p>
                </div>

                <div className="flex flex-col gap-1.5 pt-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                    <span>
                      {stats.mastered}/{stats.total} dominadas
                    </span>
                    <span>{pct}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                    <div
                      className={`h-full transition-all duration-300 ${isKids ? accent.bar : "bg-primary"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </button>
            )
          })}
        </div>

        {anyDeckUsesArasaac() && (
          <div className="pt-2">
            <ArasaacCredit isKids={isKids} />
          </div>
        )}
      </div>
    )
  }

  // =========================================================================
  // VIEW B: DECK COMPLETED
  // =========================================================================
  const accent = ACCENT_STYLES[activeDeck.accentColor] ?? ACCENT_STYLES.sky

  if (done) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center gap-6 px-4 py-12 text-center">
        <div
          className={
            isKids
              ? "w-full rounded-3xl border-4 border-emerald-400 bg-white p-8 shadow-xl flex flex-col items-center gap-4"
              : "w-full rounded-xl border border-border bg-card p-8 shadow-sm flex flex-col items-center gap-4"
          }
        >
          <span className="text-6xl">{activeDeck.icon}</span>
          <Sparkles size={32} className="text-amber-500" />
          <h2 className={isKids ? "font-kids text-3xl font-bold text-slate-900" : "font-serif text-3xl"}>
            {isKids ? "¡Mazo completado! 🌟" : "¡Repaso completado!"}
          </h2>
          <p className="text-sm text-muted-foreground">
            Dominaste <strong>{sessionMasteredIds.length}</strong> tarjetas de{" "}
            <strong>
              {activeDeck.titleEn} ({activeDeck.titleEs})
            </strong>
            .
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => startDeck(activeDeck, true)}
              className={isKids ? "kids-btn-primary" : "button-primary"}
            >
              <RotateCcw size={16} /> Repasar de nuevo
            </button>
            <button
              type="button"
              onClick={() => {
                const updated = resetDeckSrs(activeDeck)
                setSrs(updated)
                startDeck(activeDeck, true)
              }}
              className={isKids ? "kids-btn-secondary" : "button-secondary"}
            >
              Reiniciar progreso
            </button>
            <button
              type="button"
              onClick={() => setActiveDeckId(null)}
              className={isKids ? "kids-btn-secondary" : "button-secondary"}
            >
              <ArrowLeft size={16} /> Elegir otro tema
            </button>
          </div>
        </div>
        {deckUsesArasaac(activeDeck) && <ArasaacCredit isKids={isKids} />}
      </div>
    )
  }

  // =========================================================================
  // VIEW C: ACTIVE FLASHCARD STUDY SESSION
  // =========================================================================
  const progressPct = Math.round(
    (sessionMasteredIds.length / Math.max(activeDeck.cards.length, 1)) * 100,
  )

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6 md:px-6 md:py-8">
      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setActiveDeckId(null)}
          className={isKids ? "kids-btn-secondary py-2 px-4 text-sm" : "button-back"}
        >
          <ArrowLeft size={16} /> Temas
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoAudio((v) => !v)}
            className={
              isKids
                ? `inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1 text-xs font-bold transition-colors ${
                    autoAudio
                      ? "border-sky-300 bg-sky-50 text-sky-800"
                      : "border-slate-200 bg-white text-slate-500"
                  }`
                : "button-secondary min-h-8 px-2.5 py-1 text-xs"
            }
            title="Reproducir audio automáticamente al dar vuelta la tarjeta"
          >
            {autoAudio ? <Volume2 size={14} /> : <VolumeX size={14} />}
            <span className="hidden sm:inline">Auto-audio</span>
          </button>
          <span
            className={
              isKids
                ? `rounded-full px-3 py-1 text-xs font-extrabold ${accent.badge}`
                : "tag font-mono"
            }
          >
            {sessionMasteredIds.length}/{activeDeck.cards.length} dominadas
          </span>
        </div>
      </div>

      {/* Progress bar */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
          <span>
            {activeDeck.icon} {activeDeck.titleEn} · {activeDeck.titleEs}
          </span>
          <span className="font-mono">Quedan {queue.length}</span>
        </div>
        <div
          className={
            isKids
              ? "h-3 rounded-full bg-amber-100 overflow-hidden border border-amber-300"
              : "h-1.5 rounded-full bg-secondary overflow-hidden"
          }
        >
          <div
            className={`h-full transition-all duration-300 ${isKids ? accent.bar : "bg-primary"}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Study mode selector */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {(
          [
            { id: "picture", label: "Imagen → Palabra", icon: <ImageIcon size={14} /> },
            { id: "audio", label: "Audio → Adivinar", icon: <Volume2 size={14} /> },
            { id: "es_to_en", label: "Español → Inglés", icon: <Sparkles size={14} /> },
          ] as const
        ).map((mode) => {
          const active = studyMode === mode.id
          return (
            <button
              key={mode.id}
              type="button"
              onClick={() => {
                setStudyMode(mode.id)
                setFlipped(false)
                setShowHint(false)
                if (mode.id === "audio" && current) {
                  speakEnglish(current.en, false)
                }
              }}
              className={
                isKids
                  ? `inline-flex items-center gap-1.5 rounded-full border-2 px-3.5 py-1.5 text-xs font-extrabold transition-all ${
                      active
                        ? "border-sky-500 bg-sky-500 text-white shadow-sm"
                        : "border-sky-200 bg-white text-slate-700 hover:bg-sky-50"
                    }`
                  : `inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground"
                    }`
              }
            >
              {mode.icon}
              {mode.label}
            </button>
          )
        })}
      </div>

      {/* Flashcard Stage */}
      {current && (
        <div
          className={
            isKids
              ? "rounded-3xl border-4 border-sky-300 bg-white p-5 sm:p-8 shadow-xl flex flex-col gap-5"
              : "rounded-xl border border-border bg-card p-5 sm:p-8 shadow-sm flex flex-col gap-5"
          }
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={
                isKids
                  ? "rounded-full bg-slate-100 px-3 py-1 text-[10px] font-extrabold tracking-wider text-slate-600 uppercase"
                  : "tag text-[10px] font-mono"
              }
            >
              {flipped ? "DORSO · RESPUESTA" : "FRENTE · ¿QUÉ ES?"}
            </span>

            {!flipped && (studyMode === "picture" || studyMode === "es_to_en") && (
              <button
                type="button"
                onClick={() => setShowHint((v) => !v)}
                className={
                  isKids
                    ? "inline-flex items-center gap-1.5 rounded-full border-2 border-amber-300 bg-amber-50 px-3 py-1 text-xs font-extrabold text-amber-900 hover:bg-amber-100"
                    : "button-secondary min-h-8 px-3 py-1 text-xs"
                }
              >
                <Lightbulb size={14} />
                {showHint ? "Ocultar pista" : studyMode === "es_to_en" ? "Ver dibujo" : "Pista"}
              </button>
            )}

            {flipped && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => speakEnglish(current.en, false)}
                  className="button-secondary py-1 px-2.5 text-xs min-h-8"
                  title="Escuchar pronunciación"
                >
                  <Volume2 size={14} className="text-primary" /> Escuchar
                </button>
                <button
                  type="button"
                  onClick={() => speakEnglish(current.en, true)}
                  className="button-secondary py-1 px-2.5 text-xs min-h-8"
                  title="Escuchar más lento"
                >
                  🐢 Lento
                </button>
              </div>
            )}
          </div>

          <div
            role="button"
            tabIndex={0}
            onClick={handleFlip}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                handleFlip()
              }
            }}
            className={`min-h-72 sm:min-h-80 rounded-2xl border-2 border-dashed p-6 flex flex-col items-center justify-center text-center gap-4 cursor-pointer transition-colors ${
              flipped
                ? isKids
                  ? "border-emerald-400 bg-emerald-50/50"
                  : "border-primary/50 bg-primary/5"
                : isKids
                ? "border-amber-300 bg-amber-50/40 hover:bg-amber-50/70"
                : "border-border bg-secondary/25 hover:bg-secondary/40"
            }`}
          >
            {/* FRONT FACE */}
            {!flipped ? (
              <>
                {studyMode === "picture" && (
                  <>
                    <CardVisual card={current} size="lg" />
                    {showHint && (
                      <div className="flex flex-col items-center gap-1">
                        <span className="font-mono text-lg font-bold tracking-widest text-amber-800 bg-amber-100 border border-amber-300 rounded-xl px-4 py-1.5">
                          {buildLetterHint(current.en)}
                        </span>
                      </div>
                    )}
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 mt-1">
                      <Eye size={14} /> Decí la palabra en inglés y tocá para comprobar
                    </span>
                  </>
                )}

                {studyMode === "audio" && (
                  <>
                    <div
                      className="flex flex-col items-center gap-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => speakEnglish(current.en, false)}
                        className={
                          isKids
                            ? "flex size-28 items-center justify-center rounded-full bg-sky-500 text-white shadow-lg ring-8 ring-sky-100 hover:bg-sky-600 active:scale-95 transition-all"
                            : "flex size-24 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md hover:opacity-90 transition-opacity"
                        }
                        aria-label="Escuchar palabra en inglés"
                      >
                        <Volume2 size={44} />
                      </button>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => speakEnglish(current.en, false)}
                          className="button-secondary py-1.5 px-3 text-xs min-h-8"
                        >
                          <Volume2 size={14} /> Normal
                        </button>
                        <button
                          type="button"
                          onClick={() => speakEnglish(current.en, true)}
                          className="button-secondary py-1.5 px-3 text-xs min-h-8"
                        >
                          🐢 Lento
                        </button>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 mt-2">
                      <Eye size={14} /> ¿Qué palabra escuchaste? Tocá la tarjeta para ver
                    </span>
                  </>
                )}

                {studyMode === "es_to_en" && (
                  <>
                    {showHint && <CardVisual card={current} size="sm" />}
                    <p
                      className={
                        isKids
                          ? "font-kids text-4xl sm:text-5xl font-bold text-slate-900"
                          : "font-serif text-4xl sm:text-5xl font-semibold text-foreground"
                      }
                    >
                      {current.es}
                    </p>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 mt-2">
                      <Eye size={14} /> ¿Cómo se dice en inglés? Tocá para comprobar
                    </span>
                  </>
                )}
              </>
            ) : (
              /* BACK FACE */
              <>
                <CardVisual card={current} size="sm" />
                <div className="flex flex-col items-center gap-1">
                  <p
                    className={
                      isKids
                        ? "font-kids text-4xl sm:text-5xl font-bold text-emerald-700 leading-tight"
                        : "font-serif text-4xl sm:text-5xl font-semibold text-primary leading-tight"
                    }
                  >
                    {current.en}
                  </p>
                  <p className="text-base sm:text-lg font-semibold text-slate-600">{current.es}</p>
                </div>

                {(current.microExampleEn || current.microExampleEs) && (
                  <div
                    className="mt-1 flex flex-col items-center gap-1 rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-xs max-w-md"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {current.microExampleEn && (
                      <div className="flex items-center gap-2">
                        <p className="text-sm sm:text-base font-bold text-slate-900">
                          &ldquo;{current.microExampleEn}&rdquo;
                        </p>
                        <button
                          type="button"
                          onClick={() => speakEnglish(current.microExampleEn!, false)}
                          className="inline-flex size-7 items-center justify-center rounded-full bg-sky-100 text-sky-700 hover:bg-sky-200 transition-colors"
                          aria-label="Escuchar ejemplo"
                          title="Escuchar ejemplo"
                        >
                          <Volume2 size={14} />
                        </button>
                      </div>
                    )}
                    {current.microExampleEs && (
                      <p className="text-xs italic text-slate-500">{current.microExampleEs}</p>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {!flipped ? (
            <button
              type="button"
              onClick={handleFlip}
              className={
                isKids
                  ? "kids-btn-primary w-full justify-center"
                  : "button-primary w-full justify-center"
              }
            >
              <Eye size={16} /> Ver respuesta
            </button>
          ) : (
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => handleRate("again")}
                className="flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-rose-300 bg-rose-50 px-3 py-3 text-xs font-semibold text-rose-800 hover:bg-rose-100 transition-colors"
              >
                <RotateCcw size={16} />
                <span>Todavía no</span>
              </button>
              <button
                type="button"
                onClick={() => handleRate("hard")}
                className="flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-amber-300 bg-amber-50 px-3 py-3 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition-colors"
              >
                <HelpCircle size={16} />
                <span>Dudé</span>
              </button>
              <button
                type="button"
                onClick={() => handleRate("know")}
                className="flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-emerald-400 bg-emerald-50 px-3 py-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors"
              >
                <CheckCircle2 size={16} />
                <span>¡La sé!</span>
              </button>
            </div>
          )}
        </div>
      )}

      {deckUsesArasaac(activeDeck) && (
        <div className="pt-1">
          <ArasaacCredit isKids={isKids} />
        </div>
      )}
    </div>
  )
}
