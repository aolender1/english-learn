"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Check, HelpCircle, Mic, MicOff, Sparkles, Volume2, X } from "lucide-react"
import type { CambridgeSpeakingPayload, CambridgeSpeakingTurn } from "@/lib/exercise-payloads"
import type { PhotoDiscussionContext } from "@/lib/live-missions"
import { playPronunciation } from "@/lib/dictionary"

type Props = {
  payload: CambridgeSpeakingPayload
  canUseAi: boolean
  onLaunchPhotoLive?: (photoContext: PhotoDiscussionContext) => void
  onComplete: (result: { isCorrect: boolean; selectedAnswer: string; correctAnswer: string }) => void
}

type SpeechRecInstance = {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((ev: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

function normalizeSpokenWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, " ")
    .split(/\s+/)
    .filter(Boolean)
}

function matchSpokenTranscriptToOption(transcript: string, options: string[]): number {
  const spokenTokens = normalizeSpokenWords(transcript)
  if (spokenTokens.length === 0) return -1
  const spokenSet = new Set(spokenTokens)

  let bestIdx = 0
  let bestScore = -1
  options.forEach((opt, idx) => {
    const optTokens = normalizeSpokenWords(opt)
    if (optTokens.length === 0) return
    let overlap = 0
    for (const t of optTokens) {
      if (spokenSet.has(t)) overlap++
    }
    const recall = overlap / optTokens.length
    const precision = overlap / spokenTokens.length
    const f1 = recall + precision > 0 ? (2 * recall * precision) / (recall + precision) : 0
    if (f1 > bestScore) {
      bestScore = f1
      bestIdx = idx
    }
  })

  return bestScore >= 0.25 ? bestIdx : -1
}

export function CambridgeSpeakingCard({
  payload,
  canUseAi,
  onLaunchPhotoLive,
  onComplete,
}: Props) {
  const turns: CambridgeSpeakingTurn[] = useMemo(() => payload.turns ?? [], [payload.turns])
  const [turnIdx, setTurnIdx] = useState(0)
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState("")
  const [speechError, setSpeechError] = useState<string | null>(null)
  const [turnResult, setTurnResult] = useState<{
    pickedIndex: number
    correct: boolean
    spokenText: string
  } | null>(null)
  const [results, setResults] = useState<Array<{ question: string; picked: string; correctText: string; isCorrect: boolean }>>([])
  const [photoPracticed, setPhotoPracticed] = useState(false)

  const recRef = useRef<SpeechRecInstance | null>(null)

  useEffect(() => {
    return () => {
      try {
        recRef.current?.stop()
      } catch {}
    }
  }, [])

  if (payload.speakingMode === "photo_discussion") {
    const photoContext: PhotoDiscussionContext = {
      partLabel: payload.partLabel,
      imageUrl: payload.imageUrl,
      visualAnalysis:
        payload.visualAnalysis ||
        "Photograph scene for Cambridge Speaking Part 2 interactive description.",
      rememberTips: payload.rememberTips,
      starterPhrases: payload.starterPhrases,
      followUpQuestions: payload.followUpQuestions,
    }

    return (
      <div className="flex flex-col gap-5">
        <div className="rounded-lg border border-primary/30 bg-card p-4 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded bg-foreground text-background px-2.5 py-0.5 text-[11px] font-mono uppercase">
              <Sparkles size={12} />
              {payload.partLabel || "Speaking Part 2"} · Photo Discussion
            </span>
          </div>

          {payload.imageUrl && (
            <div className="rounded-md overflow-hidden border border-border bg-secondary/20 flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={payload.imageUrl}
                alt="Cambridge Speaking Part 2 photograph"
                className="w-full max-h-80 object-contain"
              />
            </div>
          )}

          {payload.rememberTips && payload.rememberTips.length > 0 && (
            <div className="rounded bg-neutral-800 text-neutral-100 p-3.5 flex flex-col gap-2">
              <span className="inline-block self-start bg-neutral-200 text-neutral-900 px-2 py-0.5 text-xs font-semibold">
                Remember
              </span>
              <ul className="list-disc pl-4 space-y-1 text-xs leading-relaxed">
                {payload.rememberTips.map((tip, idx) => (
                  <li key={idx}>{tip}</li>
                ))}
              </ul>
            </div>
          )}

          {payload.starterPhrases && payload.starterPhrases.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-primary">Frases útiles para empezar:</span>
              <div className="flex flex-wrap gap-1.5">
                {payload.starterPhrases.map((phrase, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void playPronunciation(phrase)}
                    className="tag text-xs hover:border-primary/60 cursor-pointer inline-flex items-center gap-1"
                    title="Escuchar pronunciación"
                  >
                    <Volume2 size={11} />
                    {phrase}
                  </button>
                ))}
              </div>
            </div>
          )}

          {payload.followUpQuestions && payload.followUpQuestions.length > 0 && (
            <div className="flex flex-col gap-1 text-xs text-muted-foreground border-t border-border pt-3">
              <strong className="text-foreground">Preguntas guía del examinador:</strong>
              <ul className="list-disc pl-4 space-y-1">
                {payload.followUpQuestions.map((q, idx) => (
                  <li key={idx}>{q}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {canUseAi && onLaunchPhotoLive && (
            <button
              type="button"
              onClick={() => {
                setPhotoPracticed(true)
                onLaunchPhotoLive(photoContext)
              }}
              className="button-primary flex items-center gap-2"
            >
              <Mic size={16} />
              Iniciar Speaking Part 2 en vivo con la IA
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              onComplete({
                isCorrect: true,
                selectedAnswer: photoPracticed
                  ? "Sesión oral en vivo sobre fotografía completada"
                  : "Práctica de descripción de fotografía revisada",
                correctAnswer: payload.visualAnalysis?.slice(0, 120) ?? "Photo discussion",
              })
            }
            className="button-secondary flex items-center gap-1.5"
          >
            <Check size={15} />
            Marcar práctica completada
          </button>
        </div>
      </div>
    )
  }

  // Guided Choices mode (Speaking Part 1)
  const currentTurn = turns[turnIdx]
  if (!currentTurn) {
    return (
      <p className="text-sm text-muted-foreground">
        No hay turnos configurados en este ejercicio de Speaking.
      </p>
    )
  }

  function handleOptionChosen(pickedIdx: number, spokenText?: string) {
    if (turnResult) return
    const correct = pickedIdx === currentTurn.correctIndex
    setTurnResult({
      pickedIndex: pickedIdx,
      correct,
      spokenText: spokenText ?? currentTurn.options[pickedIdx] ?? "",
    })
  }

  function startSpeechCapture() {
    setSpeechError(null)
    setTranscript("")
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance
      webkitSpeechRecognition?: new () => SpeechRecInstance
    }
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition
    if (!Rec) {
      setSpeechError(
        "Tu navegador no soporta reconocimiento de voz directo. Podés elegir la opción correcta tocándola abajo.",
      )
      return
    }

    try {
      const recognition = new Rec()
      recognition.lang = "en-US"
      recognition.interimResults = false
      recognition.maxAlternatives = 2
      recognition.onresult = (ev) => {
        const heard = ev.results?.[0]?.[0]?.transcript?.trim() ?? ""
        setTranscript(heard)
        const matchedIdx = matchSpokenTranscriptToOption(heard, currentTurn.options)
        if (matchedIdx >= 0) {
          handleOptionChosen(matchedIdx, heard)
        } else if (heard) {
          setSpeechError(
            `Escuchamos "${heard}", pero no coincidió claramente con una de las opciones. Reintentá o tocá tu respuesta abajo.`,
          )
        }
      }
      recognition.onerror = (ev) => {
        setListening(false)
        setSpeechError(
          ev.error === "not-allowed"
            ? "Permiso de micrófono denegado."
            : "No pudimos capturar tu voz. Intentá nuevamente o tocá una opción.",
        )
      }
      recognition.onend = () => {
        setListening(false)
      }
      recRef.current = recognition
      setListening(true)
      recognition.start()
    } catch {
      setListening(false)
      setSpeechError("Error al iniciar el reconocimiento de voz.")
    }
  }

  function advanceTurn() {
    if (!turnResult) return
    const updated = [
      ...results,
      {
        question: currentTurn.question,
        picked: currentTurn.options[turnResult.pickedIndex] ?? "",
        correctText: currentTurn.options[currentTurn.correctIndex] ?? "",
        isCorrect: turnResult.correct,
      },
    ]

    if (turnIdx + 1 < turns.length) {
      setResults(updated)
      setTurnIdx(turnIdx + 1)
      setTurnResult(null)
      setTranscript("")
      setSpeechError(null)
      return
    }

    const correctCount = updated.filter((r) => r.isCorrect).length
    onComplete({
      isCorrect: correctCount >= Math.ceil(updated.length * 0.6),
      selectedAnswer: `${correctCount}/${updated.length} respuestas orales correctas`,
      correctAnswer: updated.map((r) => r.correctText).join(" | "),
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
        <span className="text-primary font-semibold uppercase">
          {payload.partLabel || "Speaking Part 1"} · Turno {turnIdx + 1} de {turns.length}
        </span>
      </div>

      {/* Examiner Question Card */}
      <div className="rounded-lg border-2 border-primary/30 bg-card p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-mono uppercase text-muted-foreground">
              Examinador pregunta:
            </p>
            <p className="text-base sm:text-lg font-serif font-semibold text-foreground mt-1">
              “{currentTurn.question}”
            </p>
          </div>
          <button
            type="button"
            onClick={() => void playPronunciation(currentTurn.question)}
            className="button-secondary py-1.5 px-3 text-xs shrink-0 flex items-center gap-1.5"
          >
            <Volume2 size={14} /> Escuchar
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={listening || Boolean(turnResult)}
            onClick={startSpeechCapture}
            className={`button-primary py-2 px-4 text-xs flex items-center gap-2 ${
              listening ? "animate-pulse" : ""
            }`}
          >
            {listening ? <MicOff size={15} /> : <Mic size={15} />}
            {listening ? "Escuchando tu respuesta en inglés…" : "Responder hablando"}
          </button>
          {transcript && (
            <span className="text-xs font-mono bg-secondary px-2.5 py-1 rounded border border-border">
              Dijiste: “{transcript}”
            </span>
          )}
        </div>

        {speechError && (
          <p className="text-xs text-amber-700 flex items-center gap-1.5">
            <HelpCircle size={13} className="shrink-0" />
            {speechError}
          </p>
        )}
      </div>

      {/* Spoken Choice Options */}
      <div className="flex flex-col gap-2">
        <p className="text-xs text-muted-foreground">
          Decí en voz alta la respuesta más natural y correcta (o tocala para practicar):
        </p>
        {currentTurn.options.map((opt, oIdx) => {
          const isPicked = turnResult?.pickedIndex === oIdx
          const isRight = oIdx === currentTurn.correctIndex
          const cls = !turnResult
            ? "border-border bg-card hover:border-primary/50"
            : isRight
            ? "border-primary bg-primary/10 text-primary font-semibold"
            : isPicked
            ? "border-destructive bg-destructive/10 text-destructive"
            : "border-border/60 opacity-60"

          return (
            <div
              key={oIdx}
              className={`border rounded-md p-3 flex items-center justify-between gap-3 transition-colors ${cls}`}
            >
              <button
                type="button"
                disabled={Boolean(turnResult)}
                onClick={() => handleOptionChosen(oIdx)}
                className="flex-1 text-left text-sm"
              >
                <strong className="font-mono mr-2">{String.fromCharCode(65 + oIdx)}.</strong>
                {opt}
              </button>
              <button
                type="button"
                onClick={() => void playPronunciation(opt)}
                className="icon-button size-7 shrink-0"
                title="Escuchar pronunciación"
              >
                <Volume2 size={13} />
              </button>
              {turnResult && isRight && <Check size={15} className="text-primary shrink-0" />}
              {turnResult && !isRight && isPicked && <X size={15} className="text-destructive shrink-0" />}
            </div>
          )
        })}
      </div>

      {turnResult && (
        <div className="border-l-2 border-primary bg-secondary/60 p-3.5 rounded-r flex flex-col gap-2 text-xs">
          <p className={`font-semibold ${turnResult.correct ? "text-primary" : "text-destructive"}`}>
            {turnResult.correct ? "✓ ¡Excelente respuesta oral!" : "✗ Esa opción no es la más adecuada."}
          </p>
          {currentTurn.explanation && (
            <p className="text-muted-foreground whitespace-pre-line">{currentTurn.explanation}</p>
          )}
          <button
            type="button"
            onClick={advanceTurn}
            className="button-primary self-start py-1.5 px-3 text-xs mt-1"
          >
            {turnIdx + 1 < turns.length ? "Siguiente turno →" : "Finalizar Speaking"}
          </button>
        </div>
      )}
    </div>
  )
}
