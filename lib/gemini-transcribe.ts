import aiModelsConfig from "@/config/ai-models.json"

const API_BASE = "https://generativelanguage.googleapis.com/v1beta"

export const TRANSCRIBE_MODEL =
  process.env.GEMINI_TRANSCRIBE_MODEL ??
  aiModelsConfig.tasks.transcribe?.primaryModel ??
  "gemini-transcribe-1"

export const TRANSCRIBE_FALLBACK_MODELS: string[] =
  aiModelsConfig.tasks.transcribe?.fallbackModels ?? ["gemini-3.5-transcribe"]

const SUPPORTED_AUDIO_MIMES = new Set([
  "audio/wav",
  "audio/mp3",
  "audio/aiff",
  "audio/aac",
  "audio/ogg",
  "audio/flac",
  "audio/mpeg",
  "audio/m4a",
  "audio/opus",
  "audio/webm",
  "audio/l16",
])

export function normalizeTranscribeMimeType(rawMime: string): string {
  const base = rawMime.split(";")[0]?.trim().toLowerCase() ?? "audio/webm"
  if (base === "audio/mp4" || base === "audio/x-m4a") return "audio/m4a"
  if (base === "audio/x-wav" || base === "audio/wave") return "audio/wav"
  if (base === "audio/x-mpeg") return "audio/mpeg"
  if (base === "video/webm") return "audio/webm"
  if (SUPPORTED_AUDIO_MIMES.has(base)) return base
  return "audio/webm"
}

type TranscribePart = {
  text?: string
  audioTranscription?: {
    text?: string
    languageCode?: string
    speakerLabel?: string
    speakerId?: string
  }
}

type TranscribeResponse = {
  candidates?: Array<{
    content?: {
      parts?: TranscribePart[]
    }
  }>
  error?: { code?: number; message?: string }
}

function formatSpeakerPrefix(rawLabel: string): string {
  const match = rawLabel.match(/(\d+)$/)
  if (match) {
    return `Speaker ${Number(match[1]) + 1}`
  }
  return rawLabel
}

export async function transcribeAudioBuffer(params: {
  dataBase64: string
  mimeType: string
  languageCodes?: string[]
  customVocabulary?: string[]
  diarization?: boolean
}): Promise<{ transcript: string; modelUsed: string; languageCode?: string }> {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured")

  const mimeType = normalizeTranscribeMimeType(params.mimeType)
  const cleanBase64 = params.dataBase64.includes(",")
    ? params.dataBase64.split(",")[1] ?? ""
    : params.dataBase64.trim()
  if (!cleanBase64) throw new Error("Audio payload is empty.")

  const languageCodes =
    Array.isArray(params.languageCodes) && params.languageCodes.length > 0
      ? params.languageCodes.map((c) => String(c).trim()).filter(Boolean)
      : ["en-US"]
  const customVocabulary = Array.isArray(params.customVocabulary)
    ? Array.from(
        new Set(
          params.customVocabulary
            .map((term) => String(term ?? "").trim())
            .filter((term) => term.length > 0 && term.length <= 80),
        ),
      ).slice(0, 1000)
    : []

  const modelsToTry = Array.from(
    new Set([TRANSCRIBE_MODEL, ...TRANSCRIBE_FALLBACK_MODELS].filter(Boolean)),
  )
  let lastError: Error | null = null

  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i]
    const isLast = i === modelsToTry.length - 1
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 35_000)

    const audioTranscriptionConfig: Record<string, unknown> = {
      languageCodes,
    }
    if (customVocabulary.length > 0) {
      audioTranscriptionConfig.customVocabulary = customVocabulary
    }
    if (params.diarization) {
      audioTranscriptionConfig.diarization = true
    }

    try {
      const res = await fetch(`${API_BASE}/models/${model}:generateContent`, {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: cleanBase64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            audioTranscriptionConfig,
          },
        }),
        signal: controller.signal,
      })

      const data = (await res.json().catch(() => ({}))) as TranscribeResponse
      if (!res.ok) {
        const msg = data.error?.message || `Transcribe API error (${res.status})`
        // If diarization isn't accepted in this mode/payload, retry once cleanly without diarization
        if (res.status === 400 && params.diarization) {
          return transcribeAudioBuffer({
            ...params,
            diarization: false,
          })
        }
        lastError = new Error(msg)
        if (!isLast && (res.status === 404 || res.status === 429 || res.status === 503)) {
          console.warn(`[gemini-transcribe] Model "${model}" failed (${res.status}), falling back:`, msg)
          continue
        }
        throw lastError
      }

      const parts = data.candidates?.[0]?.content?.parts ?? []
      let languageCode: string | undefined
      let lastSpeaker: string | null = null
      const chunks: string[] = []

      for (const part of parts) {
        const text = (part.audioTranscription?.text ?? part.text ?? "").trim()
        if (!text) continue
        if (!languageCode && part.audioTranscription?.languageCode) {
          languageCode = part.audioTranscription.languageCode
        }
        const speakerRaw =
          part.audioTranscription?.speakerLabel ?? part.audioTranscription?.speakerId ?? null
        if (params.diarization && speakerRaw) {
          if (speakerRaw !== lastSpeaker) {
            chunks.push(`${chunks.length > 0 ? "\n" : ""}${formatSpeakerPrefix(speakerRaw)}: ${text}`)
            lastSpeaker = speakerRaw
          } else {
            chunks.push(text)
          }
        } else {
          chunks.push(text)
        }
      }

      const transcript = chunks
        .join(" ")
        .replace(/ \n/g, "\n")
        .replace(/\s+\n/g, "\n")
        .trim()

      return { transcript, modelUsed: model, languageCode }
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("Transcription failed")
      if (isLast) throw lastError
    } finally {
      clearTimeout(timeout)
    }
  }

  throw lastError ?? new Error("Transcription failed")
}
