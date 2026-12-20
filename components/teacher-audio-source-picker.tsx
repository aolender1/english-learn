"use client"

import { useEffect, useRef, useState } from "react"
import { Check, Link2, Loader2, Mic, Sparkles, Square, Upload, Volume2 } from "lucide-react"
import { extractYoutubeVideoId } from "@/lib/exercise-payloads"

export type ListeningAudioDraft = {
  audioSource: "upload" | "recording" | "youtube"
  audioUrl: string
  youtubeUrl: string
  youtubeVideoId: string
  startSec?: number
  endSec?: number
  maxPlays: number
  transcript: string
  audioBase64?: { mimeType: string; dataBase64: string }
  localFileName?: string
}

type Props = {
  value: ListeningAudioDraft
  onChange: (next: ListeningAudioDraft) => void
  compact?: boolean
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? "")
      const b64 = result.includes(",") ? result.split(",")[1] ?? "" : result
      resolve(b64)
    }
    reader.onerror = () => reject(new Error("No se pudo leer el audio."))
    reader.readAsDataURL(blob)
  })
}

export function TeacherAudioSourcePicker({ value, onChange, compact }: Props) {
  const [uploading, setUploading] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const [transcribeMsg, setTranscribeMsg] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
      }
    }
  }, [])

  async function uploadAudioBlob(blob: Blob, fileName: string, mimeType: string, source: "upload" | "recording") {
    setUploading(true)
    setError(null)
    try {
      const formData = new FormData()
      formData.append("file", new File([blob], fileName, { type: mimeType }))
      const res = await fetch("/api/teacher/assets/upload", {
        method: "POST",
        body: formData,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.asset?.url) {
        throw new Error(data.error ?? "No se pudo subir el audio.")
      }

      let audioBase64: { mimeType: string; dataBase64: string } | undefined
      if (blob.size <= 3_900_000) {
        const b64 = await blobToBase64(blob)
        audioBase64 = { mimeType: mimeType || "audio/webm", dataBase64: b64 }
      }

      onChange({
        ...value,
        audioSource: source,
        audioUrl: data.asset.url,
        youtubeUrl: "",
        youtubeVideoId: "",
        localFileName: fileName,
        audioBase64,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al subir el audio.")
    } finally {
      setUploading(false)
    }
  }

  async function startRecording() {
    setError(null)
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Tu navegador no soporta grabación directa de micrófono.")
      return
    }
    try {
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
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        streamRef.current = null
        if (timerRef.current) {
          clearInterval(timerRef.current)
          timerRef.current = null
        }
        setRecording(false)
        const recordedBlob = new Blob(chunksRef.current, { type: preferredMime })
        if (recordedBlob.size > 0) {
          const ext = preferredMime.includes("mp4") ? "m4a" : "webm"
          void uploadAudioBlob(recordedBlob, `grabacion-listening-${Date.now()}.${ext}`, preferredMime, "recording")
        }
      }

      mediaRecorderRef.current = recorder
      recorder.start(500)
      setRecording(true)
      setRecordSeconds(0)
      timerRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1)
      }, 1000)
    } catch {
      setError("No se pudo acceder al micrófono. Verificá los permisos.")
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop()
    }
  }

  async function handleAutoTranscribe() {
    if (!value.audioBase64 && !value.audioUrl) return
    setTranscribing(true)
    setError(null)
    setTranscribeMsg(null)
    try {
      const res = await fetch("/api/teacher/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dataBase64: value.audioBase64?.dataBase64,
          mimeType: value.audioBase64?.mimeType,
          audioUrl: value.audioUrl || undefined,
          diarization: true,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        transcript?: string
        modelUsed?: string
        error?: string
      }
      if (!res.ok) {
        throw new Error(data.error ?? "No se pudo transcribir el audio.")
      }
      const text = (data.transcript ?? "").trim()
      if (!text) {
        setTranscribeMsg("No se detectó voz en el audio.")
        return
      }
      onChange({ ...value, transcript: text })
      setTranscribeMsg(`✓ Transcripción lista (${data.modelUsed ?? "gemini-transcribe-1"}).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error transcribiendo el audio.")
    } finally {
      setTranscribing(false)
    }
  }

  const mm = String(Math.floor(recordSeconds / 60)).padStart(2, "0")
  const ss = String(recordSeconds % 60).padStart(2, "0")

  return (
    <div className="flex flex-col gap-3 border border-border rounded-md bg-secondary/20 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-primary flex items-center gap-1.5">
          <Volume2 size={14} /> Fuente de audio (solo audio para el alumno)
        </span>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onChange({ ...value, audioSource: "recording" })}
            className={`px-2.5 py-1 rounded border text-[11px] font-medium flex items-center gap-1 ${
              value.audioSource === "recording"
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card text-muted-foreground"
            }`}
          >
            <Mic size={12} /> Grabar audio
          </button>
          <button
            type="button"
            onClick={() => onChange({ ...value, audioSource: "upload" })}
            className={`px-2.5 py-1 rounded border text-[11px] font-medium flex items-center gap-1 ${
              value.audioSource === "upload"
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card text-muted-foreground"
            }`}
          >
            <Upload size={12} /> Subir archivo
          </button>
          <button
            type="button"
            onClick={() => onChange({ ...value, audioSource: "youtube" })}
            className={`px-2.5 py-1 rounded border text-[11px] font-medium flex items-center gap-1 ${
              value.audioSource === "youtube"
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card text-muted-foreground"
            }`}
          >
            <Link2 size={12} /> Link de YouTube
          </button>
        </div>
      </div>

      {value.audioSource === "recording" && (
        <div className="flex flex-wrap items-center gap-3 bg-card border border-border rounded p-3">
          {!recording ? (
            <button
              type="button"
              onClick={() => void startRecording()}
              disabled={uploading}
              className="button-primary py-1.5 px-3 text-xs flex items-center gap-1.5"
            >
              <Mic size={13} />
              {uploading ? "Subiendo grabación…" : "Iniciar grabación"}
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="px-3 py-1.5 rounded bg-destructive text-destructive-foreground text-xs font-semibold flex items-center gap-1.5"
            >
              <Square size={12} /> Detener ({mm}:{ss})
            </button>
          )}
          <span className="text-[11px] text-muted-foreground">
            {recording
              ? "Grabando desde micrófono..."
              : value.audioUrl
              ? "Grabación lista y guardada."
              : "Grabá un diálogo, lectura o consigna oral."}
          </span>
        </div>
      )}

      {value.audioSource === "upload" && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border rounded p-3">
          <div className="text-xs text-muted-foreground">
            {value.localFileName
              ? `Archivo: ${value.localFileName}`
              : "Formatos: MP3, WAV, M4A, OGG o WebM (máx. 3.5 MB en fallback Neon, mayor tamaño con Vercel Blob)."}
          </div>
          <label className="button-secondary py-1 px-3 text-xs cursor-pointer inline-flex items-center gap-1.5">
            <Upload size={13} /> {uploading ? "Subiendo…" : "Elegir audio"}
            <input
              type="file"
              accept="audio/*"
              disabled={uploading}
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) {
                  void uploadAudioBlob(file, file.name, file.type || "audio/mpeg", "upload")
                  e.target.value = ""
                }
              }}
            />
          </label>
        </div>
      )}

      {value.audioSource === "youtube" && (
        <div className="flex flex-col gap-2 bg-card border border-border rounded p-3">
          <label className="flex flex-col gap-1 text-xs font-medium">
            URL de YouTube (el alumno solo escuchará el audio, sin video)
            <input
              type="url"
              value={value.youtubeUrl}
              onChange={(e) => {
                const url = e.target.value
                const vid = extractYoutubeVideoId(url) ?? ""
                onChange({
                  ...value,
                  audioSource: "youtube",
                  youtubeUrl: url,
                  youtubeVideoId: vid,
                  audioUrl: "",
                  audioBase64: undefined,
                })
              }}
              placeholder="https://www.youtube.com/watch?v=..."
              className="input-field text-xs"
            />
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 items-end">
            <label className="flex flex-col gap-1 text-[11px]">
              Inicio (segundos, opcional)
              <input
                type="number"
                min={0}
                value={value.startSec ?? ""}
                onChange={(e) =>
                  onChange({
                    ...value,
                    startSec: e.target.value ? Math.max(0, Number(e.target.value)) : undefined,
                  })
                }
                placeholder="0"
                className="input-field text-xs py-1 min-h-8"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px]">
              Fin (segundos, opcional)
              <input
                type="number"
                min={0}
                value={value.endSec ?? ""}
                onChange={(e) =>
                  onChange({
                    ...value,
                    endSec: e.target.value ? Math.max(0, Number(e.target.value)) : undefined,
                  })
                }
                placeholder="90"
                className="input-field text-xs py-1 min-h-8"
              />
            </label>
            <div className="text-[11px] font-mono text-muted-foreground pb-1">
              {value.youtubeVideoId ? (
                <span className="text-primary inline-flex items-center gap-1">
                  <Check size={12} /> ID: {value.youtubeVideoId}
                </span>
              ) : value.youtubeUrl.trim() ? (
                <span className="text-destructive">URL no reconocida</span>
              ) : (
                <span>Sin video detectado</span>
              )}
            </div>
          </div>
        </div>
      )}

      {value.audioUrl && value.audioSource !== "youtube" && (
        <div className="flex flex-col gap-2">
          <audio controls src={value.audioUrl} className="w-full h-9" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={transcribing || uploading}
              onClick={() => void handleAutoTranscribe()}
              className="button-secondary py-1 px-3 text-xs inline-flex items-center gap-1.5 border-primary/40 text-primary"
            >
              {transcribing ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Sparkles size={13} />
              )}
              {transcribing
                ? "Transcribiendo audio…"
                : "Transcribir automáticamente (Gemini Transcribe 1)"}
            </button>
            {transcribeMsg && (
              <span className="text-[11px] font-medium text-emerald-700">{transcribeMsg}</span>
            )}
          </div>
        </div>
      )}

      <div className={`grid gap-2 ${compact ? "grid-cols-1" : "sm:grid-cols-[11rem_1fr]"}`}>
        <label className="flex flex-col gap-1 text-[11px] font-medium">
          Reproducciones permitidas
          <select
            value={value.maxPlays}
            onChange={(e) => onChange({ ...value, maxPlays: Number(e.target.value) })}
            className="input-field text-xs py-1 min-h-8"
          >
            <option value={2}>2 veces (Cambridge estándar)</option>
            <option value={3}>3 veces</option>
            <option value={0}>Ilimitadas</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[11px] font-medium">
          Transcripción / Guion (opcional, ayuda a la IA a crear preguntas fieles)
          <textarea
            rows={2}
            value={value.transcript}
            onChange={(e) => onChange({ ...value, transcript: e.target.value })}
            placeholder="Pegá aquí el guion o resumen del audio (la IA también escucha archivos/grabaciones directamente)..."
            className="input-field text-xs py-1.5"
          />
        </label>
      </div>

      {error && <p className="text-xs text-destructive font-medium">{error}</p>}
    </div>
  )
}
