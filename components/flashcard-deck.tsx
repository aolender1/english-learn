"use client"

import { useCallback, useEffect, useState } from "react"
import confetti from "canvas-confetti"
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  HelpCircle,
  Loader2,
  RotateCcw,
  Sparkles,
  Volume2,
} from "lucide-react"
import { playPronunciation } from "@/lib/dictionary"
import type { FlashcardDeckItem } from "@/lib/exercise-payloads"
import type { CefrLevel } from "@/lib/question-bank"
import { levelLabel } from "@/lib/question-bank"

type FlashcardDeckProps = {
  level: CefrLevel
  topicSlug: string
  topicTitle: string
  onBack: () => void
  theme?: "classic" | "kids"
  tag?: string
  onComplete?: (masteredCount: number) => void
}

const SRS_STORAGE_KEY = "wordshift-srs-v1"

function cleanForSpeech(text: string): string {
  return text
    .replace(/\s*→\s*/g, ", ")
    .replace(/\s+\/\s+/g, ", ")
    .replace(/\.{3,}/g, "")
    .replace(/_{2,}/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

function looksSpanishOnly(text: string): boolean {
  if (/[¿¡áéíóúñü]/i.test(text)) return true
  return /\b(regla|afirmativo|negativo|tercera|persona|contracci[oó]n|pregunta|traduce|uso|ejemplo)\b/i.test(
    text,
  )
}

function getSpeakableText(card: FlashcardDeckItem, flipped: boolean): string | null {
  if (card.isBlankRecall) {
    if (!flipped) return null
    const target = card.exampleEn?.trim() || card.back?.trim()
    return target ? cleanForSpeech(target) || null : null
  }
  if (!flipped) {
    if (!card.front?.trim() || looksSpanishOnly(card.front)) return null
    return cleanForSpeech(card.front) || null
  }
  if (card.exampleEn?.trim()) {
    return cleanForSpeech(card.exampleEn) || null
  }
  if (card.front?.trim() && !looksSpanishOnly(card.front)) {
    return cleanForSpeech(card.front) || null
  }
  if (card.back?.trim() && !looksSpanishOnly(card.back)) {
    return cleanForSpeech(card.back) || null
  }
  return null
}

function speakWithRate(text: string, slow = false) {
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
    utt.rate = 0.68
    window.speechSynthesis.speak(utt)
  } catch {
    void playPronunciation(text)
  }
}

export function FlashcardDeck({
  level,
  topicSlug,
  topicTitle,
  onBack,
  theme = "classic",
  tag,
  onComplete,
}: FlashcardDeckProps) {
  const isKids = theme === "kids"
  const [cards, setCards] = useState<FlashcardDeckItem[]>([])
  const [queue, setQueue] = useState<FlashcardDeckItem[]>([])
  const [masteredIds, setMasteredIds] = useState<string[]>([])
  const [flipped, setFlipped] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const loadDeck = useCallback(async () => {
    setLoading(true)
    setError(null)
    setDone(false)
    setFlipped(false)
    setMasteredIds([])
    try {
      const params = new URLSearchParams({ level, topicSlug })
      if (isKids) params.set("kidsMode", "true")
      if (tag) params.set("tag", tag)
      const res = await fetch(`/api/practice/flashcards?${params.toString()}`)
      const data = (await res.json().catch(() => ({}))) as {
        cards?: FlashcardDeckItem[]
        error?: string
      }
      if (!res.ok) throw new Error(data.error || "No se pudieron cargar las flashcards.")
      const list = Array.isArray(data.cards) ? data.cards : []
      setCards(list)
      setQueue(list)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error cargando flashcards.")
    } finally {
      setLoading(false)
    }
  }, [level, topicSlug, isKids, tag])

  useEffect(() => {
    void loadDeck()
  }, [loadDeck])

  const current = queue[0] ?? null
  const speakText = current ? getSpeakableText(current, flipped) : null

  function saveSrsSummary(totalMastered: number) {
    if (typeof window === "undefined") return
    try {
      const raw = JSON.parse(window.localStorage.getItem(SRS_STORAGE_KEY) ?? "{}") as Record<
        string,
        { mastered: number; updatedAt: string }
      >
      raw[`${level}:${topicSlug}`] = {
        mastered: totalMastered,
        updatedAt: new Date().toISOString(),
      }
      window.localStorage.setItem(SRS_STORAGE_KEY, JSON.stringify(raw))
    } catch {
      /* ignore */
    }
  }

  function handleRate(rating: "again" | "hard" | "know") {
    if (!current) return
    const rest = queue.slice(1)
    let nextQueue: FlashcardDeckItem[]

    if (rating === "know") {
      const nextMastered = masteredIds.includes(current.id)
        ? masteredIds
        : [...masteredIds, current.id]
      setMasteredIds(nextMastered)
      nextQueue = rest
      if (nextQueue.length === 0) {
        saveSrsSummary(nextMastered.length)
        setDone(true)
        onComplete?.(nextMastered.length)
        confetti({
          particleCount: 90,
          spread: 70,
          origin: { y: 0.65 },
          colors: isKids ? ["#ff6b6b", "#ffd93d", "#4ecdc4", "#5b5ce6"] : ["#1f4d3e", "#d6a84b"],
        })
      }
    } else if (rating === "again") {
      const insertAt = Math.min(2, rest.length)
      nextQueue = [...rest.slice(0, insertAt), current, ...rest.slice(insertAt)]
    } else {
      nextQueue = [...rest, current]
    }

    setFlipped(false)
    setQueue(nextQueue)
  }

  if (loading) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-center justify-center gap-3 px-5 py-16 text-center">
        <Loader2 size={28} className="animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">Preparando mazo de flashcards…</p>
      </div>
    )
  }

  if (error || cards.length === 0) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 px-5 py-14 text-center">
        <p className="text-sm text-muted-foreground">
          {error || "Este tema todavía no tiene suficientes palabras o ejemplos para armar flashcards."}
        </p>
        <button type="button" onClick={onBack} className={isKids ? "kids-btn-secondary" : "button-secondary"}>
          <ArrowLeft size={16} /> Volver
        </button>
      </div>
    )
  }

  if (done) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center gap-6 px-5 py-12 text-center">
        <div
          className={
            isKids
              ? "w-full rounded-3xl border-4 border-emerald-400 bg-white p-8 shadow-xl flex flex-col items-center gap-4"
              : "w-full rounded-xl border border-border bg-card p-8 shadow-sm flex flex-col items-center gap-4"
          }
        >
          <Sparkles size={40} className="text-primary" />
          <h2 className={isKids ? "font-kids text-3xl font-bold text-slate-900" : "font-serif text-3xl"}>
            {isKids ? "¡Mazo completado! 🌟" : "¡Repaso completado!"}
          </h2>
          <p className="text-sm text-muted-foreground">
            Dominaste <strong>{masteredIds.length}</strong> tarjetas de <strong>{topicTitle}</strong> sin gastar IA.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => void loadDeck()}
              className={isKids ? "kids-btn-primary" : "button-primary"}
            >
              <RotateCcw size={16} /> Repasar de nuevo
            </button>
            <button
              type="button"
              onClick={onBack}
              className={isKids ? "kids-btn-secondary" : "button-secondary"}
            >
              <ArrowLeft size={16} /> Volver al tema
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-8 md:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} className={isKids ? "kids-btn-secondary py-2 px-4 text-sm" : "button-back"}>
          <ArrowLeft size={16} /> Volver
        </button>
        <div className="flex items-center gap-2">
          <span className="tag">{levelLabel(level)}</span>
          <span className="tag font-mono">
            {masteredIds.length}/{cards.length} dominadas
          </span>
        </div>
      </div>

      {/* Progress bar */}
      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between text-xs font-mono text-muted-foreground">
          <span>Flashcards SRS · {topicTitle}</span>
          <span>Quedan {queue.length}</span>
        </div>
        <div className={isKids ? "h-3 rounded-full bg-amber-100 overflow-hidden border border-amber-300" : "h-1.5 bg-secondary overflow-hidden"}>
          <div
            className={isKids ? "h-full bg-emerald-500 transition-all duration-300" : "h-full bg-primary transition-all duration-300"}
            style={{ width: `${Math.round((masteredIds.length / Math.max(cards.length, 1)) * 100)}%` }}
          />
        </div>
      </div>

      {current && (
        <div
          className={
            isKids
              ? "rounded-3xl border-4 border-sky-300 bg-white p-6 md:p-8 shadow-xl flex flex-col gap-6"
              : "rounded-xl border border-border bg-card p-6 md:p-8 shadow-sm flex flex-col gap-6"
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="tag text-[10px] font-mono">
                {flipped ? "DORSO · RESPUESTA" : "FRENTE"}
              </span>
              {current.category && (
                <span className="tag text-[10px] font-mono text-primary border-primary/40">
                  {current.category}
                </span>
              )}
            </div>
            {speakText && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => speakWithRate(speakText, false)}
                  className="button-secondary py-1.5 px-3 text-xs min-h-8"
                  title="Escuchar pronunciación normal"
                >
                  <Volume2 size={14} className="text-primary" /> Escuchar
                </button>
                <button
                  type="button"
                  onClick={() => speakWithRate(speakText, true)}
                  className="button-secondary py-1.5 px-3 text-xs min-h-8"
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
            onClick={() => setFlipped((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                setFlipped((prev) => !prev)
              }
            }}
            className={`min-h-60 rounded-2xl border-2 border-dashed p-6 flex flex-col items-center justify-center text-center gap-4 cursor-pointer transition-colors ${
              flipped
                ? "border-primary/50 bg-primary/5"
                : isKids
                ? "border-amber-300 bg-amber-50/60 hover:bg-amber-50"
                : "border-border bg-secondary/25 hover:bg-secondary/40"
            }`}
          >
            {current.media?.url && !flipped && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={current.media.url}
                alt={current.media.altText || current.front}
                className="size-24 object-contain rounded-xl"
              />
            )}

            {!flipped ? (
              <>
                <p
                  className={
                    isKids
                      ? "font-kids text-2xl md:text-3xl font-bold text-slate-900 max-w-xl leading-snug"
                      : "font-serif text-2xl md:text-3xl font-semibold text-foreground max-w-xl leading-snug"
                  }
                >
                  {current.front}
                </p>
                {current.highlight && (
                  <span className="tag text-xs font-mono text-primary border-primary/40">
                    Foco: {current.highlight}
                  </span>
                )}
                {current.phonetic && !current.isBlankRecall && (
                  <span className="font-mono text-sm text-muted-foreground">
                    /{current.phonetic.replace(/^\/|\/$/g, "")}/
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 text-xs text-primary font-medium mt-2">
                  <Eye size={14} />{" "}
                  {current.isBlankRecall
                    ? "Pensá la respuesta y tocá la tarjeta para comprobar"
                    : "Tocá la tarjeta para ver la explicación y ejemplo"}
                </span>
              </>
            ) : (
              <>
                <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground max-w-xl">
                  {current.front}
                </p>
                <p
                  className={
                    isKids
                      ? "font-kids text-2xl md:text-3xl font-bold text-emerald-700 max-w-xl"
                      : "font-serif text-2xl md:text-3xl font-semibold text-primary max-w-xl"
                  }
                >
                  {current.back}
                </p>
                {current.phonetic && (
                  <span className="font-mono text-xs text-muted-foreground">
                    /{current.phonetic.replace(/^\/|\/$/g, "")}/
                  </span>
                )}
                {(current.exampleEn || current.exampleEs) && (
                  <div className="mt-1 rounded-lg border border-border bg-card/90 px-4 py-3 text-sm max-w-lg">
                    {current.exampleEn && current.exampleEn !== current.front && (
                      <p className="font-medium text-foreground">&ldquo;{current.exampleEn}&rdquo;</p>
                    )}
                    {current.exampleEs && current.exampleEs !== current.back && (
                      <p className="text-xs text-muted-foreground italic mt-1">{current.exampleEs}</p>
                    )}
                  </div>
                )}
                {current.ruleTip && (
                  <p className="text-xs leading-relaxed text-foreground/85 bg-secondary/70 border border-border/80 rounded-lg px-3.5 py-2.5 max-w-lg whitespace-pre-line">
                    {current.ruleTip}
                  </p>
                )}
              </>
            )}
          </div>

          {!flipped ? (
            <button
              type="button"
              onClick={() => setFlipped(true)}
              className={isKids ? "kids-btn-primary w-full justify-center" : "button-primary w-full justify-center"}
            >
              <Eye size={16} /> Dar vuelta tarjeta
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
    </div>
  )
}
