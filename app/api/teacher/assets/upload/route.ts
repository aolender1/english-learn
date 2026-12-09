import { getSessionUser, jsonError } from "@/lib/api-auth"
import { isAllowedAssetMime, uploadTeacherAsset } from "@/lib/asset-storage"

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  const contentType = request.headers.get("content-type") ?? ""

  try {
    let buffer: Buffer
    let fileName = "upload.bin"
    let mimeType = "application/octet-stream"

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData()
      const file = formData.get("file")
      if (!file || typeof file === "string") {
        return jsonError("No file provided in form data.", 400)
      }
      fileName = file.name || "upload.bin"
      mimeType = file.type || "application/octet-stream"
      buffer = Buffer.from(await file.arrayBuffer())
    } else {
      const body = (await request.json().catch(() => null)) as {
        fileName?: string
        mimeType?: string
        dataBase64?: string
      } | null
      if (!body || typeof body.dataBase64 !== "string" || !body.mimeType) {
        return jsonError("Invalid upload payload.", 400)
      }
      fileName = body.fileName || "upload.bin"
      mimeType = body.mimeType
      const cleanedB64 = body.dataBase64.replace(/^data:[^;]+;base64,/, "").trim()
      buffer = Buffer.from(cleanedB64, "base64")
    }

    if (!isAllowedAssetMime(mimeType)) {
      return jsonError(
        `Formato no admitido (${mimeType}). Usá PNG/JPG/WebP o MP3/WAV/M4A/OGG/WebM.`,
        400,
      )
    }

    const asset = await uploadTeacherAsset({
      buffer,
      fileName,
      mimeType,
      uploadedBy: user.id,
    })

    return Response.json({ asset })
  } catch (error) {
    console.error("[api/teacher/assets/upload POST]", error)
    return jsonError(
      error instanceof Error ? error.message : "Failed to upload asset.",
      500,
    )
  }
}
