"use client"

import { useRef, useState } from "react"
import { Check, CheckSquare, FileEdit, Loader2, Lock, Send, Sparkles, Square } from "lucide-react"
import type { CambridgeWritingPayload } from "@/lib/exercise-payloads"
import type { CambridgeWritingEvaluation } from "@/lib/gemini-decisions"
import type { CefrLevel } from "@/lib/question-bank"

type Props = {
  payload: CambridgeWritingPayload
  exerciseId: string
  roundId?: string | null
  level: CefrLevel
  topicSlug: string
  canUseAi: boolean
  onComplete: (result: {
    isCorrect: boolean
    selectedAnswer: string
    correctAnswer: string
    alreadyRecorded?: boolean
  }) => void
}

function ScoreBar({ label, score }: { label: string; score: number }) {
  const pct = Math.min(100, Math.max(0, (score / 5) * 100))
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-foreground">{label}</span>
        <span className="font-mono font-semibold text-primary">{score}/5</span>
      </div>
      <div className="h-2 rounded-full bg-secondary overflow-hidden">
        <div className="h-full bg-primary transition-all duration-300" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

export function CambridgeWritingCard({
  payload,
  exerciseId,
  roundId,
  level,
  topicSlug,
  canUseAi,
  onComplete,
}: Props) {
  const [text, setText] = useState("")
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({})
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [evaluation, setEvaluation] = useState<CambridgeWritingEvaluation | null>(null)
  const [showSample, setShowSample] = useState(false)
  const startedAtRef = useRef<number>(Date.now())

  const wordCount = text.trim() ? text.trim().split(/\s+/).filter(Boolean).length : 0
  const inRange = wordCount >= payload.minWords && wordCount <= payload.maxWords

  async function handleEvaluate() {
    if (!canUseAi || submitting || evaluation) return
    if (wordCount < 5) {
      setError("Escribí al menos unas frases en inglés antes de evaluar.")
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch("/api/practice/writing-evaluate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          roundId: roundId ?? null,
          exerciseId,
          studentText: text.trim(),
          level,
          topicSlug,
          payload,
          responseTimeMs: Math.max(500, Date.now() - startedAtRef.current),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.evaluation) {
        throw new Error(data.error ?? "No se pudo evaluar el Writing.")
      }
      const ev = data.evaluation as CambridgeWritingEvaluation
      setEvaluation(ev)
      onComplete({
        isCorrect: ev.passed,
        selectedAnswer: text.trim(),
        correctAnswer:
          payload.modelAnswer ?? `${payload.taskKind} (${payload.minWords}-${payload.maxWords} words)`,
        alreadyRecorded: Boolean(data.recorded),
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al evaluar Writing.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Stimulus & Annotations */}
      <div className="rounded-lg border-2 border-neutral-300 bg-white text-neutral-900 p-4 sm:p-5 shadow-xs flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-2">
          <span className="inline-flex items-center gap-1.5 rounded bg-neutral-900 px-2.5 py-0.5 text-[11px] font-mono uppercase text-white">
            <FileEdit size={12} />
            {payload.partLabel || "Writing"} · {payload.taskKind}
          </span>
          <span className="text-xs font-mono text-neutral-600">
            Objetivo: {payload.minWords}–{payload.maxWords} palabras
          </span>
        </div>

        {(payload.stimulusTitle || payload.stimulusSender) && (
          <div className="text-xs text-neutral-600 flex flex-wrap gap-3">
            {payload.stimulusTitle && <strong className="text-neutral-900">{payload.stimulusTitle}</strong>}
            {payload.stimulusSender && <span>From: {payload.stimulusSender}</span>}
          </div>
        )}

        <p className="text-sm leading-relaxed whitespace-pre-line font-sans text-neutral-900">
          {payload.stimulusBody}
        </p>

        {payload.annotations && payload.annotations.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {payload.annotations.map((note, idx) => (
              <span
                key={idx}
                className="rounded border border-amber-400 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-900"
              >
                ✍ {note}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Interactive Checklist */}
      {payload.checklist.length > 0 && (
        <div className="rounded-lg border border-border bg-secondary/25 p-3.5 flex flex-col gap-2">
          <p className="text-xs font-semibold text-primary">Checklist de verificación antes de entregar:</p>
          <div className="flex flex-col gap-1.5">
            {payload.checklist.map((item, idx) => {
              const checked = Boolean(checkedItems[idx])
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    setCheckedItems((prev) => ({ ...prev, [idx]: !prev[idx] }))
                  }
                  className="flex items-start gap-2 text-left text-xs text-foreground hover:text-primary"
                >
                  {checked ? (
                    <CheckSquare size={15} className="text-primary shrink-0 mt-0.5" />
                  ) : (
                    <Square size={15} className="text-muted-foreground shrink-0 mt-0.5" />
                  )}
                  <span className={checked ? "line-through text-muted-foreground" : ""}>{item}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Editor + Word Counter */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-muted-foreground">Tu respuesta en inglés:</span>
          <span
            className={`font-mono px-2 py-0.5 rounded border ${
              inRange
                ? "border-primary/40 bg-primary/10 text-primary font-semibold"
                : "border-amber-500/40 bg-amber-500/10 text-amber-700"
            }`}
          >
            {wordCount} palabras (meta: {payload.minWords}–{payload.maxWords})
          </span>
        </div>

        <textarea
          rows={8}
          disabled={Boolean(evaluation) || submitting}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Write your ${payload.taskKind} here in English (${payload.minWords}-${payload.maxWords} words)...`}
          className="input-field text-sm leading-relaxed py-3"
        />

        {error && <p className="text-xs text-destructive font-medium">{error}</p>}

        {!evaluation && (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {canUseAi ? (
              <button
                type="button"
                onClick={() => void handleEvaluate()}
                disabled={submitting || wordCount < 5}
                className="button-primary flex items-center gap-2"
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    Evaluando rúbrica Cambridge…
                  </>
                ) : (
                  <>
                    <Send size={15} />
                    Evaluar Writing (Rúbrica Cambridge)
                  </>
                )}
              </button>
            ) : (
              <div className="text-xs text-muted-foreground flex items-center gap-2 border border-border rounded px-3 py-2 bg-secondary/30">
                <Lock size={13} />
                Iniciá sesión como alumno habilitado para corregir tu Writing con IA Decision-1.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Rubric Evaluation Card */}
      {evaluation && (
        <div className="rounded-lg border-2 border-primary/40 bg-card p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Sparkles size={16} className="text-primary" />
              <h4 className="font-semibold text-sm">
                Evaluación Cambridge Official Rubric
              </h4>
            </div>
            <span
              className={`tag text-xs font-mono font-bold ${
                evaluation.passed ? "text-primary border-primary/50" : "text-amber-700 border-amber-500/50"
              }`}
            >
              {evaluation.totalScore}/{evaluation.maxScore} ({evaluation.percentage}%) ·{" "}
              {evaluation.passed ? "Aprobado" : "A mejorar"}
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <ScoreBar label="Content (Contenido)" score={evaluation.contentScore} />
            <ScoreBar label="Communicative Achievement" score={evaluation.communicativeScore} />
            <ScoreBar label="Organisation (Organización)" score={evaluation.organisationScore} />
            <ScoreBar label="Language (Gramática y Vocabulario)" score={evaluation.languageScore} />
          </div>

          {evaluation.strengthsEs.length > 0 && (
            <div className="text-xs flex flex-col gap-1">
              <strong className="text-primary">Puntos fuertes:</strong>
              <ul className="list-disc pl-4 text-foreground space-y-0.5">
                {evaluation.strengthsEs.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>
          )}

          {evaluation.improvementsEs.length > 0 && (
            <div className="text-xs flex flex-col gap-1">
              <strong className="text-amber-700">Cómo mejorar:</strong>
              <ul className="list-disc pl-4 text-muted-foreground space-y-0.5">
                {evaluation.improvementsEs.map((imp, idx) => (
                  <li key={idx}>{imp}</li>
                ))}
              </ul>
            </div>
          )}

          {(evaluation.correctedSample || payload.modelAnswer) && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowSample((s) => !s)}
                className="text-xs font-medium text-primary underline inline-flex items-center gap-1"
              >
                <Check size={12} />
                {showSample ? "Ocultar versión modelo / corregida" : "Ver versión corregida y respuesta modelo"}
              </button>
              {showSample && (
                <div className="mt-2 flex flex-col gap-2 text-xs bg-secondary/40 border border-border rounded p-3">
                  {evaluation.correctedSample && (
                    <div>
                      <strong className="text-primary">Versión sugerida sobre tu texto:</strong>
                      <p className="mt-1 whitespace-pre-line text-foreground">{evaluation.correctedSample}</p>
                    </div>
                  )}
                  {payload.modelAnswer && (
                    <div className="border-t border-border/60 pt-2">
                      <strong className="text-muted-foreground">Respuesta modelo de referencia:</strong>
                      <p className="mt-1 whitespace-pre-line text-muted-foreground">{payload.modelAnswer}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
