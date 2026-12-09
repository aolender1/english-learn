import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { uploadedAssets } from "@/lib/db/schema"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(
  request: Request,
  props: { params: Promise<{ assetId: string }> },
) {
  const { assetId } = await props.params
  if (!assetId || !UUID_REGEX.test(assetId)) {
    return new Response("Invalid asset ID", { status: 400 })
  }

  const [asset] = await db
    .select()
    .from(uploadedAssets)
    .where(eq(uploadedAssets.id, assetId))
    .limit(1)

  if (!asset) {
    return new Response("Asset not found", { status: 404 })
  }

  if (asset.storageProvider === "vercel_blob" && asset.url.startsWith("http")) {
    return Response.redirect(asset.url, 302)
  }

  if (!asset.dataBase64) {
    return new Response("Asset content missing", { status: 404 })
  }

  const buffer = Buffer.from(asset.dataBase64, "base64")
  const totalLength = buffer.length
  const rangeHeader = request.headers.get("range")

  if (rangeHeader && rangeHeader.startsWith("bytes=")) {
    const [rawStart, rawEnd] = rangeHeader.replace("bytes=", "").split("-")
    const start = rawStart ? Number.parseInt(rawStart, 10) : 0
    const end = rawEnd ? Math.min(totalLength - 1, Number.parseInt(rawEnd, 10)) : totalLength - 1

    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= totalLength) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${totalLength}` },
      })
    }

    const chunk = buffer.subarray(start, end + 1)
    return new Response(new Uint8Array(chunk), {
      status: 206,
      headers: {
        "Content-Type": asset.mimeType,
        "Content-Length": String(chunk.length),
        "Content-Range": `bytes ${start}-${end}/${totalLength}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    })
  }

  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": asset.mimeType,
      "Content-Length": String(totalLength),
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  })
}
