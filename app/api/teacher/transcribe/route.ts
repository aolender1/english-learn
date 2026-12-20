import { eq } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { uploadedAssets } from "@/lib/db/schema"
import { transcribeAudioBuffer } from "@/lib/gemini-transcribe"

export const maxDuration = 60

const MAX_AUDIO_BYTES = 15 * 1024 * 1024

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  try {
    const contentType = request.headers.get("content-type") ?? ""
    let dataBase64 = ""
    let mimeType = "audio/webm"
    let customVocabulary: string[] | undefined
    let diarization = true

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData()
      const file = form.get("file")
      if (!(file instanceof File)) {
        return jsonError("Se requiere un archivo de audio.", 400)
      }
      if (file.size > MAX_AUDIO_BYTES) {
        return jsonError("El archivo de audio supera el máximo de 15 MB para transcribir.", 400)
      }
      const arr = await file.arrayBuffer()
      dataBase64 = Buffer.from(arr).toString("base64")
      mimeType = file.type || "audio/webm"
      const diarRaw = form.get("diarization")
      if (diarRaw === "false") diarization = false
    } else {
      const body = (await request.json().catch(() => ({}))) as {
        dataBase64?: string
        mimeType?: string
        audioUrl?: string
        customVocabulary?: string[]
        diarization?: boolean
      }
      if (typeof body.diarization === "boolean") diarization = body.diarization
      if (Array.isArray(body.customVocabulary)) {
        customVocabulary = body.customVocabulary.map(String)
      }

      if (body.dataBase64 && body.mimeType) {
        dataBase64 = body.dataBase64
        mimeType = body.mimeType
      } else if (typeof body.audioUrl === "string" && body.audioUrl.trim()) {
        const url = body.audioUrl.trim()
        if (url.startsWith("/api/assets/")) {
          const assetId = url.replace("/api/assets/", "").split("?")[0]?.trim()
          if (!assetId) return jsonError("ID de asset inválido.", 400)
          const [asset] = await db
            .select()
            .from(uploadedAssets)
            .where(eq(uploadedAssets.id, assetId))
            .limit(1)
          if (!asset) return jsonError("Asset de audio no encontrado.", 404)
          mimeType = asset.mimeType || "audio/webm"
          if (asset.dataBase64) {
            dataBase64 = asset.dataBase64
          } else if (asset.url && asset.url.startsWith("https://")) {
            const fetched = await fetch(asset.url)
            if (!fetched.ok) return jsonError("No se pudo descargar el audio guardado.", 502)
            const arr = await fetched.arrayBuffer()
            if (arr.byteLength > MAX_AUDIO_BYTES) {
              return jsonError("El audio supera los 15 MB para transcribir.", 400)
            }
            dataBase64 = Buffer.from(arr).toString("base64")
          }
        } else if (url.startsWith("https://")) {
          const fetched = await fetch(url)
          if (!fetched.ok) return jsonError("No se pudo descargar el audio.", 502)
          const arr = await fetched.arrayBuffer()
          if (arr.byteLength > MAX_AUDIO_BYTES) {
            return jsonError("El audio supera los 15 MB para transcribir.", 400)
          }
          dataBase64 = Buffer.from(arr).toString("base64")
          mimeType = fetched.headers.get("content-type") || "audio/mpeg"
        } else {
          return jsonError("Fuente de audio no válida para transcripción.", 400)
        }
      } else {
        return jsonError("Enviá un archivo de audio o audioUrl.", 400)
      }
    }

    if (!dataBase64) {
      return jsonError("No se pudo leer el contenido del audio.", 400)
    }

    const result = await transcribeAudioBuffer({
      dataBase64,
      mimeType,
      languageCodes: ["en-US"],
      customVocabulary,
      diarization,
    })

    return Response.json({
      success: true,
      transcript: result.transcript,
      modelUsed: result.modelUsed,
      languageCode: result.languageCode,
    })
  } catch (error) {
    console.error("[api/teacher/transcribe POST]", error)
    return jsonError(
      error instanceof Error ? error.message : "No se pudo transcribir el audio.",
      500,
    )
  }
}
