"use client"

import { useEffect, useMemo, useState } from "react"
import { Check, Loader2, Mic, MicOff, RotateCcw, Sparkles, Volume2, X } from "lucide-react"
import { playPronunciation } from "@/lib/dictionary"
import { extractCustomVocabulary, useLiveTranscribe } from "@/lib/use-live-transcribe"
import {
  shuffleScrambleTokens,
  type MatchPairItem,
  type MatchPairsPayload,
  type PronunciationPayload,
  type WordScramblePayload,
} from "@/lib/exercise-payloads"
import type { Question } from "@/lib/question-bank"

type ExerciseCompletion = {
  isCorrect: boolean
  selectedAnswer: string
  correctAnswer: string
}

function shuffleList<T>(items: T[]): T[] {
  const next = [...items]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  return next
}

function speakPhrase(text: string, slow = false) {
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

/* ============================================================================
 * 1. MATCH PAIRS EXERCISE
 * ========================================================================== */
export function MatchPairsExercise({
  question,
  answered,
  theme = "classic",
  onComplete,
}: {
  question: Question
  answered: boolean
  theme?: "classic" | "kids"
  onComplete: (result: ExerciseCompletion) => void
}) {
  const isKids = theme === "kids"
  const payload = question.payload as MatchPairsPayload | null | undefined
  const pairs: MatchPairItem[] = useMemo(() => payload?.pairs ?? [], [payload])

  const [leftItems, setLeftItems] = useState<MatchPairItem[]>([])
  const [rightItems, setRightItems] = useState<MatchPairItem[]>([])
  const [selectedLeftId, setSelectedLeftId] = useState<string | null>(null)
  const [matchedIds, setMatchedIds] = useState<string[]>([])
  const [wrongFlash, setWrongFlash] = useState<{ leftId: string; rightId: string } | null>(null)
  const [mistakes, setMistakes] = useState(0)

  useEffect(() => {
    setLeftItems(shuffleList(pairs))
    setRightItems(shuffleList(pairs))
    setSelectedLeftId(null)
    setMatchedIds([])
    setWrongFlash(null)
    setMistakes(0)
  }, [question.id, pairs])

  function handleSelectRight(rightItem: MatchPairItem) {
    if (answered || !selectedLeftId || matchedIds.includes(rightItem.id)) return

    if (selectedLeftId === rightItem.id) {
      const nextMatched = [...matchedIds, rightItem.id]
      setMatchedIds(nextMatched)
      setSelectedLeftId(null)
      setWrongFlash(null)

      if (nextMatched.length === pairs.length && pairs.length > 0) {
        const isCorrect = mistakes <= 1
        onComplete({
          isCorrect,
          selectedAnswer: `${pairs.length}/${pairs.length} pares (${mistakes} errores)`,
          correctAnswer: pairs.map((p) => `${p.left} ↔ ${p.right}`).join(" | "),
        })
      }
    } else {
      const nextMistakes = mistakes + 1
      setMistakes(nextMistakes)
      setWrongFlash({ leftId: selectedLeftId, rightId: rightItem.id })
      window.setTimeout(() => {
        setWrongFlash(null)
        setSelectedLeftId(null)
      }, 450)
    }
  }

  if (pairs.length < 2) {
    return (
      <div className="rounded border border-border bg-secondary/30 p-4 text-xs text-muted-foreground">
        Este ejercicio de pares no tiene datos completos.
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
        <span>
          {matchedIds.length}/{pairs.length} pares conectados
        </span>
        <span>{mistakes > 0 ? `${mistakes} intento(s) fallido(s)` : "Tocá izquierda → derecha"}</span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-2.5">
          {leftItems.map((item) => {
            const isMatched = matchedIds.includes(item.id)
            const isSelected = selectedLeftId === item.id
            const isWrong = wrongFlash?.leftId === item.id
            return (
              <button
                key={`left-${item.id}`}
                type="button"
                disabled={isMatched || answered}
                onClick={() => {
                  setSelectedLeftId(item.id)
                  void playPronunciation(item.left)
                }}
                className={`flex items-center justify-between gap-2 border-2 px-3.5 py-3 text-left text-sm font-semibold transition-all ${
                  isKids ? "rounded-2xl" : "rounded-lg"
                } ${
                  isMatched
                    ? "border-emerald-500 bg-emerald-50 text-emerald-800 opacity-75"
                    : isWrong
                    ? "border-destructive bg-destructive/10 text-destructive"
                    : isSelected
                    ? "border-primary bg-primary/15 text-primary shadow-sm scale-[1.01]"
                    : "border-border bg-card hover:border-primary/60"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  {item.emoji && <span className="text-lg shrink-0">{item.emoji}</span>}
                  <span className="truncate">{item.left}</span>
                </span>
                {isMatched && <Check size={15} className="shrink-0 text-emerald-600" />}
              </button>
            )
          })}
        </div>

        <div className="flex flex-col gap-2.5">
          {rightItems.map((item) => {
            const isMatched = matchedIds.includes(item.id)
            const isWrong = wrongFlash?.rightId === item.id
            return (
              <button
                key={`right-${item.id}`}
                type="button"
                disabled={isMatched || answered || !selectedLeftId}
                onClick={() => handleSelectRight(item)}
                className={`flex items-center justify-between gap-2 border-2 px-3.5 py-3 text-left text-sm font-medium transition-all ${
                  isKids ? "rounded-2xl" : "rounded-lg"
                } ${
                  isMatched
                    ? "border-emerald-500 bg-emerald-50 text-emerald-800 opacity-75"
                    : isWrong
                    ? "border-destructive bg-destructive/10 text-destructive"
                    : selectedLeftId
                    ? "border-primary/40 bg-card hover:border-primary hover:bg-secondary/60"
                    : "border-border bg-secondary/30 text-muted-foreground"
                }`}
              >
                <span className="truncate">{item.right}</span>
                {isMatched && <Check size={15} className="shrink-0 text-emerald-600" />}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/* ============================================================================
 * 2. WORD SCRAMBLE EXERCISE
 * ========================================================================== */
function normalizeSentenceForCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[.,!?;:"'()]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

export function WordScrambleExercise({
  question,
  answered,
  theme = "classic",
  onComplete,
}: {
  question: Question
  answered: boolean
  theme?: "classic" | "kids"
  onComplete: (result: ExerciseCompletion) => void
}) {
  const isKids = theme === "kids"
  const payload = question.payload as WordScramblePayload | null | undefined
  const targetSentence = payload?.targetSentence ?? question.expectedAnswer ?? ""

  const initialPool = useMemo(() => {
    const base = payload?.tokens?.length ? payload.tokens : targetSentence.split(" ").filter(Boolean)
    return shuffleScrambleTokens(base).map((word, idx) => ({ id: `${question.id}_${idx}`, word }))
  }, [question.id, payload?.tokens, targetSentence])

  const [selectedIds, setSelectedIds] = useState<string[]>([])

  useEffect(() => {
    setSelectedIds([])
  }, [question.id])

  const selectedChips = selectedIds
    .map((id) => initialPool.find((item) => item.id === id))
    .filter((item): item is { id: string; word: string } => Boolean(item))

  const availableChips = initialPool.filter((item) => !selectedIds.includes(item.id))

  function handleCheck() {
    if (answered || selectedChips.length === 0) return
    const built = selectedChips.map((c) => c.word).join(" ")
    const isCorrect =
      normalizeSentenceForCompare(built) === normalizeSentenceForCompare(targetSentence)
    void playPronunciation(targetSentence)
    onComplete({
      isCorrect,
      selectedAnswer: built,
      correctAnswer: targetSentence,
    })
  }

  return (
    <div className="flex flex-col gap-4">
      {payload?.spanishClue && (
        <div className="rounded-lg border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-xs text-foreground">
          <strong className="text-primary">Significado:</strong> {payload.spanishClue}
        </div>
      )}

      {/* Sentence construction tray */}
      <div
        className={`min-h-20 border-2 border-dashed p-3.5 flex flex-wrap items-center gap-2 ${
          isKids ? "rounded-2xl border-sky-300 bg-sky-50/50" : "rounded-lg border-border bg-secondary/25"
        }`}
      >
        {selectedChips.length === 0 ? (
          <span className="text-xs text-muted-foreground italic">
            Tocá las palabras de abajo en orden para armar la oración…
          </span>
        ) : (
          selectedChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              disabled={answered}
              onClick={() => setSelectedIds((prev) => prev.filter((id) => id !== chip.id))}
              className={`border-2 border-primary bg-primary text-primary-foreground px-3 py-1.5 text-sm font-semibold shadow-xs transition-transform active:scale-95 ${
                isKids ? "rounded-xl" : "rounded"
              }`}
            >
              {chip.word}
            </button>
          ))
        )}
      </div>

      {/* Available word bank */}
      <div className="flex flex-wrap gap-2">
        {availableChips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            disabled={answered}
            onClick={() => setSelectedIds((prev) => [...prev, chip.id])}
            className={`border-2 border-border bg-card px-3.5 py-2 text-sm font-semibold text-foreground hover:border-primary hover:bg-secondary/60 transition-all active:scale-95 ${
              isKids ? "rounded-xl shadow-sm" : "rounded"
            }`}
          >
            {chip.word}
          </button>
        ))}
      </div>

      {!answered && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            disabled={selectedIds.length === 0}
            className="button-secondary py-1.5 px-3 text-xs min-h-9"
          >
            <RotateCcw size={13} /> Reiniciar
          </button>
          <button
            type="button"
            onClick={handleCheck}
            disabled={availableChips.length > 0 || selectedChips.length === 0}
            className={isKids ? "kids-btn-primary py-2 px-5 text-sm" : "button-primary"}
          >
            <Check size={15} /> Comprobar oración
          </button>
        </div>
      )}
    </div>
  )
}

/* ============================================================================
 * 3. PRONUNCIATION TRAINER EXERCISE
 * ========================================================================== */
function wordOverlapScore(spoken: string, target: string): number {
  const sWords = normalizeSentenceForCompare(spoken).split(" ").filter(Boolean)
  const tWords = normalizeSentenceForCompare(target).split(" ").filter(Boolean)
  if (tWords.length === 0) return 0
  const sSet = new Set(sWords)
  const matched = tWords.filter((w) => sSet.has(w)).length
  return matched / tWords.length
}

export function PronunciationExercise({
  question,
  answered,
  canUseAi = false,
  theme = "classic",
  onOpenLivePronunciation,
  onComplete,
}: {
  question: Question
  answered: boolean
  canUseAi?: boolean
  theme?: "classic" | "kids"
  onOpenLivePronunciation?: (phrase: string) => void
  onComplete: (result: ExerciseCompletion) => void
}) {
  const isKids = theme === "kids"
  const payload = question.payload as PronunciationPayload | null | undefined
  const targetPhrase = payload?.targetPhrase ?? question.expectedAnswer ?? question.word ?? ""
  const phonetic = payload?.phonetic ?? question.phonetic
  const spanishMeaning = payload?.spanishMeaning ?? question.spanishTranslation
  const focusSound = payload?.focusSound
  const slowTipsEs = payload?.slowTipsEs ?? question.hint

  const [heardText, setHeardText] = useState("")
  const [matchRatio, setMatchRatio] = useState<number | null>(null)
  const transcribe = useLiveTranscribe({ enableAi: canUseAi, languageCodes: ["en-US"] })

  const vocabBias = useMemo(
    () => extractCustomVocabulary([targetPhrase, question.word ?? ""]),
    [targetPhrase, question.word],
  )

  useEffect(() => {
    setHeardText("")
    setMatchRatio(null)
    transcribe.clearError()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.id])

  function toggleSpeechCheck() {
    if (answered) return
    if (transcribe.listening) {
      transcribe.stop()
      return
    }
    setHeardText("")
    setMatchRatio(null)
    void transcribe.start({
      customVocabulary: vocabBias,
      onFinal: (transcript) => {
        setHeardText(transcript)
        const ratio = wordOverlapScore(transcript, targetPhrase)
        setMatchRatio(ratio)
        onComplete({
          isCorrect: ratio >= 0.65,
          selectedAnswer: transcript || "(sin audio reconocido)",
          correctAnswer: targetPhrase,
        })
      },
    })
  }

  const canRecord = canUseAi || transcribe.hasBrowserSpeech
  const engineBadge =
    transcribe.engine === "live"
      ? "Gemini Transcribe Live 1"
      : transcribe.engine === "batch"
      ? "Gemini Transcribe 1"
      : transcribe.engine === "browser"
      ? "Navegador"
      : canUseAi
      ? "Gemini Transcribe Live 1"
      : "Navegador"

  return (
    <div className="flex flex-col gap-4">
      <div
        className={`border-2 p-5 flex flex-col gap-3 ${
          isKids ? "rounded-3xl border-violet-300 bg-violet-50/50" : "rounded-lg border-border bg-secondary/25"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-serif text-2xl font-semibold text-foreground">{targetPhrase}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => speakPhrase(targetPhrase, false)}
              className="button-secondary py-1 px-3 text-xs min-h-8"
            >
              <Volume2 size={14} className="text-primary" /> Normal
            </button>
            <button
              type="button"
              onClick={() => speakPhrase(targetPhrase, true)}
              className="button-secondary py-1 px-3 text-xs min-h-8"
            >
              🐢 Lento
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {phonetic && (
            <span className="tag font-mono text-primary border-primary/40">
              /{phonetic.replace(/^\/|\/$/g, "")}/
            </span>
          )}
          {focusSound && <span className="tag">{focusSound}</span>}
          {spanishMeaning && <span className="text-muted-foreground italic">{spanishMeaning}</span>}
        </div>

        {slowTipsEs && (
          <p className="text-xs text-muted-foreground border-l-2 border-primary/40 pl-3">
            {slowTipsEs}
          </p>
        )}
      </div>

      {!answered && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            {canRecord && (
              <button
                type="button"
                onClick={toggleSpeechCheck}
                disabled={transcribe.processing}
                className={isKids ? "kids-btn-primary" : "button-primary"}
              >
                {transcribe.processing ? (
                  <>
                    <Loader2 size={16} className="animate-spin" /> Procesando…
                  </>
                ) : transcribe.listening ? (
                  <>
                    <MicOff size={16} className="animate-pulse" /> Detener y evaluar
                  </>
                ) : (
                  <>
                    <Mic size={16} /> Probar mi pronunciación
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                onComplete({
                  isCorrect: true,
                  selectedAnswer: "Practicado en voz alta",
                  correctAnswer: targetPhrase,
                })
              }
              className="button-secondary text-xs"
            >
              <Check size={14} /> Ya lo repetí en voz alta
            </button>

            {canUseAi && onOpenLivePronunciation && (
              <button
                type="button"
                onClick={() => onOpenLivePronunciation(targetPhrase)}
                className="button-secondary text-xs border-primary/40 text-primary"
              >
                <Sparkles size={14} /> Coach con Gemini Live 1
              </button>
            )}
          </div>

          {(transcribe.listening || transcribe.processing) && (
            <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2 w-2 rounded-full bg-primary animate-pulse shrink-0" />
                <span className="truncate italic text-foreground">
                  {transcribe.interimText || "Escuchando tu voz en vivo…"}
                </span>
              </div>
              <span className="font-mono text-[10px] text-primary shrink-0">{engineBadge}</span>
            </div>
          )}

          {transcribe.error && (
            <p className="text-xs text-amber-700">{transcribe.error}</p>
          )}
        </div>
      )}

      {heardText && (
        <div
          className={`rounded-lg border p-3 text-xs flex items-center justify-between gap-2 ${
            matchRatio !== null && matchRatio >= 0.65
              ? "border-emerald-500/40 bg-emerald-50 text-emerald-900"
              : "border-amber-500/40 bg-amber-50 text-amber-900"
          }`}
        >
          <span>
            Escuchamos: <strong>&ldquo;{heardText}&rdquo;</strong>
          </span>
          {matchRatio !== null && (
            <span className="font-mono font-bold">
              {Math.round(matchRatio * 100)}% coincidencia
            </span>
          )}
        </div>
      )}
    </div>
  )
}
