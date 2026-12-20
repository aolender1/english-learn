"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { LiveAudioCapture } from "@/lib/live-audio"

export type TranscribeEngine = "live" | "batch" | "browser" | null

type BrowserSpeechRecognition = {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((ev: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? "")
      resolve(result.includes(",") ? result.split(",")[1] ?? "" : result)
    }
    reader.onerror = () => reject(new Error("No se pudo leer el audio."))
    reader.readAsDataURL(blob)
  })
}

export function extractCustomVocabulary(phrases: string[]): string[] {
  const words = new Set<string>()
  for (const raw of phrases) {
    const clean = raw.trim()
    if (!clean) continue
    if (clean.length <= 60) words.add(clean)
    for (const token of clean.split(/\s+/)) {
      const stripped = token.replace(/[^a-zA-Z0-9'-]/g, "").trim()
      if (stripped.length >= 2 && stripped.length <= 40) {
        words.add(stripped)
      }
    }
  }
  return Array.from(words).slice(0, 120)
}

export function useLiveTranscribe(options?: {
  enableAi?: boolean
  languageCodes?: string[]
}) {
  const enableAi = options?.enableAi ?? true
  const languageCodes = options?.languageCodes ?? ["en-US"]

  const [listening, setListening] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [interimText, setInterimText] = useState("")
  const [engine, setEngine] = useState<TranscribeEngine>(null)
  const [micLevel, setMicLevel] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [hasBrowserSpeech, setHasBrowserSpeech] = useState(false)

  const wsRef = useRef<WebSocket | null>(null)
  const captureRef = useRef<LiveAudioCapture | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const browserRecRef = useRef<BrowserSpeechRecognition | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const autoStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onFinalRef = useRef<((transcript: string) => void) | null>(null)
  const finalBufferRef = useRef("")
  const interimBufferRef = useRef("")
  const finishedRef = useRef(false)
  const engineRef = useRef<TranscribeEngine>(null)
  const vocabRef = useRef<string[]>([])

  useEffect(() => {
    if (typeof window !== "undefined") {
      const w = window as unknown as Record<string, unknown>
      setHasBrowserSpeech(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition))
    }
  }, [])

  const clearTimers = useCallback(() => {
    if (autoStopTimerRef.current) {
      clearTimeout(autoStopTimerRef.current)
      autoStopTimerRef.current = null
    }
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current)
      flushTimerRef.current = null
    }
  }, [])

  const teardownHardware = useCallback(async () => {
    clearTimers()
    if (captureRef.current) {
      await captureRef.current.stop().catch(() => {})
      captureRef.current = null
    }
    if (wsRef.current) {
      try {
        wsRef.current.onmessage = null
        wsRef.current.onerror = null
        wsRef.current.onclose = null
        if (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING) {
          wsRef.current.close()
        }
      } catch {
        /* ignore */
      }
      wsRef.current = null
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop()
      } catch {
        /* ignore */
      }
    }
    recorderRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (browserRecRef.current) {
      try {
        browserRecRef.current.stop()
      } catch {
        /* ignore */
      }
      browserRecRef.current = null
    }
    setMicLevel(0)
  }, [clearTimers])

  useEffect(() => {
    return () => {
      finishedRef.current = true
      void teardownHardware()
    }
  }, [teardownHardware])

  const commitAndClose = useCallback(
    async (rawText: string) => {
      if (finishedRef.current) return
      finishedRef.current = true
      const cleaned = rawText.trim()
      await teardownHardware()
      setListening(false)
      setProcessing(false)
      setInterimText("")
      if (cleaned) {
        onFinalRef.current?.(cleaned)
      }
    },
    [teardownHardware],
  )

  const startBrowserFallback = useCallback(
    (onFinal: (t: string) => void): boolean => {
      if (typeof window === "undefined") return false
      const w = window as unknown as {
        SpeechRecognition?: new () => BrowserSpeechRecognition
        webkitSpeechRecognition?: new () => BrowserSpeechRecognition
      }
      const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
      if (!Ctor) {
        setError(
          "Tu navegador no soporta reconocimiento de voz directo. Iniciá sesión para usar Gemini Transcribe.",
        )
        return false
      }
      try {
        const rec = new Ctor()
        rec.lang = languageCodes[0] || "en-US"
        rec.interimResults = true
        rec.maxAlternatives = 1
        engineRef.current = "browser"
        setEngine("browser")
        setListening(true)
        rec.onresult = (ev) => {
          const idx = ev.results.length - 1
          const t = ev.results?.[idx]?.[0]?.transcript ?? ""
          setInterimText(t)
          interimBufferRef.current = t
          const rawItem = ev.results?.[idx] as unknown as { isFinal?: boolean }
          if (rawItem?.isFinal && t.trim()) {
            void commitAndClose(t)
          }
        }
        rec.onerror = (ev) => {
          if (finishedRef.current) return
          setError(
            ev.error === "not-allowed"
              ? "Permiso de micrófono denegado."
              : "No pudimos capturar tu voz. Intentá nuevamente.",
          )
          void commitAndClose("")
        }
        rec.onend = () => {
          if (!finishedRef.current) {
            void commitAndClose(interimBufferRef.current)
          }
        }
        browserRecRef.current = rec
        rec.start()
        onFinalRef.current = onFinal
        return true
      } catch {
        setError("Error al iniciar el reconocimiento de voz del navegador.")
        return false
      }
    },
    [commitAndClose, languageCodes],
  )

  const startBatchFallback = useCallback(
    async (customVocabulary: string[], onFinal: (t: string) => void) => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        throw new Error("Tu navegador no soporta captura de micrófono.")
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : "audio/webm"

      const recorder = new MediaRecorder(stream, { mimeType: preferredMime })
      chunksRef.current = []
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data)
      }
      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: preferredMime })
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop())
          streamRef.current = null
        }
        if (finishedRef.current) return
        if (blob.size === 0) {
          void commitAndClose("")
          return
        }
        setListening(false)
        setProcessing(true)
        setInterimText("Transcribiendo audio con Gemini Transcribe 1…")
        try {
          const dataBase64 = await blobToBase64(blob)
          const res = await fetch("/api/practice/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              dataBase64,
              mimeType: preferredMime,
              customVocabulary,
              languageCodes,
            }),
          })
          const data = (await res.json().catch(() => ({}))) as {
            transcript?: string
            error?: string
          }
          if (!res.ok) {
            setError(data.error || "No se pudo transcribir el audio.")
            void commitAndClose("")
            return
          }
          void commitAndClose(data.transcript ?? "")
        } catch {
          setError("Error enviando el audio a Gemini Transcribe 1.")
          void commitAndClose("")
        }
      }

      onFinalRef.current = onFinal
      recorderRef.current = recorder
      engineRef.current = "batch"
      setEngine("batch")
      setListening(true)
      recorder.start(250)
      autoStopTimerRef.current = setTimeout(() => {
        if (recorderRef.current && recorderRef.current.state !== "inactive") {
          recorderRef.current.stop()
        }
      }, 8_000)
    },
    [commitAndClose, languageCodes],
  )

  const start = useCallback(
    async (params: { customVocabulary?: string[]; onFinal: (transcript: string) => void }) => {
      await teardownHardware()
      finishedRef.current = false
      finalBufferRef.current = ""
      interimBufferRef.current = ""
      vocabRef.current = params.customVocabulary ?? []
      onFinalRef.current = params.onFinal
      setError(null)
      setInterimText("")
      setProcessing(false)

      if (!enableAi) {
        startBrowserFallback(params.onFinal)
        return
      }

      // Tier 1: Gemini Transcribe Live 1 (WebSocket streaming)
      try {
        const tokRes = await fetch("/api/live/transcribe-token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customVocabulary: vocabRef.current,
            languageCodes,
          }),
        })

        if (tokRes.status === 401 || tokRes.status === 403) {
          startBrowserFallback(params.onFinal)
          return
        }

        const tokData = (await tokRes.json().catch(() => ({}))) as {
          token?: string
          model?: string
          wsBaseUrl?: string
          error?: string
        }

        if (!tokRes.ok || !tokData.token || !tokData.wsBaseUrl) {
          await startBatchFallback(vocabRef.current, params.onFinal)
          return
        }

        const wsUrl = `${tokData.wsBaseUrl}?access_token=${encodeURIComponent(tokData.token)}`
        const ws = new WebSocket(wsUrl)
        wsRef.current = ws
        engineRef.current = "live"
        setEngine("live")
        setListening(true)

        let setupReady = false
        const setupTimeout = setTimeout(() => {
          if (!setupReady && !finishedRef.current) {
            void teardownHardware().then(() => {
              if (!finishedRef.current) {
                void startBatchFallback(vocabRef.current, params.onFinal).catch(() => {
                  startBrowserFallback(params.onFinal)
                })
              }
            })
          }
        }, 4_500)

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              setup: {
                model: `models/${tokData.model || "gemini-transcribe-live-1"}`,
              },
            }),
          )
        }

        ws.onmessage = async (event: MessageEvent) => {
          const raw =
            typeof event.data === "string" ? event.data : await (event.data as Blob).text()
          let msg: Record<string, unknown>
          try {
            msg = JSON.parse(raw)
          } catch {
            return
          }

          if (msg.setupComplete) {
            setupReady = true
            clearTimeout(setupTimeout)
            try {
              const capture = new LiveAudioCapture()
              captureRef.current = capture
              await capture.start(
                (base64Pcm) => {
                  if (ws.readyState === WebSocket.OPEN) {
                    ws.send(
                      JSON.stringify({
                        realtimeInput: {
                          audio: {
                            data: base64Pcm,
                            mimeType: "audio/pcm;rate=16000",
                          },
                        },
                      }),
                    )
                  }
                },
                (rms) => setMicLevel(rms),
              )
              autoStopTimerRef.current = setTimeout(() => {
                if (!finishedRef.current && ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }))
                  flushTimerRef.current = setTimeout(() => {
                    void commitAndClose(finalBufferRef.current || interimBufferRef.current)
                  }, 1_100)
                }
              }, 12_000)
            } catch {
              setError("No se pudo acceder al micrófono. Verificá los permisos.")
              void commitAndClose("")
            }
            return
          }

          const serverContent = msg.serverContent as Record<string, unknown> | undefined
          if (!serverContent) return

          const interim = serverContent.interimInputTranscription as { text?: string } | undefined
          if (typeof interim?.text === "string" && interim.text.trim()) {
            interimBufferRef.current = interim.text
            const preview = `${finalBufferRef.current} ${interim.text}`.trim()
            setInterimText(preview)
          }

          const finalized = serverContent.inputTranscription as { text?: string } | undefined
          if (typeof finalized?.text === "string" && finalized.text.trim()) {
            const combined = `${finalBufferRef.current} ${finalized.text}`.trim()
            finalBufferRef.current = combined
            setInterimText(combined)
            void commitAndClose(combined)
          }
        }

        ws.onerror = () => {
          clearTimeout(setupTimeout)
          if (!setupReady && !finishedRef.current) {
            void teardownHardware().then(() => {
              if (!finishedRef.current) {
                void startBatchFallback(vocabRef.current, params.onFinal).catch(() => {
                  startBrowserFallback(params.onFinal)
                })
              }
            })
          } else if (!finishedRef.current) {
            void commitAndClose(finalBufferRef.current || interimBufferRef.current)
          }
        }

        ws.onclose = () => {
          clearTimeout(setupTimeout)
          if (!finishedRef.current && setupReady) {
            void commitAndClose(finalBufferRef.current || interimBufferRef.current)
          }
        }
      } catch {
        try {
          await startBatchFallback(vocabRef.current, params.onFinal)
        } catch {
          startBrowserFallback(params.onFinal)
        }
      }
    },
    [commitAndClose, enableAi, languageCodes, startBatchFallback, startBrowserFallback, teardownHardware],
  )

  const stop = useCallback(() => {
    if (finishedRef.current) return
    if (engineRef.current === "batch" && recorderRef.current?.state === "recording") {
      clearTimers()
      recorderRef.current.stop()
      return
    }
    if (engineRef.current === "live" && wsRef.current?.readyState === WebSocket.OPEN) {
      clearTimers()
      setProcessing(true)
      try {
        void captureRef.current?.stop()
        wsRef.current.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }))
      } catch {
        /* ignore */
      }
      flushTimerRef.current = setTimeout(() => {
        void commitAndClose(finalBufferRef.current || interimBufferRef.current)
      }, 1_200)
      return
    }
    if (engineRef.current === "browser" && browserRecRef.current) {
      try {
        browserRecRef.current.stop()
      } catch {
        void commitAndClose(interimBufferRef.current)
      }
      return
    }
    void commitAndClose(finalBufferRef.current || interimBufferRef.current)
  }, [clearTimers, commitAndClose])

  return {
    listening,
    processing,
    interimText,
    engine,
    micLevel,
    error,
    hasBrowserSpeech,
    start,
    stop,
    clearError: () => setError(null),
  }
}
