import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { uploadedAssets } from "@/lib/db/schema"

export const ALLOWED_IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp"] as const
export const ALLOWED_AUDIO_MIMES = [
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/x-m4a",
] as const

export const NEON_FALLBACK_MAX_BYTES = Math.floor(3.5 * 1024 * 1024)

export type UploadedAssetInfo = {
  id: string
  url: string
  fileName: string
  mimeType: string
  sizeBytes: number
  storageProvider: "vercel_blob" | "neon_db"
}

export function isAllowedAssetMime(mimeType: string): boolean {
  const clean = mimeType.toLowerCase().split(";")[0].trim()
  return (
    (ALLOWED_IMAGE_MIMES as readonly string[]).includes(clean) ||
    (ALLOWED_AUDIO_MIMES as readonly string[]).includes(clean)
  )
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 80)
  return cleaned || "asset.bin"
}

export async function uploadTeacherAsset(params: {
  buffer: Buffer
  fileName: string
  mimeType: string
  uploadedBy: string
}): Promise<UploadedAssetInfo> {
  const cleanMime = params.mimeType.toLowerCase().split(";")[0].trim()
  if (!isAllowedAssetMime(cleanMime)) {
    throw new Error(`Tipo de archivo no permitido (${cleanMime}).`)
  }
  if (params.buffer.length === 0) {
    throw new Error("El archivo está vacío.")
  }

  const safeName = sanitizeFileName(params.fileName)
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN?.trim()

  if (blobToken) {
    const pathname = `wordshift/${Date.now()}-${safeName}`
    const blobRes = await fetch(`https://blob.vercel-storage.com/${encodeURIComponent(pathname).replace(/%2F/g, "/")}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${blobToken}`,
        "x-api-version": "7",
        "x-add-random-suffix": "1",
        "Content-Type": cleanMime,
      },
      body: new Uint8Array(params.buffer),
    })

    const blobData = (await blobRes.json().catch(() => ({}))) as {
      url?: string
      error?: { message?: string }
    }
    if (!blobRes.ok || !blobData.url) {
      throw new Error(
        blobData.error?.message || `Vercel Blob upload failed (${blobRes.status}).`,
      )
    }

    const [inserted] = await db
      .insert(uploadedAssets)
      .values({
        uploadedBy: params.uploadedBy,
        fileName: safeName,
        mimeType: cleanMime,
        sizeBytes: params.buffer.length,
        storageProvider: "vercel_blob",
        url: blobData.url,
        dataBase64: null,
      })
      .returning()

    return {
      id: inserted.id,
      url: inserted.url,
      fileName: inserted.fileName,
      mimeType: inserted.mimeType,
      sizeBytes: inserted.sizeBytes,
      storageProvider: "vercel_blob",
    }
  }

  if (params.buffer.length > NEON_FALLBACK_MAX_BYTES) {
    throw new Error(
      "El archivo supera 3.5 MB para almacenamiento directo en Neon DB. Configurá BLOB_READ_WRITE_TOKEN (Vercel Blob gratuito) o comprimí el archivo.",
    )
  }

  const [inserted] = await db
    .insert(uploadedAssets)
    .values({
      uploadedBy: params.uploadedBy,
      fileName: safeName,
      mimeType: cleanMime,
      sizeBytes: params.buffer.length,
      storageProvider: "neon_db",
      url: "",
      dataBase64: params.buffer.toString("base64"),
    })
    .returning()

  const localUrl = `/api/assets/${inserted.id}`
  await db
    .update(uploadedAssets)
    .set({ url: localUrl })
    .where(eq(uploadedAssets.id, inserted.id))

  return {
    id: inserted.id,
    url: localUrl,
    fileName: inserted.fileName,
    mimeType: inserted.mimeType,
    sizeBytes: inserted.sizeBytes,
    storageProvider: "neon_db",
  }
}
