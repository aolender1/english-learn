"use client"

import { useState } from "react"
import { ImageIcon, Loader2, Trash2, Upload } from "lucide-react"

type TopicDiagramFieldProps = {
  imageUrl: string
  imageCaption: string
  onChangeImageUrl: (url: string) => void
  onChangeImageCaption: (caption: string) => void
  helperText?: string
}

type UploadInfo = {
  format: string
  width: number
  height: number
  sizeBytes: number
  storageProvider: string
}

const MAX_RAW_BYTES = 15 * 1024 * 1024
const MAX_WIDTH = 1400
const MAX_HEIGHT = 1000

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB"
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${Math.round(kb)} KB`
  return `${(kb / 1024).toFixed(1)} MB`
}

function stripExtension(name: string): string {
  const cleaned = name.trim().replace(/\.[^/.]+$/, "")
  return cleaned || "diagrama"
}

async function optimizeDiagramImage(file: File): Promise<{
  file: File
  width: number
  height: number
  sizeBytes: number
  format: string
}> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Seleccioná un archivo de imagen válido (PNG, JPG o WebP).")
  }
  if (file.size > MAX_RAW_BYTES) {
    throw new Error("La imagen original supera los 15 MB.")
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error("No se pudo leer la imagen seleccionada."))
      el.src = objectUrl
    })

    const naturalW = img.naturalWidth || img.width
    const naturalH = img.naturalHeight || img.height
    if (!naturalW || !naturalH) {
      throw new Error("La imagen no tiene dimensiones válidas.")
    }

    const scale = Math.min(1, MAX_WIDTH / naturalW, MAX_HEIGHT / naturalH)
    const targetW = Math.max(1, Math.round(naturalW * scale))
    const targetH = Math.max(1, Math.round(naturalH * scale))

    const canvas = document.createElement("canvas")
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext("2d")
    if (!ctx) {
      throw new Error("Tu navegador no pudo optimizar la imagen.")
    }
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"
    ctx.drawImage(img, 0, 0, targetW, targetH)

    let blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((result) => resolve(result), "image/webp", 0.85),
    )
    let mimeType = "image/webp"
    let ext = "webp"
    let format = "WebP"

    if (!blob || blob.type !== "image/webp") {
      // Fallback for browsers without WebP canvas encoding: paint white background so transparent PNGs stay readable
      const fallbackCanvas = document.createElement("canvas")
      fallbackCanvas.width = targetW
      fallbackCanvas.height = targetH
      const fCtx = fallbackCanvas.getContext("2d")
      if (fCtx) {
        fCtx.fillStyle = "#ffffff"
        fCtx.fillRect(0, 0, targetW, targetH)
        fCtx.imageSmoothingEnabled = true
        fCtx.imageSmoothingQuality = "high"
        fCtx.drawImage(img, 0, 0, targetW, targetH)
      }
      blob = await new Promise<Blob | null>((resolve) =>
        (fCtx ? fallbackCanvas : canvas).toBlob((result) => resolve(result), "image/jpeg", 0.86),
      )
      mimeType = "image/jpeg"
      ext = "jpg"
      format = "JPEG"
    }

    if (!blob) {
      throw new Error("No se pudo generar la versión optimizada de la imagen.")
    }

    const optimizedFile = new File([blob], `${stripExtension(file.name)}.${ext}`, {
      type: mimeType,
    })
    return {
      file: optimizedFile,
      width: targetW,
      height: targetH,
      sizeBytes: optimizedFile.size,
      format,
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export function TopicDiagramField({
  imageUrl,
  imageCaption,
  onChangeImageUrl,
  onChangeImageCaption,
  helperText = "Se mostrará directamente debajo de Key Grammar Structures, antes de los Natural Examples.",
}: TopicDiagramFieldProps) {
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [uploadInfo, setUploadInfo] = useState<UploadInfo | null>(null)

  async function handleUploadFile(file: File) {
    setError(null)
    setUploading(true)
    try {
      const optimized = await optimizeDiagramImage(file)
      const formData = new FormData()
      formData.append("file", optimized.file)

      const res = await fetch("/api/teacher/assets/upload", {
        method: "POST",
        body: formData,
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        asset?: {
          url?: string
          sizeBytes?: number
          storageProvider?: string
        }
      }
      if (!res.ok || !data.asset?.url) {
        throw new Error(data.error ?? "No se pudo subir la imagen al bucket.")
      }

      onChangeImageUrl(data.asset.url)
      setUploadInfo({
        format: optimized.format,
        width: optimized.width,
        height: optimized.height,
        sizeBytes: data.asset.sizeBytes ?? optimized.sizeBytes,
        storageProvider:
          data.asset.storageProvider === "vercel_blob" ? "Vercel Blob" : "Neon DB",
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al procesar o subir la imagen.")
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 border border-border p-4 rounded-lg bg-secondary/20">
      <div className="flex flex-col gap-1">
        <span className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
          <ImageIcon size={14} /> Imagen o Diagrama Explicativo de la Estructura (Opcional)
        </span>
        <span className="text-[11px] text-muted-foreground">{helperText}</span>
      </div>

      {/* Optimized upload dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          const file = e.dataTransfer.files?.[0]
          if (file) void handleUploadFile(file)
        }}
        onPaste={(e) => {
          const items = Array.from(e.clipboardData?.items ?? [])
          const imageItem = items.find((it) => it.type.startsWith("image/"))
          const file = imageItem?.getAsFile()
          if (file) {
            e.preventDefault()
            void handleUploadFile(file)
          }
        }}
        tabIndex={0}
        className={`flex flex-wrap items-center justify-between gap-3 rounded-md border-2 border-dashed p-3.5 transition-colors outline-none focus:border-primary ${
          dragging ? "border-primary bg-primary/10" : "border-border bg-card/70"
        }`}
      >
        <div className="flex items-start gap-2.5 text-xs text-muted-foreground min-w-0">
          {uploading ? (
            <Loader2 size={16} className="text-primary shrink-0 mt-0.5 animate-spin" />
          ) : (
            <Upload size={16} className="text-primary shrink-0 mt-0.5" />
          )}
          <div className="flex flex-col gap-0.5">
            <span className="text-foreground font-medium">
              {uploading
                ? "Optimizando y subiendo imagen…"
                : "Arrastrá una imagen, pegá con Ctrl+V o elegí un archivo"}
            </span>
            <span className="text-[11px]">
              Se optimiza automáticamente a WebP (máx. 1400×1000 px) y se sube al bucket.
            </span>
          </div>
        </div>
        <label
          className={`button-secondary py-1.5 px-3 text-xs min-h-9 cursor-pointer inline-flex items-center gap-1.5 shrink-0 ${
            uploading ? "opacity-50 pointer-events-none" : ""
          }`}
        >
          <Upload size={13} /> {uploading ? "Subiendo…" : "Subir imagen"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) {
                void handleUploadFile(file)
                e.target.value = ""
              }
            }}
          />
        </label>
      </div>

      {error && (
        <p className="text-xs text-destructive font-medium" role="alert">
          {error}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-muted-foreground font-semibold">
            URL de la imagen (o subí un archivo arriba)
          </label>
          <input
            type="text"
            inputMode="url"
            value={imageUrl}
            onChange={(e) => {
              onChangeImageUrl(e.target.value)
              setUploadInfo(null)
              setError(null)
            }}
            className="input-field text-xs"
            placeholder="https://ejemplo.com/diagrama-estructura.png"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-muted-foreground font-semibold">
            Pie de foto / Descripción
          </label>
          <input
            type="text"
            value={imageCaption}
            onChange={(e) => onChangeImageCaption(e.target.value)}
            className="input-field text-xs"
            placeholder="Diagrama de uso de los tiempos verbales..."
          />
        </div>
      </div>

      {imageUrl.trim() && (
        <div className="mt-1 p-3 bg-card border border-border rounded flex flex-col items-center gap-2">
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-muted-foreground">Vista previa de la imagen:</span>
              {uploadInfo && (
                <span className="inline-flex items-center rounded border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-medium text-primary">
                  {uploadInfo.format} · {uploadInfo.width}×{uploadInfo.height} ·{" "}
                  {formatBytes(uploadInfo.sizeBytes)} · {uploadInfo.storageProvider}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                onChangeImageUrl("")
                setUploadInfo(null)
                setError(null)
              }}
              className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground hover:border-destructive/40 hover:text-destructive transition-colors"
            >
              <Trash2 size={12} /> Quitar imagen
            </button>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl.trim()}
            alt={imageCaption || "Structure Diagram Preview"}
            className="max-h-48 rounded object-contain border border-border shadow-sm bg-secondary/10"
            onError={(e) => {
              ;(e.target as HTMLElement).style.display = "none"
            }}
            onLoad={(e) => {
              ;(e.target as HTMLElement).style.display = ""
            }}
          />
        </div>
      )}
    </div>
  )
}
