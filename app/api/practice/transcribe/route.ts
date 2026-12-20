import { jsonError, requireAuthorizedAiUser } from "@/lib/api-auth"
import { transcribeAudioBuffer } from "@/lib/gemini-transcribe"

export const maxDuration = 30

const MAX_BASE64_LENGTH = 5_500_000

export async function POST(request: Request) {
  const auth = await requireAuthorizedAiUser()
  if (auth.errorResponse) return auth.errorResponse

  let body: {
    dataBase64?: string
    mimeType?: string
    customVocabulary?: string[]
    languageCodes?: string[]
  }
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  const dataBase64 = typeof body.dataBase64 === "string" ? body.dataBase64.trim() : ""
  const mimeType = typeof body.mimeType === "string" ? body.mimeType.trim() : "audio/webm"
  if (!dataBase64) {
    return jsonError("Falta el audio para transcribir.", 400)
  }
  if (dataBase64.length > MAX_BASE64_LENGTH) {
    return jsonError("El audio es demasiado largo para esta práctica.", 413)
  }

  try {
    const result = await transcribeAudioBuffer({
      dataBase64,
      mimeType,
      languageCodes: Array.isArray(body.languageCodes) ? body.languageCodes : ["en-US"],
      customVocabulary: Array.isArray(body.customVocabulary) ? body.customVocabulary : undefined,
      diarization: false,
    })

    return Response.json({
      success: true,
      transcript: result.transcript,
      modelUsed: result.modelUsed,
    })
  } catch (error) {
    console.error("[api/practice/transcribe POST]", error)
    return jsonError(
      error instanceof Error ? error.message : "No se pudo transcribir el audio.",
      502,
    )
  }
}
