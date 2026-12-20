import { jsonError, requireAuthorizedAiUser } from "@/lib/api-auth"
import { createTranscribeLiveEphemeralToken } from "@/lib/live-server"

export async function POST(request: Request) {
  const auth = await requireAuthorizedAiUser()
  if (auth.errorResponse) return auth.errorResponse

  let body: {
    customVocabulary?: string[]
    languageCodes?: string[]
  } = {}
  try {
    body = (await request.json().catch(() => ({}))) ?? {}
  } catch {
    body = {}
  }

  try {
    const ephemeral = await createTranscribeLiveEphemeralToken({
      languageCodes: Array.isArray(body.languageCodes) ? body.languageCodes : ["en-US"],
      customVocabulary: Array.isArray(body.customVocabulary) ? body.customVocabulary : undefined,
    })

    return Response.json({
      token: ephemeral.token,
      model: ephemeral.model,
      wsBaseUrl: ephemeral.wsBaseUrl,
      expiresAt: ephemeral.expiresAt,
    })
  } catch (error) {
    console.error("[api/live/transcribe-token POST]", error)
    return jsonError(
      error instanceof Error ? error.message : "No se pudo iniciar la transcripción en vivo.",
      502,
    )
  }
}
