"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  Maximize2,
  ShieldAlert,
  Sparkles,
} from "lucide-react"
import { CambridgeReadingCard } from "@/components/cambridge-reading-card"
import type {
  AntiCheatConfig,
  ExamQuestionSnapshot,
  ExamSubmissionAnswer,
  SanitizedExamQuestion,
} from "@/lib/exam-types"
import type {
  CambridgeListeningPayload,
  CambridgeReadingPayload,
  CambridgeSpeakingPayload,
  CambridgeWritingPayload,
  MatchPairsPayload,
  WordScramblePayload,
} from "@/lib/exercise-payloads"

type ExamMeta = {
  id: string
  code: string
  title: string
  description: string | null
  totalPoints: number
  questionCount: number
  durationMinutes: number
  opensAt: string | null
  closesAt: string | null
  passPercent: number
  promotionPercent: number
  antiCheatConfig: AntiCheatConfig
  status: string
}

type SubmissionState = {
  id: string
  status: string
  answers: Record<string, ExamSubmissionAnswer>
  earnedPoints: number
  totalPoints: number
  percentage: number
  gradeStatus: string
  violationsCount: number
  teacherFeedback: string | null
  serverDeadlineAt: string | null
  submittedAt: string | null
}

function formatSec(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
}

export function ExamRunner({ code }: { code: string }) {
  const [phase, setPhase] = useState<"loading" | "error" | "upcoming" | "lobby" | "in_progress" | "completed" | "closed">("loading")
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [exam, setExam] = useState<ExamMeta | null>(null)
  const [studentEmail, setStudentEmail] = useState("")
  const [questions, setQuestions] = useState<Array<SanitizedExamQuestion | ExamQuestionSnapshot>>([])
  const [submission, setSubmission] = useState<SubmissionState | null>(null)
  const [answers, setAnswers] = useState<Record<string, ExamSubmissionAnswer>>({})
  const [currentIdx, setCurrentIdx] = useState(0)

  const [clockOffsetMs, setClockOffsetMs] = useState(0)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [starting, setStarting] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  // Anti-cheat state
  const [violationsCount, setViolationsCount] = useState(0)
  const [fullscreenBlocked, setFullscreenBlocked] = useState(false)
  const [screenBlackout, setScreenBlackout] = useState(false)
  const [proctorBanner, setProctorBanner] = useState<string | null>(null)
  const submittedRef = useRef(false)

  const loadExamState = useCallback(async () => {
    try {
      const res = await fetch(`/api/student/exams/${encodeURIComponent(code)}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErrorMsg(data.error ?? "No se pudo cargar el examen.")
        setPhase("error")
        return
      }
      if (data.serverNow) {
        setClockOffsetMs(Date.parse(data.serverNow) - Date.now())
      }
      setExam(data.exam)
      setStudentEmail(data.studentEmail ?? "")
      setQuestions(Array.isArray(data.questions) ? data.questions : [])
      setSubmission(data.submission ?? null)
      if (data.submission?.answers) {
        setAnswers(data.submission.answers)
      }
      if (typeof data.submission?.violationsCount === "number") {
        setViolationsCount(data.submission.violationsCount)
      }
      setPhase(data.phase)
    } catch {
      setErrorMsg("Error de conexión al cargar el examen.")
      setPhase("error")
    }
  }, [code])

  useEffect(() => {
    void loadExamState()
  }, [loadExamState])

  const submitExam = useCallback(
    async (autoSubmitted = false, reason?: string) => {
      if (submittedRef.current) return
      submittedRef.current = true
      setSubmitting(true)
      try {
        const res = await fetch(`/api/student/exams/${encodeURIComponent(code)}/submit`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ answers, autoSubmitted, reason }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          submittedRef.current = false
          setProctorBanner(data.error ?? "Error al entregar el examen.")
          return
        }
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {})
        }
        setQuestions(data.questions ?? [])
        setSubmission(data.submission ?? null)
        setPhase("completed")
      } finally {
        setSubmitting(false)
      }
    },
    [answers, code],
  )

  const reportViolation = useCallback(
    async (type: string, detail?: string) => {
      if (phase !== "in_progress" || submittedRef.current) return
      try {
        const res = await fetch(`/api/student/exams/${encodeURIComponent(code)}/proctor`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ type, detail }),
        })
        const data = await res.json().catch(() => ({}))
        if (typeof data.violationsCount === "number") {
          setViolationsCount(data.violationsCount)
          setProctorBanner(
            `Alerta de seguridad (${type}): ${data.violationsCount}/${data.maxViolations ?? 3} infracciones.`,
          )
        }
        if (data.shouldAutoSubmit) {
          void submitExam(true, `Auto-envío por superar ${data.maxViolations} infracciones`)
        }
      } catch {}
    },
    [code, phase, submitExam],
  )

  // Live server-calibrated clock ticker for upcoming countdown and active deadline
  useEffect(() => {
    if (phase !== "upcoming" && phase !== "in_progress") return
    const timer = setInterval(() => {
      const t = Date.now()
      setNowMs(t)
      const serverClock = t + clockOffsetMs

      if (phase === "upcoming" && exam?.opensAt && serverClock >= Date.parse(exam.opensAt)) {
        void loadExamState()
      }
      if (
        phase === "in_progress" &&
        submission?.serverDeadlineAt &&
        serverClock >= Date.parse(submission.serverDeadlineAt)
      ) {
        void submitExam(true, "Tiempo límite del servidor finalizado")
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [phase, clockOffsetMs, exam?.opensAt, submission?.serverDeadlineAt, loadExamState, submitExam])

  // Anti-cheating listeners when in_progress
  useEffect(() => {
    if (phase !== "in_progress" || !exam) return
    const cfg = exam.antiCheatConfig

    const onContextMenu = (e: MouseEvent) => {
      if (cfg.blockContextMenu) e.preventDefault()
    }
    const onCopyPaste = (e: ClipboardEvent) => {
      if (cfg.blockCopyPaste) {
        e.preventDefault()
        void reportViolation("copy_paste", e.type)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "PrintScreen") {
        setScreenBlackout(true)
        setTimeout(() => setScreenBlackout(false), 1800)
        void reportViolation("screenshot_shortcut", "PrintScreen")
        return
      }
      if (cfg.blockCopyPaste) {
        const mod = e.ctrlKey || e.metaKey
        const k = e.key.toLowerCase()
        if (
          e.key === "F12" ||
          (mod && (k === "c" || k === "v" || k === "x" || k === "u" || k === "p" || k === "s")) ||
          (mod && e.shiftKey && (k === "i" || k === "j" || k === "s"))
        ) {
          e.preventDefault()
          void reportViolation("copy_paste", `Shortcut ${e.key}`)
        }
      }
    }
    const onVisibility = () => {
      if (cfg.detectTabSwitch && document.hidden) {
        void reportViolation("tab_switch", "document.hidden")
      }
    }
    const onBlur = () => {
      if (cfg.detectTabSwitch) {
        void reportViolation("window_blur", "window.blur")
      }
    }
    const onFullscreenChange = () => {
      if (cfg.fullscreen && !document.fullscreenElement) {
        setFullscreenBlocked(true)
        void reportViolation("fullscreen_exit")
      } else {
        setFullscreenBlocked(false)
      }
    }

    document.addEventListener("contextmenu", onContextMenu)
    document.addEventListener("copy", onCopyPaste)
    document.addEventListener("cut", onCopyPaste)
    document.addEventListener("paste", onCopyPaste)
    window.addEventListener("keydown", onKeyDown)
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("blur", onBlur)
    document.addEventListener("fullscreenchange", onFullscreenChange)

    return () => {
      document.removeEventListener("contextmenu", onContextMenu)
      document.removeEventListener("copy", onCopyPaste)
      document.removeEventListener("cut", onCopyPaste)
      document.removeEventListener("paste", onCopyPaste)
      window.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("blur", onBlur)
      document.removeEventListener("fullscreenchange", onFullscreenChange)
    }
  }, [phase, exam, reportViolation])

  async function handleStartExam() {
    if (!exam || starting) return
    setStarting(true)
    setErrorMsg(null)
    try {
      if (exam.antiCheatConfig.fullscreen && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen().catch(() => {})
      }
      const res = await fetch(`/api/student/exams/${encodeURIComponent(code)}/start`, {
        method: "POST",
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error ?? "No se pudo iniciar el examen.")
      }
      if (data.serverNow) {
        setClockOffsetMs(Date.parse(data.serverNow) - Date.now())
      }
      setSubmission(data.submission)
      setQuestions(data.questions ?? [])
      setViolationsCount(data.submission?.violationsCount ?? 0)
      submittedRef.current = false
      setPhase("in_progress")
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error al iniciar.")
    } finally {
      setStarting(false)
    }
  }

  const watermarkText = useMemo(
    () => `${studentEmail || "student"} · ${exam?.code ?? code}`,
    [studentEmail, exam?.code, code],
  )

  if (phase === "loading") {
    return (
      <div className="mx-auto max-w-2xl px-5 py-20 flex flex-col items-center gap-3 text-muted-foreground">
        <Loader2 size={24} className="animate-spin text-primary" />
        <p className="text-sm">Verificando acceso y horario del servidor…</p>
      </div>
    )
  }

  if (phase === "error") {
    return (
      <div className="mx-auto max-w-xl px-5 py-16 flex flex-col items-center gap-4 text-center">
        <Lock size={30} className="text-destructive" />
        <h1 className="font-serif text-2xl font-semibold">Acceso restringido</h1>
        <p className="text-sm text-muted-foreground">{errorMsg}</p>
        <a href="/" className="button-primary text-xs">
          Volver a inicio
        </a>
      </div>
    )
  }

  if (!exam) return null

  const serverNowMs = nowMs + clockOffsetMs
  const opensInSec = exam.opensAt
    ? Math.max(0, Math.floor((Date.parse(exam.opensAt) - serverNowMs) / 1000))
    : 0
  const remainingSec = submission?.serverDeadlineAt
    ? Math.max(0, Math.floor((Date.parse(submission.serverDeadlineAt) - serverNowMs) / 1000))
    : exam.durationMinutes * 60

  if (phase === "upcoming") {
    return (
      <div className="mx-auto max-w-xl px-5 py-16">
        <div className="border border-primary/30 bg-card rounded-lg p-6 flex flex-col items-center gap-4 text-center">
          <CalendarClock size={32} className="text-primary" />
          <span className="tag font-mono text-xs">{exam.code}</span>
          <h1 className="font-serif text-2xl font-semibold">{exam.title}</h1>
          <p className="text-sm text-muted-foreground">
            Este examen está programado según la hora del servidor y todavía no se habilitó.
          </p>
          <div className="rounded-lg bg-secondary/50 border border-border px-6 py-4">
            <p className="text-[11px] font-mono uppercase text-muted-foreground">Abre en</p>
            <p className="font-mono text-3xl font-bold text-primary mt-1">{formatSec(opensInSec)}</p>
          </div>
          <p className="text-xs text-muted-foreground">
            {exam.questionCount} ejercicios · {exam.totalPoints} puntos · Duración: {exam.durationMinutes} min
          </p>
        </div>
      </div>
    )
  }

  if (phase === "closed") {
    return (
      <div className="mx-auto max-w-xl px-5 py-16 text-center flex flex-col items-center gap-4">
        <Lock size={28} className="text-muted-foreground" />
        <h1 className="font-serif text-2xl font-semibold">{exam.title}</h1>
        <p className="text-sm text-muted-foreground">
          La ventana horaria para rendir este examen ya cerró.
        </p>
        <a href="/" className="button-secondary text-xs">
          Volver a inicio
        </a>
      </div>
    )
  }

  if (phase === "lobby") {
    return (
      <div className="mx-auto max-w-2xl px-5 py-12">
        <div className="border-2 border-primary/30 bg-card rounded-lg p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-secondary border border-border">
              {exam.code}
            </span>
            <span className="text-xs font-mono text-muted-foreground">
              {exam.questionCount} ejercicios · {exam.totalPoints} pts · {exam.durationMinutes} min
            </span>
          </div>

          <div>
            <h1 className="font-serif text-2xl font-semibold">{exam.title}</h1>
            {exam.description && (
              <p className="text-sm text-muted-foreground mt-1">{exam.description}</p>
            )}
          </div>

          <div className="rounded border border-amber-500/40 bg-amber-50/70 p-4 text-xs text-amber-950 flex flex-col gap-1.5">
            <strong className="flex items-center gap-1.5">
              <ShieldAlert size={14} className="text-amber-700" /> Condiciones de seguridad del examen:
            </strong>
            <ul className="list-disc pl-4 space-y-1">
              {exam.antiCheatConfig.fullscreen && (
                <li>Se abrirá en pantalla completa. Salir de pantalla completa cuenta como infracción.</li>
              )}
              {exam.antiCheatConfig.detectTabSwitch && (
                <li>
                  Cambiar de pestaña o ventana queda registrado (límite: {exam.antiCheatConfig.maxViolations}{" "}
                  infracciones → entrega automática).
                </li>
              )}
              {exam.antiCheatConfig.blockCopyPaste && (
                <li>Copiar, pegar, menú contextual y capturas de pantalla están bloqueados.</li>
              )}
              <li>El cronómetro corre según la hora del servidor ({exam.durationMinutes} minutos).</li>
            </ul>
          </div>

          {errorMsg && <p className="text-xs text-destructive font-medium">{errorMsg}</p>}

          <button
            type="button"
            disabled={starting}
            onClick={() => void handleStartExam()}
            className="button-primary self-start flex items-center gap-2"
          >
            {starting ? <Loader2 size={16} className="animate-spin" /> : <Maximize2 size={16} />}
            Comenzar examen ahora
          </button>
        </div>
      </div>
    )
  }

  if (phase === "completed" && submission) {
    const fullQuestions = questions as ExamQuestionSnapshot[]
    return (
      <div className="mx-auto max-w-4xl px-5 py-10 flex flex-col gap-6">
        <div className="border-2 border-primary/40 bg-card rounded-lg p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <span className="tag text-xs font-mono self-start">{exam.code}</span>
            <h1 className="font-serif text-2xl font-semibold">{exam.title}</h1>
            <p className="text-xs text-muted-foreground">
              Estado:{" "}
              <strong className="text-primary">
                {submission.gradeStatus === "promoted"
                  ? "Promocionado"
                  : submission.gradeStatus === "passed"
                  ? "Aprobado"
                  : "Desaprobado"}
              </strong>{" "}
              (Aprobación: {exam.passPercent}% · Promoción: {exam.promotionPercent}%)
            </p>
            {submission.teacherFeedback && (
              <p className="text-xs mt-2 bg-primary/5 border-l-2 border-primary px-3 py-2 text-foreground">
                <strong>Devolución del docente:</strong> {submission.teacherFeedback}
              </p>
            )}
          </div>

          <div className="text-right">
            <p className="font-mono text-3xl font-bold text-primary">{submission.percentage}%</p>
            <p className="text-xs font-mono text-muted-foreground">
              {submission.earnedPoints} / {submission.totalPoints} puntos
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          {fullQuestions.map((q, idx) => {
            const ans = submission.answers?.[q.id]
            return (
              <div key={q.id} className="border border-border rounded-lg bg-card p-4 text-xs flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">
                    #{idx + 1}. {q.prompt}
                  </span>
                  <span
                    className={`tag font-mono ${
                      ans?.isCorrect ? "text-primary border-primary/40" : "text-destructive border-destructive/40"
                    }`}
                  >
                    {ans?.earnedPoints ?? 0} / {q.points} pts
                  </span>
                </div>
                {q.explanation && (
                  <p className="text-muted-foreground bg-secondary/40 p-2 rounded">{q.explanation}</p>
                )}
              </div>
            )
          })}
        </div>

        <a href="/" className="button-secondary self-start text-xs">
          Volver a inicio
        </a>
      </div>
    )
  }

  // Active In-Progress Exam
  const currentQ = questions[currentIdx]
  if (!currentQ) return null
  const currentAns = answers[currentQ.id] ?? {}

  const updateAnswer = (patch: Partial<ExamSubmissionAnswer>) => {
    setAnswers((prev) => ({
      ...prev,
      [currentQ.id]: { ...prev[currentQ.id], ...patch },
    }))
  }

  return (
    <div
      className={`relative min-h-[calc(100vh-3.5rem)] ${
        exam.antiCheatConfig.blockCopyPaste ? "select-none" : ""
      } ${screenBlackout ? "blur-xl" : ""}`}
    >
      {/* Watermark overlay */}
      {exam.antiCheatConfig.watermark && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 overflow-hidden opacity-[0.04] flex flex-wrap gap-16 p-8 -rotate-12"
        >
          {Array.from({ length: 18 }).map((_, i) => (
            <span key={i} className="font-mono text-sm font-bold whitespace-nowrap">
              {watermarkText}
            </span>
          ))}
        </div>
      )}

      {/* Fullscreen Enforcement Blocker */}
      {fullscreenBlocked && (
        <div className="fixed inset-0 z-50 bg-background/95 backdrop-blur flex flex-col items-center justify-center p-6 text-center gap-4">
          <Maximize2 size={36} className="text-destructive" />
          <h2 className="font-serif text-2xl font-semibold">Saliste de pantalla completa</h2>
          <p className="text-sm text-muted-foreground max-w-md">
            Este examen requiere pantalla completa activa. Hacé clic abajo para reanudar (se registró la alerta).
          </p>
          <button
            type="button"
            onClick={() => {
              void document.documentElement.requestFullscreen?.().catch(() => {})
              setFullscreenBlocked(false)
            }}
            className="button-primary"
          >
            Volver a pantalla completa
          </button>
        </div>
      )}

      <div className="relative z-20 mx-auto max-w-4xl px-5 py-6 flex flex-col gap-5">
        {/* Sticky Top Bar */}
        <div className="border border-border rounded-lg bg-card p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold">{exam.code}</span>
            <span className="text-sm font-semibold truncate max-w-xs">{exam.title}</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
            {exam.antiCheatConfig.detectTabSwitch && (
              <span
                className={`tag ${
                  violationsCount > 0 ? "text-amber-800 border-amber-500/50 bg-amber-50" : ""
                }`}
              >
                <AlertTriangle size={12} className="mr-1" />
                Alertas: {violationsCount}/{exam.antiCheatConfig.maxViolations}
              </span>
            )}
            <span
              className={`tag font-bold ${
                remainingSec <= 120 ? "text-destructive border-destructive/50" : "text-primary border-primary/40"
              }`}
            >
              <Clock size={12} className="mr-1" /> {formatSec(remainingSec)}
            </span>
          </div>
        </div>

        {proctorBanner && (
          <div className="border border-amber-500/50 bg-amber-50 text-amber-950 rounded p-3 text-xs flex items-center justify-between">
            <span>{proctorBanner}</span>
            <button type="button" onClick={() => setProctorBanner(null)} className="underline">
              Cerrar
            </button>
          </div>
        )}

        {/* Question Stepper Pills */}
        <div className="flex flex-wrap gap-1.5">
          {questions.map((q, idx) => {
            const ans = answers[q.id]
            const hasAns =
              typeof ans?.selectedIndex === "number" ||
              Boolean(ans?.textAnswer?.trim()) ||
              Boolean(ans?.completed) ||
              Boolean(ans?.subAnswers && Object.keys(ans.subAnswers).length > 0)
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setCurrentIdx(idx)}
                className={`px-2.5 py-1 rounded text-xs font-mono border transition-colors ${
                  idx === currentIdx
                    ? "border-primary bg-primary text-primary-foreground font-bold"
                    : hasAns
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border bg-card text-muted-foreground"
                }`}
              >
                {idx + 1}
              </button>
            )
          })}
        </div>

        {/* Active Question Card */}
        <div className="border border-border rounded-lg bg-card p-5 flex flex-col gap-5">
          <div className="flex items-center justify-between text-xs font-mono text-muted-foreground border-b border-border pb-2.5">
            <span>
              Pregunta {currentIdx + 1} de {questions.length}
            </span>
            <span className="text-primary font-semibold">{currentQ.points} puntos</span>
          </div>

          {currentQ.exerciseType === "cambridge_reading" &&
          currentQ.payload &&
          "body" in currentQ.payload ? (
            <CambridgeReadingCard
              payload={currentQ.payload as CambridgeReadingPayload}
              prompt={currentQ.prompt}
            />
          ) : (
            <h2 className="font-serif text-xl sm:text-2xl leading-snug">{currentQ.prompt}</h2>
          )}

          {/* Format-specific answer input */}
          {(currentQ.exerciseType === "multiple_choice" ||
            currentQ.exerciseType === "cambridge_reading") && (
            <div className="flex flex-col gap-2">
              {currentQ.options.map((opt, oIdx) => {
                const selected = currentAns.selectedIndex === oIdx
                return (
                  <button
                    key={oIdx}
                    type="button"
                    onClick={() => updateAnswer({ selectedIndex: oIdx })}
                    className={`p-3 border rounded text-left text-sm flex items-center gap-3 transition-colors ${
                      selected
                        ? "border-primary bg-primary/10 text-primary font-semibold"
                        : "border-border bg-secondary/25 hover:border-foreground/40"
                    }`}
                  >
                    <span className="font-mono text-xs border border-current rounded px-1.5 py-0.5">
                      {String.fromCharCode(65 + oIdx)}
                    </span>
                    <span>{opt}</span>
                  </button>
                )
              })}
            </div>
          )}

          {(currentQ.exerciseType === "open_response" ||
            currentQ.exerciseType === "word_scramble") && (
            <div className="flex flex-col gap-3">
              {currentQ.exerciseType === "word_scramble" &&
                currentQ.payload &&
                "tokens" in currentQ.payload && (
                  <div className="flex flex-wrap gap-1.5">
                    {(currentQ.payload as WordScramblePayload).tokens.map((tok, tIdx) => (
                      <button
                        key={tIdx}
                        type="button"
                        onClick={() =>
                          updateAnswer({
                            textAnswer: `${currentAns.textAnswer ? `${currentAns.textAnswer} ` : ""}${tok}`,
                          })
                        }
                        className="tag text-xs cursor-pointer hover:border-primary"
                      >
                        + {tok}
                      </button>
                    ))}
                  </div>
                )}
              <textarea
                rows={3}
                value={currentAns.textAnswer ?? ""}
                onChange={(e) => updateAnswer({ textAnswer: e.target.value })}
                placeholder="Escribí tu respuesta en inglés..."
                className="input-field text-sm"
              />
            </div>
          )}

          {currentQ.exerciseType === "match_pairs" &&
            currentQ.payload &&
            "pairs" in currentQ.payload && (
              <div className="flex flex-col gap-2">
                {(currentQ.payload as MatchPairsPayload).pairs.map((pair) => {
                  const allRights = (currentQ.payload as MatchPairsPayload).pairs.map((p) => p.right)
                  return (
                    <div
                      key={pair.id}
                      className="grid sm:grid-cols-2 gap-2 items-center border border-border rounded p-2.5 bg-secondary/20"
                    >
                      <span className="text-sm font-medium">
                        {pair.emoji ? `${pair.emoji} ` : ""}
                        {pair.left}
                      </span>
                      <select
                        value={String(currentAns.subAnswers?.[pair.id] ?? "")}
                        onChange={(e) =>
                          updateAnswer({
                            subAnswers: {
                              ...(currentAns.subAnswers ?? {}),
                              [pair.id]: e.target.value,
                            },
                          })
                        }
                        className="input-field text-xs py-1 min-h-8"
                      >
                        <option value="">Elegir pareja…</option>
                        {allRights.map((r, rIdx) => (
                          <option key={rIdx} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                  )
                })}
              </div>
            )}

          {currentQ.exerciseType === "cambridge_listening" &&
            currentQ.payload &&
            "questions" in currentQ.payload && (
              <div className="flex flex-col gap-3">
                {(currentQ.payload as CambridgeListeningPayload).audioUrl ? (
                  <audio
                    controls
                    src={(currentQ.payload as CambridgeListeningPayload).audioUrl}
                    className="w-full"
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Audio track: {(currentQ.payload as CambridgeListeningPayload).partLabel}
                  </p>
                )}
                {(currentQ.payload as CambridgeListeningPayload).questions.map((sq, sqIdx) => (
                  <div key={sq.id} className="border border-border rounded p-3 flex flex-col gap-2">
                    <p className="text-sm font-medium">
                      {sqIdx + 1}. {sq.prompt}
                    </p>
                    <div className="flex flex-col gap-1.5">
                      {(sq.options ?? []).map((opt, oIdx) => (
                        <button
                          key={oIdx}
                          type="button"
                          onClick={() =>
                            updateAnswer({
                              subAnswers: { ...(currentAns.subAnswers ?? {}), [sq.id]: oIdx },
                            })
                          }
                          className={`p-2 text-left text-xs border rounded ${
                            currentAns.subAnswers?.[sq.id] === oIdx
                              ? "border-primary bg-primary/10 text-primary font-semibold"
                              : "border-border bg-secondary/20"
                          }`}
                        >
                          {String.fromCharCode(65 + oIdx)}. {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

          {currentQ.exerciseType === "cambridge_writing" &&
            currentQ.payload &&
            "stimulusBody" in currentQ.payload && (
              <div className="flex flex-col gap-3">
                <div className="border border-border rounded bg-secondary/20 p-3.5 text-sm whitespace-pre-line">
                  {(currentQ.payload as CambridgeWritingPayload).stimulusBody}
                </div>
                <textarea
                  rows={7}
                  value={currentAns.textAnswer ?? ""}
                  onChange={(e) => updateAnswer({ textAnswer: e.target.value })}
                  placeholder={`Write ${(currentQ.payload as CambridgeWritingPayload).minWords}-${(currentQ.payload as CambridgeWritingPayload).maxWords} words in English...`}
                  className="input-field text-sm"
                />
                <span className="text-xs font-mono text-muted-foreground">
                  Palabras:{" "}
                  {currentAns.textAnswer?.trim()
                    ? currentAns.textAnswer.trim().split(/\s+/).filter(Boolean).length
                    : 0}{" "}
                  (meta: {(currentQ.payload as CambridgeWritingPayload).minWords}–
                  {(currentQ.payload as CambridgeWritingPayload).maxWords})
                </span>
              </div>
            )}

          {currentQ.exerciseType === "cambridge_speaking" &&
            currentQ.payload &&
            "speakingMode" in currentQ.payload && (
              <div className="flex flex-col gap-3">
                {(currentQ.payload as CambridgeSpeakingPayload).speakingMode === "guided_choices" ? (
                  (currentQ.payload as CambridgeSpeakingPayload).turns?.map((t, tIdx) => (
                    <div key={t.id} className="border border-border rounded p-3 flex flex-col gap-2">
                      <p className="text-sm font-medium">
                        {tIdx + 1}. “{t.question}”
                      </p>
                      {(t.options ?? []).map((opt, oIdx) => (
                        <button
                          key={oIdx}
                          type="button"
                          onClick={() =>
                            updateAnswer({
                              subAnswers: { ...(currentAns.subAnswers ?? {}), [t.id]: oIdx },
                            })
                          }
                          className={`p-2 text-left text-xs border rounded ${
                            currentAns.subAnswers?.[t.id] === oIdx
                              ? "border-primary bg-primary/10 text-primary font-semibold"
                              : "border-border bg-secondary/20"
                          }`}
                        >
                          {String.fromCharCode(65 + oIdx)}. {opt}
                        </button>
                      ))}
                    </div>
                  ))
                ) : (
                  <button
                    type="button"
                    onClick={() => updateAnswer({ completed: true })}
                    className={`button-secondary self-start text-xs ${
                      currentAns.completed ? "border-primary text-primary" : ""
                    }`}
                  >
                    <Sparkles size={13} />{" "}
                    {currentAns.completed ? "Práctica oral marcada ✓" : "Marcar Speaking completado"}
                  </button>
                )}
              </div>
            )}

          {/* Navigation & Final Submit */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="button-secondary py-1.5 px-3 text-xs disabled:opacity-40"
            >
              <ArrowLeft size={14} /> Anterior
            </button>

            <div className="flex items-center gap-2">
              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="button-secondary py-1.5 px-3 text-xs"
                >
                  Siguiente <ArrowRight size={14} />
                </button>
              ) : null}

              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  if (confirm("¿Confirmás la entrega definitiva del examen?")) {
                    void submitExam(false, "Entrega manual")
                  }
                }}
                className="button-primary py-1.5 px-4 text-xs flex items-center gap-1.5"
              >
                {submitting ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                Entregar examen
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
