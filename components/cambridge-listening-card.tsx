"use client"

import { useEffect, useId, useMemo, useRef, useState } from "react"
import { Check, Headphones, Loader2, Pause, Play, Volume2, X } from "lucide-react"
import type { CambridgeListeningPayload } from "@/lib/exercise-payloads"

type Props = {
  payload: CambridgeListeningPayload
  onComplete: (result: { isCorrect: boolean; selectedAnswer: string; correctAnswer: string }) => void
}

type YtPlayer = {
  playVideo: () => void
  pauseVideo: () => void
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void
  getCurrentTime: () => number
  getDuration: () => number
  destroy: () => void
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        elementId: string,
        options: {
          videoId: string
          playerVars?: Record<string, string | number | undefined>
          events?: {
            onReady?: () => void
            onStateChange?: (ev: { data: number }) => void
          }
        },
      ) => YtPlayer
      PlayerState?: { ENDED: number; PLAYING: number; PAUSED: number }
    }
    onYouTubeIframeAPIReady?: () => void
  }
}

let ytApiPromise: Promise<void> | null = null
function ensureYouTubeApi(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve()
  if (window.YT?.Player) return Promise.resolve()
  if (ytApiPromise) return ytApiPromise

  ytApiPromise = new Promise<void>((resolve) => {
    const prevReady = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === "function") prevReady()
      resolve()
    }
    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const tag = document.createElement("script")
      tag.src = "https://www.youtube.com/iframe_api"
      document.head.appendChild(tag)
    }
  })
  return ytApiPromise
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00"
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
}

export function CambridgeListeningCard({ payload, onComplete }: Props) {
  const playerContainerId = useId().replace(/:/g, "_")
  const maxPlays = typeof payload.maxPlays === "number" ? payload.maxPlays : 2

  const [playing, setPlaying] = useState(false)
  const [playsUsed, setPlaysUsed] = useState(0)
  const [hasStartedCurrentPass, setHasStartedCurrentPass] = useState(false)
  const [currentTime, setCurrentTime] = useState(payload.startSec ?? 0)
  const [duration, setDuration] = useState(payload.endSec ?? 0)
  const [ytReady, setYtReady] = useState(!payload.youtubeVideoId)

  const [selectedOptions, setSelectedOptions] = useState<Record<string, number>>({})
  const [openAnswers, setOpenAnswers] = useState<Record<string, string>>({})
  const [submitted, setSubmitted] = useState(false)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const ytPlayerRef = useRef<YtPlayer | null>(null)

  const limitReached = maxPlays > 0 && playsUsed >= maxPlays && !hasStartedCurrentPass

  useEffect(() => {
    if (!payload.youtubeVideoId) return
    let cancelled = false
    let pollTimer: ReturnType<typeof setInterval> | null = null

    void ensureYouTubeApi().then(() => {
      if (cancelled || !window.YT?.Player || !payload.youtubeVideoId) return
      const player = new window.YT.Player(`yt_${playerContainerId}`, {
        videoId: payload.youtubeVideoId,
        playerVars: {
          controls: 0,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          start: payload.startSec ?? 0,
          end: payload.endSec,
        },
        events: {
          onReady: () => {
            if (cancelled) return
            setYtReady(true)
            const total = player.getDuration?.() ?? 0
            if (total > 0) setDuration(payload.endSec ? Math.min(payload.endSec, total) : total)
          },
          onStateChange: (ev) => {
            if (cancelled) return
            if (ev.data === 1) {
              setPlaying(true)
            } else if (ev.data === 2) {
              setPlaying(false)
            } else if (ev.data === 0) {
              setPlaying(false)
              setHasStartedCurrentPass(false)
            }
          },
        },
      })
      ytPlayerRef.current = player

      pollTimer = setInterval(() => {
        if (!ytPlayerRef.current) return
        const t = ytPlayerRef.current.getCurrentTime?.() ?? 0
        setCurrentTime(t)
        if (payload.endSec && t >= payload.endSec) {
          ytPlayerRef.current.pauseVideo()
          ytPlayerRef.current.seekTo(payload.startSec ?? 0, true)
          setPlaying(false)
          setHasStartedCurrentPass(false)
        }
      }, 350)
    })

    return () => {
      cancelled = true
      if (pollTimer) clearInterval(pollTimer)
      try {
        ytPlayerRef.current?.destroy()
      } catch {}
      ytPlayerRef.current = null
    }
  }, [payload.youtubeVideoId, payload.startSec, payload.endSec, playerContainerId])

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel()
      }
    }
  }, [])

  function togglePlay() {
    if (payload.youtubeVideoId && ytPlayerRef.current) {
      if (playing) {
        ytPlayerRef.current.pauseVideo()
        setPlaying(false)
        return
      }
      if (limitReached) return
      if (!hasStartedCurrentPass) {
        if (payload.startSec && currentTime < payload.startSec) {
          ytPlayerRef.current.seekTo(payload.startSec, true)
        }
        setPlaysUsed((n) => n + 1)
        setHasStartedCurrentPass(true)
      }
      ytPlayerRef.current.playVideo()
      setPlaying(true)
      return
    }

    if (payload.audioUrl && audioRef.current) {
      const el = audioRef.current
      if (!el.paused) {
        el.pause()
        setPlaying(false)
        return
      }
      if (limitReached) return
      if (!hasStartedCurrentPass) {
        if (payload.startSec && el.currentTime < payload.startSec) {
          el.currentTime = payload.startSec
        }
        setPlaysUsed((n) => n + 1)
        setHasStartedCurrentPass(true)
      }
      void el.play()
      setPlaying(true)
      return
    }

    if (payload.transcript && typeof window !== "undefined" && "speechSynthesis" in window) {
      if (playing) {
        window.speechSynthesis.cancel()
        setPlaying(false)
        return
      }
      if (limitReached) return
      setPlaysUsed((n) => n + 1)
      setHasStartedCurrentPass(true)
      const utter = new SpeechSynthesisUtterance(payload.transcript)
      utter.lang = "en-GB"
      utter.rate = 0.95
      utter.onend = () => {
        setPlaying(false)
        setHasStartedCurrentPass(false)
      }
      setPlaying(true)
      window.speechSynthesis.speak(utter)
    }
  }

  const allAnswered = useMemo(() => {
    return payload.questions.every((q) => {
      if (q.options && q.options.length > 0) {
        return typeof selectedOptions[q.id] === "number"
      }
      return (openAnswers[q.id] ?? "").trim().length > 0
    })
  }, [payload.questions, selectedOptions, openAnswers])

  function handleSubmit() {
    if (submitted || !allAnswered) return
    setSubmitted(true)

    let correctCount = 0
    const selectedSummary: string[] = []
    const expectedSummary: string[] = []

    payload.questions.forEach((q, idx) => {
      if (q.options && q.options.length > 0) {
        const pickedIdx = selectedOptions[q.id] ?? -1
        const rightIdx = q.correctAnswerIndex ?? 0
        if (pickedIdx === rightIdx) correctCount++
        selectedSummary.push(`Q${idx + 1}: ${q.options[pickedIdx] ?? "—"}`)
        expectedSummary.push(`Q${idx + 1}: ${q.options[rightIdx] ?? "—"}`)
      } else {
        const picked = (openAnswers[q.id] ?? "").trim()
        const right = (q.expectedAnswer ?? "").trim()
        if (picked.toLowerCase() === right.toLowerCase()) correctCount++
        selectedSummary.push(`Q${idx + 1}: ${picked}`)
        expectedSummary.push(`Q${idx + 1}: ${right}`)
      }
    })

    const passingThreshold = Math.ceil(payload.questions.length * 0.6)
    onComplete({
      isCorrect: correctCount >= passingThreshold,
      selectedAnswer: `${correctCount}/${payload.questions.length} (${selectedSummary.join(" | ")})`,
      correctAnswer: expectedSummary.join(" | "),
    })
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Strictly Audio-Only Player Card */}
      <div className="rounded-lg border-2 border-primary/30 bg-card p-4 flex flex-col gap-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-primary uppercase">
            <Headphones size={14} />
            {payload.partLabel || "Cambridge Trainer · Listening"}
          </span>
          <span className="tag text-[11px] font-mono">
            {maxPlays > 0 ? `Reproducciones: ${playsUsed}/${maxPlays}` : `Reproducciones: ${playsUsed} (ilimitadas)`}
          </span>
        </div>

        {/* Hidden YouTube player container (strictly audio-only, zero visible video frame) */}
        {payload.youtubeVideoId && (
          <div className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none overflow-hidden" aria-hidden="true">
            <div id={`yt_${playerContainerId}`} />
          </div>
        )}

        {payload.audioUrl && !payload.youtubeVideoId && (
          <audio
            ref={audioRef}
            src={payload.audioUrl}
            preload="metadata"
            className="hidden"
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration
              if (Number.isFinite(d) && d > 0) setDuration(d)
            }}
            onTimeUpdate={(e) => {
              setCurrentTime(e.currentTarget.currentTime)
              if (payload.endSec && e.currentTarget.currentTime >= payload.endSec) {
                e.currentTarget.pause()
                e.currentTarget.currentTime = payload.startSec ?? 0
                setPlaying(false)
                setHasStartedCurrentPass(false)
              }
            }}
            onEnded={() => {
              setPlaying(false)
              setHasStartedCurrentPass(false)
            }}
          />
        )}

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={togglePlay}
            disabled={limitReached || (!ytReady && Boolean(payload.youtubeVideoId))}
            className="size-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0 hover:opacity-90 disabled:opacity-40 transition-opacity"
            aria-label={playing ? "Pausar audio" : "Reproducir audio"}
          >
            {!ytReady && payload.youtubeVideoId ? (
              <Loader2 size={18} className="animate-spin" />
            ) : playing ? (
              <Pause size={18} />
            ) : (
              <Play size={18} className="ml-0.5" />
            )}
          </button>

          <div className="flex-1 flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 text-foreground font-medium">
                <Volume2 size={13} className="text-primary" />
                {limitReached
                  ? "Límite de reproducciones alcanzado"
                  : playing
                  ? "Reproduciendo audio..."
                  : hasStartedCurrentPass
                  ? "Pausado — podés reanudar"
                  : "Listo para escuchar"}
              </span>
              {duration > 0 && (
                <span>
                  {formatClock(currentTime)} / {formatClock(duration)}
                </span>
              )}
            </div>
            <div className="h-2 rounded-full bg-secondary overflow-hidden">
              <div
                className="h-full bg-primary transition-all duration-200"
                style={{
                  width: duration > 0 ? `${Math.min(100, (currentTime / duration) * 100)}%` : playing ? "45%" : "0%",
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Multi-question comprehension list */}
      <div className="flex flex-col gap-4">
        {payload.questions.map((q, qIdx) => {
          const picked = selectedOptions[q.id]
          const isMc = Array.isArray(q.options) && q.options.length > 0
          const rightIdx = q.correctAnswerIndex ?? 0
          const isQuestionCorrect = isMc
            ? picked === rightIdx
            : (openAnswers[q.id] ?? "").trim().toLowerCase() === (q.expectedAnswer ?? "").trim().toLowerCase()

          return (
            <div key={q.id || qIdx} className="border border-border rounded-lg bg-card p-4 flex flex-col gap-2.5">
              <p className="text-sm font-semibold text-foreground">
                {qIdx + 1}. {q.prompt}
              </p>

              {isMc && q.options ? (
                <div className="flex flex-col gap-1.5">
                  {q.options.map((opt, oIdx) => {
                    const isSelected = picked === oIdx
                    const isRight = oIdx === rightIdx
                    const stateClass = !submitted
                      ? isSelected
                        ? "border-primary bg-primary/10 text-primary font-semibold"
                        : "border-border bg-secondary/30 hover:border-foreground/40"
                      : isRight
                      ? "border-primary bg-primary/15 text-primary font-semibold"
                      : isSelected
                      ? "border-destructive bg-destructive/10 text-destructive"
                      : "border-border/60 opacity-60"

                    return (
                      <button
                        key={oIdx}
                        type="button"
                        disabled={submitted}
                        onClick={() =>
                          setSelectedOptions((prev) => ({ ...prev, [q.id]: oIdx }))
                        }
                        className={`p-2.5 text-left text-xs sm:text-sm border rounded flex items-center justify-between gap-2 transition-colors ${stateClass}`}
                      >
                        <span>
                          <strong className="font-mono mr-2">{String.fromCharCode(65 + oIdx)}.</strong>
                          {opt}
                        </span>
                        {submitted && isRight && <Check size={15} className="text-primary shrink-0" />}
                        {submitted && !isRight && isSelected && <X size={15} className="text-destructive shrink-0" />}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <input
                  type="text"
                  disabled={submitted}
                  value={openAnswers[q.id] ?? ""}
                  onChange={(e) =>
                    setOpenAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                  }
                  placeholder="Escribí tu respuesta..."
                  className="input-field text-sm"
                />
              )}

              {submitted && (
                <p className={`text-xs pt-1 ${isQuestionCorrect ? "text-primary" : "text-destructive"}`}>
                  {isQuestionCorrect ? "✓ Correcto. " : `✗ Correcta: ${q.expectedAnswer ?? q.options?.[rightIdx] ?? ""}. `}
                  {q.explanation && <span className="text-muted-foreground">{q.explanation}</span>}
                </p>
              )}
            </div>
          )
        })}
      </div>

      {!submitted && (
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!allAnswered}
          className="button-primary self-start"
        >
          Corregir Listening ({Object.keys(selectedOptions).length + Object.keys(openAnswers).length}/
          {payload.questions.length})
        </button>
      )}
    </div>
  )
}
