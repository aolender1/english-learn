"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowRight, CalendarClock, CheckCircle2, ClipboardList, Clock, Lock } from "lucide-react"

type AssignedExam = {
  id: string
  code: string
  title: string
  description: string | null
  totalPoints: number
  questionCount: number
  durationMinutes: number
  opensAt: string | null
  closesAt: string | null
  availability: "upcoming" | "available" | "in_progress" | "submitted" | "closed"
  opensInSec: number | null
  closesInSec: number | null
  submission: {
    status: string
    earnedPoints: number
    totalPoints: number
    percentage: number
    gradeStatus: string
    submittedAt: string | null
  } | null
}

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (d > 0) return `${d}d ${h}h ${m}m`
  if (h > 0) return `${h}h ${m}m ${sec}s`
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
}

export function StudentExamsPanel() {
  const router = useRouter()
  const [exams, setExams] = useState<AssignedExam[]>([])
  const [clockOffsetMs, setClockOffsetMs] = useState(0)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [loaded, setLoaded] = useState(false)
  const [quickCode, setQuickCode] = useState("")

  useEffect(() => {
    let active = true
    fetch("/api/student/exams")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return
        if (data.serverNow) {
          setClockOffsetMs(Date.parse(data.serverNow) - Date.now())
        }
        setExams(Array.isArray(data.exams) ? data.exams : [])
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoaded(true)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (exams.every((e) => e.availability !== "upcoming")) return
    const timer = setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => clearInterval(timer)
  }, [exams])

  if (!loaded || (exams.length === 0 && !quickCode)) {
    return (
      <section className="border border-border bg-card/70 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="size-9 rounded bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <ClipboardList size={18} />
          </span>
          <div>
            <h2 className="text-sm font-semibold">Mis Exámenes Privados</h2>
            <p className="text-xs text-muted-foreground">
              {loaded
                ? "No tenés exámenes asignados por el momento. Si tu profesor te dio un código, ingresalo aquí."
                : "Cargando tus exámenes asignados…"}
            </p>
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const c = quickCode.trim().toUpperCase()
            if (c) router.push(`/exam/${encodeURIComponent(c)}`)
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={quickCode}
            onChange={(e) => setQuickCode(e.target.value)}
            placeholder="Código EX-XXXX-XXXX"
            className="input-field text-xs font-mono py-1.5 min-h-9 w-44"
          />
          <button type="submit" disabled={!quickCode.trim()} className="button-secondary py-1.5 px-3 text-xs min-h-9">
            Abrir
          </button>
        </form>
      </section>
    )
  }

  const adjustedServerNow = nowMs + clockOffsetMs

  return (
    <section className="flex flex-col gap-4 border border-primary/30 bg-card rounded-lg p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <p className="eyebrow flex items-center gap-1.5">
            <Lock size={12} /> Evaluaciones privadas asignadas
          </p>
          <h2 className="text-lg font-semibold tracking-tight mt-0.5">Mis Exámenes</h2>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const c = quickCode.trim().toUpperCase()
            if (c) router.push(`/exam/${encodeURIComponent(c)}`)
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={quickCode}
            onChange={(e) => setQuickCode(e.target.value)}
            placeholder="Código EX-XXXX-XXXX"
            className="input-field text-xs font-mono py-1 min-h-8 w-40"
          />
          <button type="submit" disabled={!quickCode.trim()} className="button-secondary py-1 px-2.5 text-xs min-h-8">
            Ir
          </button>
        </form>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {exams.map((ex) => {
          const opensAtMs = ex.opensAt ? Date.parse(ex.opensAt) : null
          const secsToOpen =
            opensAtMs !== null ? Math.max(0, Math.floor((opensAtMs - adjustedServerNow) / 1000)) : 0
          const effectiveAvailableNow =
            ex.availability === "upcoming" && opensAtMs !== null && secsToOpen <= 0
              ? "available"
              : ex.availability

          return (
            <div
              key={ex.id}
              className="border border-border rounded-md p-4 bg-background flex flex-col justify-between gap-3"
            >
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-secondary border border-border">
                    {ex.code}
                  </span>
                  {effectiveAvailableNow === "submitted" && ex.submission ? (
                    <span
                      className={`tag text-[10px] font-semibold ${
                        ex.submission.gradeStatus === "promoted"
                          ? "text-primary border-primary/50"
                          : ex.submission.gradeStatus === "passed"
                          ? "text-emerald-700 border-emerald-500/40"
                          : "text-destructive border-destructive/40"
                      }`}
                    >
                      <CheckCircle2 size={11} className="mr-1" />
                      {ex.submission.gradeStatus === "promoted"
                        ? "Promocionado"
                        : ex.submission.gradeStatus === "passed"
                        ? "Aprobado"
                        : "Desaprobado"}{" "}
                      · {ex.submission.percentage}%
                    </span>
                  ) : effectiveAvailableNow === "in_progress" ? (
                    <span className="tag text-[10px] text-amber-800 border-amber-500/40 bg-amber-50">
                      En curso
                    </span>
                  ) : effectiveAvailableNow === "upcoming" ? (
                    <span className="tag text-[10px] text-primary border-primary/40">
                      <CalendarClock size={11} className="mr-1" /> Abre en {formatCountdown(secsToOpen)}
                    </span>
                  ) : effectiveAvailableNow === "available" ? (
                    <span className="tag text-[10px] text-primary border-primary/50 bg-primary/10 font-semibold">
                      Disponible ahora
                    </span>
                  ) : (
                    <span className="tag text-[10px] text-muted-foreground">Cerrado</span>
                  )}
                </div>

                <h3 className="font-semibold text-sm">{ex.title}</h3>
                {ex.description && (
                  <p className="text-xs text-muted-foreground">{ex.description}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                  <Clock size={12} /> {ex.questionCount} preg. · {ex.totalPoints} pts · {ex.durationMinutes} min
                </span>
                <a
                  href={`/exam/${encodeURIComponent(ex.code)}`}
                  className={`py-1 px-3 text-xs rounded inline-flex items-center gap-1 font-medium ${
                    effectiveAvailableNow === "available" || effectiveAvailableNow === "in_progress"
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-secondary text-foreground hover:bg-secondary/80"
                  }`}
                >
                  {effectiveAvailableNow === "submitted"
                    ? "Ver resultado"
                    : effectiveAvailableNow === "in_progress"
                    ? "Continuar"
                    : effectiveAvailableNow === "upcoming"
                    ? "Sala de espera"
                    : "Abrir examen"}
                  <ArrowRight size={13} />
                </a>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
