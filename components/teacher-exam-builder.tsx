"use client"

import { Fragment, useCallback, useEffect, useState } from "react"
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  Edit2,
  Eye,
  ImagePlus,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  Volume2,
  X,
} from "lucide-react"
import { cefrLevels, type CefrLevel } from "@/lib/question-bank"
import {
  DEFAULT_ANTI_CHEAT_CONFIG,
  DEFAULT_TEACHER_SETTINGS,
  normalizeExamOrigin,
  roundPoints,
  type AntiCheatConfig,
  type ExamBlueprintImage,
  type ExamBlueprintRow,
  type ExamOrigin,
  type ExamQuestionSnapshot,
  type ExamStatus,
  type ExamSubmissionAnswer,
  type ProctorEvent,
  type TeacherSettings,
} from "@/lib/exam-types"
import { EXERCISE_TYPE_LABELS, type ExerciseType } from "@/lib/exercise-payloads"
import {
  TeacherAudioSourcePicker,
  type ListeningAudioDraft,
} from "@/components/teacher-audio-source-picker"

export type ExamTopicOption = {
  slug: string
  level: CefrLevel
  title: string
}

export type ExamStudentOption = {
  userId: string
  email: string
  name: string | null
  status?: "active" | "paused"
  tags?: string[]
}

type ExamListItem = {
  id: string
  code: string
  title: string
  description: string | null
  teacherNotes: string | null
  blueprint: ExamBlueprintRow[]
  questions: ExamQuestionSnapshot[]
  totalPoints: number
  durationMinutes: number
  opensAt: string | null
  closesAt: string | null
  passPercent: number
  promotionPercent: number
  antiCheatConfig: AntiCheatConfig
  status: ExamStatus
  assignedStudentIds: string[]
  assignedCount: number
  submissionCount: number
  createdAt: string
}

type SubmissionDetail = {
  id: string
  examId: string
  studentUserId: string
  studentEmail: string
  studentName: string | null
  status: string
  answers: Record<string, ExamSubmissionAnswer>
  earnedPoints: number
  totalPoints: number
  percentage: number
  gradeStatus: string
  proctorEvents: ProctorEvent[]
  violationsCount: number
  teacherFeedback: string | null
  startedAt: string
  submittedAt: string | null
}

type BankExerciseSummary = {
  id: string
  exerciseType: ExerciseType
  prompt: string
  word?: string | null
  difficulty?: string
}

const DEFAULT_LISTENING_DRAFT: ListeningAudioDraft = {
  audioSource: "upload",
  audioUrl: "",
  youtubeUrl: "",
  youtubeVideoId: "",
  maxPlays: 2,
  transcript: "",
}

function formatPts(value: number): string {
  const rounded = roundPoints(Number(value) || 0)
  return Number.isInteger(rounded) ? String(rounded) : String(rounded)
}

function compressImageToBase64(
  file: File,
  maxDimension = 1280,
): Promise<{ mimeType: string; dataBase64: string; name: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement("canvas")
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext("2d")
        if (!ctx) {
          reject(new Error("No se pudo procesar la imagen."))
          return
        }
        ctx.drawImage(img, 0, 0, w, h)
        const dataUrl = canvas.toDataURL("image/jpeg", 0.82)
        const dataBase64 = dataUrl.split(",")[1] ?? ""
        resolve({ mimeType: "image/jpeg", dataBase64, name: file.name })
      }
      img.onerror = () => reject(new Error("No se pudo leer la imagen."))
      img.src = String(reader.result ?? "")
    }
    reader.onerror = () => reject(new Error("Error leyendo el archivo."))
    reader.readAsDataURL(file)
  })
}

function sanitizeBlueprintForSave(rows: ExamBlueprintRow[]): ExamBlueprintRow[] {
  return rows.map((row) => ({
    ...row,
    mediaImages: row.mediaImages?.map((img) => ({
      mimeType: img.mimeType,
      name: img.name,
      uploadedUrl: img.uploadedUrl,
    })),
    listeningMeta: row.listeningMeta
      ? {
          ...row.listeningMeta,
          audioBase64: undefined,
        }
      : undefined,
  }))
}

function toLocalInputValue(iso: string | null): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fromLocalInputValue(val: string): string | null {
  if (!val.trim()) return null
  const d = new Date(val)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "Sin límite"
  return new Date(iso).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  })
}

export function TeacherExamBuilder({
  topics,
  students,
}: {
  topics: ExamTopicOption[]
  students: ExamStudentOption[]
}) {
  const [settings, setSettings] = useState<TeacherSettings>(DEFAULT_TEACHER_SETTINGS)
  const [savingSettings, setSavingSettings] = useState(false)
  const [examsList, setExamsList] = useState<ExamListItem[]>([])
  const [loadingExams, setLoadingExams] = useState(true)
  const [statusMsg, setStatusMsg] = useState<{ text: string; error?: boolean } | null>(null)

  // Builder state
  const [builderOpen, setBuilderOpen] = useState(false)
  const [editingExamId, setEditingExamId] = useState<string | null>(null)
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [teacherNotes, setTeacherNotes] = useState("")
  const [durationMinutes, setDurationMinutes] = useState(45)
  const [opensAtLocal, setOpensAtLocal] = useState("")
  const [closesAtLocal, setClosesAtLocal] = useState("")
  const [passPercent, setPassPercent] = useState(60)
  const [promotionPercent, setPromotionPercent] = useState(80)
  const [antiCheat, setAntiCheat] = useState<AntiCheatConfig>(DEFAULT_ANTI_CHEAT_CONFIG)
  const [assignedStudentIds, setAssignedStudentIds] = useState<string[]>([])

  const firstTopicFor = (lvl: CefrLevel) =>
    topics.find((t) => t.level === lvl)?.slug ?? topics[0]?.slug ?? "general-practice"

  const [blueprint, setBlueprint] = useState<ExamBlueprintRow[]>(() => [
    {
      id: "row_1",
      count: 3,
      level: "b1-preliminary",
      topicSlug: firstTopicFor("b1-preliminary"),
      exerciseType: "multiple_choice",
      origin: "ai_hydrogen",
      pointsPerExercise: 10,
    },
  ])
  const [questions, setQuestions] = useState<ExamQuestionSnapshot[]>([])
  const [generating, setGenerating] = useState(false)
  const [savingExam, setSavingExam] = useState(false)
  const [copiedCode, setCopiedCode] = useState<string | null>(null)
  const [bankCache, setBankCache] = useState<Record<string, BankExerciseSummary[]>>({})
  const [bankLoading, setBankLoading] = useState<Record<string, boolean>>({})
  const [expandedBankRows, setExpandedBankRows] = useState<Record<string, boolean>>({})
  const [expandedListeningRows, setExpandedListeningRows] = useState<Record<string, boolean>>({})
  const [uploadingRowImage, setUploadingRowImage] = useState<Record<string, boolean>>({})
  const [regeneratingMissing, setRegeneratingMissing] = useState(false)
  const [regeneratingItemId, setRegeneratingItemId] = useState<string | null>(null)

  // Submissions inspector modal
  const [inspectingExam, setInspectingExam] = useState<ExamListItem | null>(null)
  const [submissions, setSubmissions] = useState<SubmissionDetail[]>([])
  const [loadingSubs, setLoadingSubs] = useState(false)
  const [activeSub, setActiveSub] = useState<SubmissionDetail | null>(null)
  const [overrideDraft, setOverrideDraft] = useState<Record<string, string>>({})
  const [feedbackDraft, setFeedbackDraft] = useState("")
  const [savingGrade, setSavingGrade] = useState(false)

  const loadAll = useCallback(async () => {
    setLoadingExams(true)
    try {
      const [settingsRes, examsRes] = await Promise.all([
        fetch("/api/teacher/settings"),
        fetch("/api/teacher/exams"),
      ])
      if (settingsRes.ok) {
        const sData = await settingsRes.json()
        if (sData.settings) {
          setSettings(sData.settings)
          setPassPercent(sData.settings.defaultPassPercent)
          setPromotionPercent(sData.settings.defaultPromotionPercent)
        }
      }
      if (examsRes.ok) {
        const eData = await examsRes.json()
        setExamsList(eData.exams ?? [])
      }
    } finally {
      setLoadingExams(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const ensureBankLoaded = useCallback(
    async (level: CefrLevel, topicSlug: string) => {
      const key = `${level}::${topicSlug}`
      if (bankCache[key] || bankLoading[key]) return
      setBankLoading((prev) => ({ ...prev, [key]: true }))
      try {
        const res = await fetch(
          `/api/teacher/exercises?topicSlug=${encodeURIComponent(topicSlug)}&level=${encodeURIComponent(level)}`,
        )
        const data = await res.json().catch(() => ({}))
        if (res.ok && Array.isArray(data.exercises)) {
          setBankCache((prev) => ({
            ...prev,
            [key]: data.exercises.map((ex: BankExerciseSummary) => ({
              id: ex.id,
              exerciseType: ex.exerciseType,
              prompt: ex.prompt,
              word: ex.word,
              difficulty: ex.difficulty,
            })),
          }))
        } else {
          setBankCache((prev) => ({ ...prev, [key]: [] }))
        }
      } catch {
        setBankCache((prev) => ({ ...prev, [key]: [] }))
      } finally {
        setBankLoading((prev) => ({ ...prev, [key]: false }))
      }
    },
    [bankCache, bankLoading],
  )

  useEffect(() => {
    if (!builderOpen) return
    for (const row of blueprint) {
      const normOrigin = normalizeExamOrigin(row.origin)
      if (normOrigin === "bank" || normOrigin === "mixed") {
        void ensureBankLoaded(row.level, row.topicSlug)
      }
    }
  }, [builderOpen, blueprint, ensureBankLoaded])

  async function handleRowImageUpload(rowIdx: number, rowId: string, files: FileList | null, maxImages = 3) {
    if (!files || files.length === 0) return
    setUploadingRowImage((prev) => ({ ...prev, [rowId]: true }))
    try {
      const picked = Array.from(files).slice(0, maxImages)
      const nextImages: ExamBlueprintImage[] = []

      for (const file of picked) {
        const compressed = await compressImageToBase64(file)
        let uploadedUrl: string | undefined
        try {
          const fd = new FormData()
          fd.append("file", file)
          const upRes = await fetch("/api/teacher/assets/upload", { method: "POST", body: fd })
          const upData = await upRes.json().catch(() => ({}))
          if (upRes.ok && upData?.asset?.url) {
            uploadedUrl = String(upData.asset.url)
          }
        } catch {
          // Keep compressed base64 even if remote blob/asset upload fails
        }
        nextImages.push({
          mimeType: compressed.mimeType,
          dataBase64: compressed.dataBase64,
          name: compressed.name,
          uploadedUrl,
        })
      }

      setBlueprint((prev) =>
        prev.map((r, i) => {
          if (i !== rowIdx) return r
          const merged =
            maxImages === 1
              ? nextImages.slice(0, 1)
              : [...(r.mediaImages ?? []), ...nextImages].slice(0, maxImages)
          return {
            ...r,
            mediaImages: merged,
            speakingMode:
              r.exerciseType === "cambridge_speaking" ? "photo_discussion" : r.speakingMode,
          }
        }),
      )
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : "Error cargando la imagen.",
        error: true,
      })
    } finally {
      setUploadingRowImage((prev) => ({ ...prev, [rowId]: false }))
    }
  }

  async function saveSettingsDefaults() {
    setSavingSettings(true)
    setStatusMsg(null)
    try {
      const res = await fetch("/api/teacher/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(settings),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "No se pudieron guardar los umbrales.")
      setSettings(data.settings)
      setStatusMsg({
        text: `✓ Umbrales guardados: Aprobación ${data.settings.defaultPassPercent}% · Promoción ${data.settings.defaultPromotionPercent}%.`,
      })
    } catch (err) {
      setStatusMsg({ text: err instanceof Error ? err.message : "Error.", error: true })
    } finally {
      setSavingSettings(false)
    }
  }

  function resetBuilder() {
    setEditingExamId(null)
    setTitle("")
    setDescription("")
    setTeacherNotes("")
    setDurationMinutes(45)
    setOpensAtLocal("")
    setClosesAtLocal("")
    setPassPercent(settings.defaultPassPercent)
    setPromotionPercent(settings.defaultPromotionPercent)
    setAntiCheat(DEFAULT_ANTI_CHEAT_CONFIG)
    setAssignedStudentIds([])
    setBlueprint([
      {
        id: `row_${Date.now()}`,
        count: 3,
        level: "b1-preliminary",
        topicSlug: firstTopicFor("b1-preliminary"),
        exerciseType: "multiple_choice",
        origin: "ai_hydrogen",
        pointsPerExercise: 10,
      },
    ])
    setQuestions([])
  }

  function openEditExam(exam: ExamListItem) {
    setEditingExamId(exam.id)
    setTitle(exam.title)
    setDescription(exam.description ?? "")
    setTeacherNotes(exam.teacherNotes ?? "")
    setDurationMinutes(exam.durationMinutes)
    setOpensAtLocal(toLocalInputValue(exam.opensAt))
    setClosesAtLocal(toLocalInputValue(exam.closesAt))
    setPassPercent(exam.passPercent)
    setPromotionPercent(exam.promotionPercent)
    setAntiCheat(exam.antiCheatConfig ?? DEFAULT_ANTI_CHEAT_CONFIG)
    setAssignedStudentIds(exam.assignedStudentIds ?? [])
    setBlueprint(
      Array.isArray(exam.blueprint) && exam.blueprint.length > 0
        ? exam.blueprint.map((r) => ({ ...r, origin: normalizeExamOrigin(r.origin) }))
        : [],
    )
    setQuestions(Array.isArray(exam.questions) ? exam.questions : [])
    setBuilderOpen(true)
  }

  function buildExistingDedupeKeys(list: ExamQuestionSnapshot[]): string[] {
    return list
      .map((q) => {
        const payload = q.payload as Record<string, unknown> | null | undefined
        if (q.exerciseType === "word_scramble") {
          return String(
            (typeof payload?.targetSentence === "string" && payload.targetSentence) ||
              q.expectedAnswer ||
              q.prompt,
          )
        }
        if (q.exerciseType === "pronunciation") {
          return String(
            (typeof payload?.targetPhrase === "string" && payload.targetPhrase) ||
              q.expectedAnswer ||
              q.prompt,
          )
        }
        if (q.exerciseType === "flashcard") {
          return String(
            (typeof payload?.front === "string" && payload.front) || q.expectedAnswer || q.prompt,
          )
        }
        if (q.exerciseType === "match_pairs") {
          return String(q.expectedAnswer || q.prompt)
        }
        if (q.exerciseType === "cambridge_reading") {
          return String((typeof payload?.body === "string" && payload.body) || q.prompt)
        }
        if (q.exerciseType === "cambridge_writing") {
          return String((typeof payload?.stimulusBody === "string" && payload.stimulusBody) || q.prompt)
        }
        return q.prompt
      })
      .map((s) => s.trim())
      .filter(Boolean)
  }

  function countQuestionsForRow(row: ExamBlueprintRow, list: ExamQuestionSnapshot[]): number {
    const byId = list.filter((q) => q.blueprintRowId && q.blueprintRowId === row.id)
    if (byId.length > 0 || list.some((q) => Boolean(q.blueprintRowId))) {
      return byId.length
    }
    return list.filter(
      (q) =>
        q.level === row.level &&
        q.topicSlug === row.topicSlug &&
        q.exerciseType === row.exerciseType,
    ).length
  }

  async function generateExamQuestions() {
    if (blueprint.length === 0) return
    setGenerating(true)
    setStatusMsg(null)
    try {
      const res = await fetch("/api/teacher/exams/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          blueprint,
          teacherNotes: teacherNotes.trim() || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "No se pudieron generar los ejercicios.")
      const nextQuestions: ExamQuestionSnapshot[] = data.questions ?? []
      setQuestions(nextQuestions)
      const modelsLabel =
        Array.isArray(data.modelsUsed) && data.modelsUsed.length > 0
          ? ` [${data.modelsUsed.join(", ")}]`
          : ""
      const warnSuffix =
        Array.isArray(data.warnings) && data.warnings.length > 0
          ? ` ⚠ ${data.warnings.join(" · ")}`
          : ""
      const requested = blueprint.reduce((s, r) => s + (Number(r.count) || 0), 0)
      const gotCount = nextQuestions.length
      if (gotCount < requested) {
        const qaDiscarded = typeof data.qa?.rejected === "number" ? data.qa.rejected : 0
        setStatusMsg({
          text: `⚠ Se cargaron ${gotCount} de ${requested} ejercicios${
            qaDiscarded > 0 ? ` (QA Decision-2 descartó ${qaDiscarded})` : ""
          }. Usá el botón "Completar faltantes (+${requested - gotCount})" abajo.${modelsLabel}${warnSuffix}`,
        })
      } else {
        setStatusMsg({
          text: `✓ ${gotCount} ejercicios listos (${formatPts(data.totalPoints ?? 0)} pts totales)${modelsLabel}.${warnSuffix}`,
        })
      }
    } catch (err) {
      setStatusMsg({ text: err instanceof Error ? err.message : "Error generando examen.", error: true })
    } finally {
      setGenerating(false)
    }
  }

  async function regenerateMissingQuestions() {
    const requestedTotal = blueprint.reduce((s, r) => s + (Number(r.count) || 0), 0)
    const missingTotal = Math.max(0, requestedTotal - questions.length)
    if (missingTotal === 0) return

    const shortfalls = blueprint
      .map((row) => ({
        row,
        missing: Math.max(0, (Number(row.count) || 0) - countQuestionsForRow(row, questions)),
      }))
      .filter((s) => s.missing > 0)

    const fallbackRow =
      blueprint.find((r) => normalizeExamOrigin(r.origin) !== "bank") ?? blueprint[blueprint.length - 1]
    const shortfallBlueprint: ExamBlueprintRow[] =
      shortfalls.length > 0
        ? shortfalls.map((s) => ({
            ...s.row,
            count: s.missing,
            origin: normalizeExamOrigin(s.row.origin) === "bank" ? "ai_hydrogen" : s.row.origin,
          }))
        : fallbackRow
        ? [
            {
              ...fallbackRow,
              count: missingTotal,
              origin:
                normalizeExamOrigin(fallbackRow.origin) === "bank"
                  ? "ai_hydrogen"
                  : fallbackRow.origin,
            },
          ]
        : []

    if (shortfallBlueprint.length === 0) return
    setRegeneratingMissing(true)
    setStatusMsg(null)
    try {
      const res = await fetch("/api/teacher/exams/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          blueprint: shortfallBlueprint,
          teacherNotes: teacherNotes.trim() || undefined,
          existingPrompts: buildExistingDedupeKeys(questions),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "No se pudieron regenerar los faltantes.")
      const added: ExamQuestionSnapshot[] = data.questions ?? []
      const merged = [...questions, ...added].map((q, idx) => ({ ...q, orderIndex: idx }))
      setQuestions(merged)
      const totalPts = roundPoints(merged.reduce((s, q) => s + (Number(q.points) || 0), 0))
      const warnSuffix =
        Array.isArray(data.warnings) && data.warnings.length > 0
          ? ` ⚠ ${data.warnings.join(" · ")}`
          : ""
      setStatusMsg({
        text: `✓ Se agregaron +${added.length} ejercicios faltantes (${merged.length}/${requestedTotal} listos · ${formatPts(totalPts)} pts).${warnSuffix}`,
      })
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : "Error completando ejercicios faltantes.",
        error: true,
      })
    } finally {
      setRegeneratingMissing(false)
    }
  }

  async function regenerateSingleQuestion(qIdx: number) {
    const target = questions[qIdx]
    if (!target) return
    const matchedRow =
      blueprint.find((r) => target.blueprintRowId && r.id === target.blueprintRowId) ??
      blueprint.find(
        (r) =>
          r.level === target.level &&
          r.topicSlug === target.topicSlug &&
          r.exerciseType === target.exerciseType,
      ) ?? {
        id: target.blueprintRowId || `row_single_${Date.now()}`,
        count: 1,
        level: target.level,
        topicSlug: target.topicSlug,
        exerciseType: target.exerciseType,
        origin: "ai_hydrogen" as ExamOrigin,
        pointsPerExercise: target.points,
      }

    setRegeneratingItemId(target.id)
    setStatusMsg(null)
    try {
      const res = await fetch("/api/teacher/exams/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          blueprint: [{ ...matchedRow, count: 1 }],
          teacherNotes: teacherNotes.trim() || undefined,
          existingPrompts: buildExistingDedupeKeys(questions),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "No se pudo regenerar el ejercicio.")
      const replacement = (data.questions as ExamQuestionSnapshot[] | undefined)?.[0]
      if (!replacement) throw new Error("No se obtuvo ningún reemplazo.")
      setQuestions((prev) =>
        prev.map((item, idx) =>
          idx === qIdx
            ? { ...replacement, id: item.id, orderIndex: item.orderIndex, points: item.points }
            : item,
        ),
      )
      setStatusMsg({ text: `✓ Ejercicio #${qIdx + 1} regenerado.` })
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : "Error regenerando ejercicio.",
        error: true,
      })
    } finally {
      setRegeneratingItemId(null)
    }
  }

  async function saveExam(targetStatus: ExamStatus) {
    if (!title.trim()) {
      setStatusMsg({ text: "Escribí un título para el examen.", error: true })
      return
    }
    if (questions.length === 0) {
      setStatusMsg({ text: "Generá o cargá al menos 1 ejercicio antes de guardar.", error: true })
      return
    }
    setSavingExam(true)
    setStatusMsg(null)
    try {
      const payload = {
        title: title.trim(),
        description: description.trim() || null,
        teacherNotes: teacherNotes.trim() || null,
        blueprint: sanitizeBlueprintForSave(blueprint),
        questions,
        durationMinutes,
        opensAt: fromLocalInputValue(opensAtLocal),
        closesAt: fromLocalInputValue(closesAtLocal),
        passPercent,
        promotionPercent,
        antiCheatConfig: antiCheat,
        status: targetStatus,
        assignedStudentIds,
      }
      const res = await fetch(
        editingExamId ? `/api/teacher/exams/${editingExamId}` : "/api/teacher/exams",
        {
          method: editingExamId ? "PUT" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        },
      )
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "Error al guardar el examen.")
      setStatusMsg({
        text:
          targetStatus === "published"
            ? `✓ Examen "${data.exam?.title}" publicado (Código: ${data.exam?.code}).`
            : `✓ Borrador "${data.exam?.title}" guardado.`,
      })
      setBuilderOpen(false)
      resetBuilder()
      await loadAll()
    } catch (err) {
      setStatusMsg({ text: err instanceof Error ? err.message : "Error guardando.", error: true })
    } finally {
      setSavingExam(false)
    }
  }

  async function updateExamStatus(examId: string, nextStatus: ExamStatus) {
    try {
      const res = await fetch(`/api/teacher/exams/${examId}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      })
      if (res.ok) await loadAll()
    } catch {}
  }

  async function deleteExam(examId: string) {
    if (!confirm("¿Eliminar este examen y todas sus entregas?")) return
    const res = await fetch(`/api/teacher/exams/${examId}`, { method: "DELETE" })
    if (res.ok) {
      setStatusMsg({ text: "Examen eliminado." })
      await loadAll()
    }
  }

  async function openSubmissionsInspector(exam: ExamListItem) {
    setInspectingExam(exam)
    setActiveSub(null)
    setLoadingSubs(true)
    try {
      const res = await fetch(`/api/teacher/exams/${exam.id}`)
      const data = await res.json()
      if (res.ok) {
        setSubmissions(data.submissions ?? [])
      }
    } finally {
      setLoadingSubs(false)
    }
  }

  async function saveTeacherGradeOverride() {
    if (!inspectingExam || !activeSub) return
    setSavingGrade(true)
    try {
      const overrides: Record<string, number | null> = {}
      for (const [qId, val] of Object.entries(overrideDraft)) {
        overrides[qId] = val.trim() === "" ? null : Number(val)
      }
      const res = await fetch(
        `/api/teacher/exams/${inspectingExam.id}/submissions/${activeSub.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            teacherFeedback: feedbackDraft,
            overrides,
          }),
        },
      )
      const data = await res.json()
      if (res.ok && data.submission) {
        const updatedSub: SubmissionDetail = {
          ...activeSub,
          ...data.submission,
        }
        setActiveSub(updatedSub)
        setSubmissions((prev) => prev.map((s) => (s.id === updatedSub.id ? updatedSub : s)))
        setStatusMsg({ text: "✓ Calificación y devolución actualizadas." })
      }
    } finally {
      setSavingGrade(false)
    }
  }

  const blueprintTotalQuestions = blueprint.reduce((s, r) => s + (Number(r.count) || 0), 0)
  const blueprintTotalPoints = blueprint.reduce(
    (s, r) => s + (Number(r.count) || 0) * (Number(r.pointsPerExercise) || 0),
    0,
  )
  const generatedTotalPoints = questions.reduce((s, q) => s + (Number(q.points) || 0), 0)
  const totalMissing = Math.max(0, blueprintTotalQuestions - questions.length)

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <ClipboardList size={20} className="text-primary" /> Constructor de Exámenes Privados
          </h2>
          <p className="text-sm text-muted-foreground">
            Armá exámenes combinando niveles, topics, puntajes y horarios automáticos verificados por servidor.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            resetBuilder()
            setBuilderOpen((o) => !o)
          }}
          className="button-primary py-1.5 text-xs flex items-center gap-1.5"
        >
          <Plus size={14} /> {builderOpen ? "Cerrar constructor" : "Nuevo Examen"}
        </button>
      </div>

      {statusMsg && (
        <div
          className={`p-3 rounded border text-xs flex items-center justify-between ${
            statusMsg.error
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "border-primary/40 bg-primary/10 text-primary"
          }`}
        >
          <span>{statusMsg.text}</span>
          <button type="button" onClick={() => setStatusMsg(null)}>
            <X size={13} />
          </button>
        </div>
      )}

      {/* Teacher Default Grading Thresholds */}
      <div className="bg-card border border-border rounded-lg p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-semibold flex items-center gap-1.5 text-primary">
            <Settings size={14} /> Configuración de notas predeterminadas
          </span>
          <span className="text-[11px] text-muted-foreground">
            Cada docente define su porcentaje mínimo para aprobar y promocionar (editable también en cada examen).
          </span>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs">
            Nota de aprobación (%)
            <input
              type="number"
              min={10}
              max={99}
              value={settings.defaultPassPercent}
              onChange={(e) =>
                setSettings({ ...settings, defaultPassPercent: Number(e.target.value) })
              }
              className="input-field text-xs w-28 py-1 min-h-8"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            Nota de promoción (%)
            <input
              type="number"
              min={15}
              max={100}
              value={settings.defaultPromotionPercent}
              onChange={(e) =>
                setSettings({ ...settings, defaultPromotionPercent: Number(e.target.value) })
              }
              className="input-field text-xs w-28 py-1 min-h-8"
            />
          </label>
          <button
            type="button"
            disabled={savingSettings}
            onClick={() => void saveSettingsDefaults()}
            className="button-secondary py-1.5 px-3 text-xs min-h-8"
          >
            {savingSettings ? "Guardando…" : "Guardar umbrales"}
          </button>
        </div>
      </div>

      {/* Exam Builder Form */}
      {builderOpen && (
        <div className="border-2 border-primary/40 bg-card rounded-lg p-5 flex flex-col gap-5 shadow-sm">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h3 className="text-base font-semibold">
              {editingExamId ? "Editar Examen Privado" : "Nuevo Examen Privado"}
            </h3>
            <button type="button" onClick={() => setBuilderOpen(false)} className="icon-button">
              <X size={15} />
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-medium">
              Título del examen *
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej: Parcial B1 — Past Tenses + Reading Part 1"
                className="input-field text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              Descripción / Instrucciones para el alumno (opcional)
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ej: Sin diccionario. Tiempo máximo 45 min."
                className="input-field text-sm"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
            <label className="flex flex-col gap-1 text-xs font-medium">
              <span className="whitespace-nowrap truncate">Duración (min)</span>
              <input
                type="number"
                min={5}
                max={240}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="input-field text-xs h-10"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              <span className="whitespace-nowrap truncate">Apertura (servidor)</span>
              <input
                type="datetime-local"
                value={opensAtLocal}
                onChange={(e) => setOpensAtLocal(e.target.value)}
                className="input-field text-xs h-10"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              <span className="whitespace-nowrap truncate">Cierre (opcional)</span>
              <input
                type="datetime-local"
                value={closesAtLocal}
                onChange={(e) => setClosesAtLocal(e.target.value)}
                className="input-field text-xs h-10"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              <span className="whitespace-nowrap truncate">Aprobación (%)</span>
              <input
                type="number"
                min={10}
                max={99}
                value={passPercent}
                onChange={(e) => setPassPercent(Number(e.target.value))}
                className="input-field text-xs h-10"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              <span className="whitespace-nowrap truncate">Promoción (%)</span>
              <input
                type="number"
                min={15}
                max={100}
                value={promotionPercent}
                onChange={(e) => setPromotionPercent(Number(e.target.value))}
                className="input-field text-xs h-10"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-xs font-medium">
            Observaciones e indicaciones para la IA (opcional)
            <textarea
              rows={2}
              value={teacherNotes}
              onChange={(e) => setTeacherNotes(e.target.value)}
              placeholder="Ej: Estilo formal Cambridge, evitá vocabulario demasiado técnico, incluí conectores..."
              className="input-field text-xs py-2"
            />
          </label>

          {/* Editable Blueprint Table */}
          <div className="flex flex-col gap-3 border border-border rounded-md p-3.5 bg-secondary/15">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-primary">
                Tabla editable de composición ({blueprintTotalQuestions} ejercicios ·{" "}
                {formatPts(blueprintTotalPoints)} pts)
              </span>
              <button
                type="button"
                onClick={() =>
                  setBlueprint((prev) => [
                    ...prev,
                    {
                      id: `row_${Date.now()}`,
                      count: 2,
                      level: "b1-preliminary",
                      topicSlug: firstTopicFor("b1-preliminary"),
                      exerciseType: "multiple_choice",
                      origin: "ai_hydrogen",
                      pointsPerExercise: 10,
                    },
                  ])
                }
                className="button-secondary py-1 px-2.5 text-xs"
              >
                + Agregar fila
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border text-left text-[11px] text-muted-foreground">
                    <th className="py-1.5 pr-2">Cant.</th>
                    <th className="py-1.5 pr-2">Nivel</th>
                    <th className="py-1.5 pr-2">Topic</th>
                    <th className="py-1.5 pr-2">Formato</th>
                    <th className="py-1.5 pr-2">Origen</th>
                    <th className="py-1.5 pr-2">Pts c/u</th>
                    <th className="py-1.5 pr-2">Subtotal</th>
                    <th className="py-1.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {blueprint.map((row, idx) => {
                    const rowId = row.id || `row_${idx}`
                    const levelTopics = topics.filter((t) => t.level === row.level)
                    const normOrigin = normalizeExamOrigin(row.origin)
                    const usesBank = normOrigin === "bank" || normOrigin === "mixed"
                    const usesAi = normOrigin !== "bank"
                    const bankKey = `${row.level}::${row.topicSlug}`
                    const allTopicBank = bankCache[bankKey] ?? []
                    const matchingBank = allTopicBank.filter(
                      (ex) => ex.exerciseType === row.exerciseType,
                    )
                    const isLoadingBank = Boolean(bankLoading[bankKey])
                    const selectedBankIds = row.selectedBankIds ?? []
                    const isBankOpen =
                      expandedBankRows[rowId] ?? (normOrigin === "bank" ? true : false)
                    const isCambridgeMediaRow =
                      usesAi &&
                      (row.exerciseType === "cambridge_speaking" ||
                        row.exerciseType === "cambridge_reading" ||
                        row.exerciseType === "cambridge_writing" ||
                        row.exerciseType === "cambridge_listening")
                    const isListeningOpen = Boolean(expandedListeningRows[rowId])

                    return (
                      <Fragment key={rowId}>
                        <tr>
                          <td className="py-1.5 pr-2">
                            <input
                              type="number"
                              min={1}
                              max={15}
                              value={row.count}
                              onChange={(e) =>
                                setBlueprint((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, count: Number(e.target.value) } : r,
                                  ),
                                )
                              }
                              className="input-field text-xs w-14 py-1 min-h-8"
                            />
                          </td>
                          <td className="py-1.5 pr-2">
                            <select
                              value={row.level}
                              onChange={(e) => {
                                const nextLvl = e.target.value as CefrLevel
                                const firstSlug = firstTopicFor(nextLvl)
                                setBlueprint((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? {
                                          ...r,
                                          level: nextLvl,
                                          topicSlug: firstSlug,
                                          selectedBankIds: [],
                                        }
                                      : r,
                                  ),
                                )
                              }}
                              className="input-field text-xs py-1 min-h-8 w-36"
                            >
                              {cefrLevels.map((l) => (
                                <option key={l.id} value={l.id}>
                                  {l.code} {l.exam}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-1.5 pr-2">
                            <select
                              value={row.topicSlug}
                              onChange={(e) =>
                                setBlueprint((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, topicSlug: e.target.value, selectedBankIds: [] }
                                      : r,
                                  ),
                                )
                              }
                              className="input-field text-xs py-1 min-h-8 w-44"
                            >
                              {levelTopics.map((t) => (
                                <option key={t.slug} value={t.slug}>
                                  {t.title}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-1.5 pr-2">
                            <select
                              value={row.exerciseType}
                              onChange={(e) =>
                                setBlueprint((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? {
                                          ...r,
                                          exerciseType: e.target.value as ExerciseType,
                                          selectedBankIds: [],
                                        }
                                      : r,
                                  ),
                                )
                              }
                              className="input-field text-xs py-1 min-h-8 w-40"
                            >
                              <option value="multiple_choice">Opción múltiple</option>
                              <option value="open_response">Respuesta abierta</option>
                              <option value="match_pairs">Conectar pares</option>
                              <option value="word_scramble">Ordenar oración</option>
                              <option value="cambridge_reading">Cambridge Reading</option>
                              <option value="cambridge_listening">Cambridge Listening</option>
                              <option value="cambridge_writing">Cambridge Writing</option>
                              <option value="cambridge_speaking">Cambridge Speaking</option>
                            </select>
                          </td>
                          <td className="py-1.5 pr-2">
                            <select
                              value={normOrigin}
                              onChange={(e) =>
                                setBlueprint((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, origin: e.target.value as ExamOrigin } : r,
                                  ),
                                )
                              }
                              className="input-field text-xs py-1 min-h-8 w-36"
                            >
                              <option value="ai_hydrogen">IA · Gemini Helium</option>
                              <option value="ai_flash_lite">IA · Flash-Lite 3.5</option>
                              <option value="bank">Banco existente</option>
                              <option value="mixed">Mixto (Banco + IA)</option>
                            </select>
                          </td>
                          <td className="py-1.5 pr-2">
                            <input
                              type="number"
                              step="0.5"
                              min={0.5}
                              max={100}
                              value={row.pointsPerExercise}
                              onChange={(e) =>
                                setBlueprint((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? { ...r, pointsPerExercise: Number(e.target.value) }
                                      : r,
                                  ),
                                )
                              }
                              className="input-field text-xs w-16 py-1 min-h-8"
                            />
                          </td>
                          <td className="py-1.5 pr-2 font-mono font-semibold text-primary">
                            {formatPts((Number(row.count) || 0) * (Number(row.pointsPerExercise) || 0))}
                          </td>
                          <td className="py-1.5">
                            <button
                              type="button"
                              disabled={blueprint.length <= 1}
                              onClick={() =>
                                setBlueprint((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="icon-button size-7 text-destructive disabled:opacity-30"
                            >
                              <Trash2 size={12} />
                            </button>
                          </td>
                        </tr>

                        {/* Bank Exercise Picker Sub-Row */}
                        {usesBank && (
                          <tr className="bg-background/60">
                            <td colSpan={8} className="px-3 py-2">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-primary">
                                    Banco de ejercicios ({matchingBank.length} disponibles ·{" "}
                                    {selectedBankIds.length > 0
                                      ? `${selectedBankIds.length} elegidos`
                                      : "selección aleatoria"}
                                    )
                                  </span>
                                  {isLoadingBank && (
                                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                                      <Loader2 size={11} className="animate-spin" /> Cargando…
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  {selectedBankIds.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setBlueprint((prev) =>
                                          prev.map((r, i) =>
                                            i === idx ? { ...r, selectedBankIds: [] } : r,
                                          ),
                                        )
                                      }
                                      className="underline text-muted-foreground hover:text-foreground"
                                    >
                                      Limpiar (usar al azar)
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedBankRows((prev) => ({
                                        ...prev,
                                        [rowId]: !isBankOpen,
                                      }))
                                    }
                                    className="button-secondary py-0.5 px-2 text-[11px] inline-flex items-center gap-1"
                                  >
                                    {isBankOpen ? (
                                      <>
                                        <ChevronUp size={12} /> Ocultar lista
                                      </>
                                    ) : (
                                      <>
                                        <ChevronDown size={12} /> Elegir ejercicios del banco
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>

                              {isBankOpen && (
                                <div className="mt-2">
                                  {!isLoadingBank && matchingBank.length === 0 ? (
                                    <div className="border border-amber-500/40 bg-amber-50/70 text-amber-900 rounded p-2 text-[11px]">
                                      No hay ejercicios de{" "}
                                      <strong>
                                        {EXERCISE_TYPE_LABELS[row.exerciseType]?.shortEs ??
                                          row.exerciseType}
                                      </strong>{" "}
                                      en el banco para este topic. Cambiá el origen a IA o crealos primero en Exercise Bank.
                                    </div>
                                  ) : (
                                    <div className="max-h-44 overflow-y-auto flex flex-col gap-1 pr-1">
                                      {matchingBank.map((ex) => {
                                        const checked = selectedBankIds.includes(ex.id)
                                        return (
                                          <label
                                            key={ex.id}
                                            className={`flex items-start justify-between gap-2 p-1.5 rounded border text-[11px] cursor-pointer ${
                                              checked
                                                ? "border-primary/60 bg-primary/5"
                                                : "border-border/70 bg-card"
                                            }`}
                                          >
                                            <span className="flex items-start gap-2 min-w-0">
                                              <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={(e) => {
                                                  const nextSelected = e.target.checked
                                                    ? [...selectedBankIds, ex.id]
                                                    : selectedBankIds.filter((id) => id !== ex.id)
                                                  setBlueprint((prev) =>
                                                    prev.map((r, i) =>
                                                      i === idx
                                                        ? {
                                                            ...r,
                                                            selectedBankIds: nextSelected,
                                                            count:
                                                              normOrigin === "bank" &&
                                                              nextSelected.length > 0
                                                                ? Math.min(15, nextSelected.length)
                                                                : r.count,
                                                          }
                                                        : r,
                                                    ),
                                                  )
                                                }}
                                                className="accent-primary mt-0.5"
                                              />
                                              <span className="line-clamp-2">{ex.prompt}</span>
                                            </span>
                                            <span className="shrink-0 flex items-center gap-1">
                                              {ex.word && (
                                                <span className="tag text-[10px] font-mono">
                                                  {ex.word}
                                                </span>
                                              )}
                                              {ex.difficulty && (
                                                <span className="tag text-[10px]">
                                                  {ex.difficulty}
                                                </span>
                                              )}
                                            </span>
                                          </label>
                                        )
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}

                        {/* Cambridge Media / Speaking Photo / Listening Audio Sub-Row */}
                        {isCambridgeMediaRow && (
                          <tr className="bg-background/60">
                            <td colSpan={8} className="px-3 py-2">
                              {row.exerciseType === "cambridge_speaking" && (
                                <div className="flex flex-wrap items-center justify-between gap-3 text-[11px]">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-primary">
                                      Cambridge Speaking:
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setBlueprint((prev) =>
                                          prev.map((r, i) =>
                                            i === idx ? { ...r, speakingMode: "guided_choices" } : r,
                                          ),
                                        )
                                      }
                                      className={`px-2 py-0.5 rounded border text-[11px] ${
                                        (row.speakingMode ?? "guided_choices") === "guided_choices"
                                          ? "border-primary bg-primary/10 text-primary font-semibold"
                                          : "border-border bg-card text-muted-foreground"
                                      }`}
                                    >
                                      Part 1 · Opciones guiadas
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setBlueprint((prev) =>
                                          prev.map((r, i) =>
                                            i === idx ? { ...r, speakingMode: "photo_discussion" } : r,
                                          ),
                                        )
                                      }
                                      className={`px-2 py-0.5 rounded border text-[11px] ${
                                        row.speakingMode === "photo_discussion"
                                          ? "border-primary bg-primary/10 text-primary font-semibold"
                                          : "border-border bg-card text-muted-foreground"
                                      }`}
                                    >
                                      Part 2 · Foto + IA Live
                                    </button>
                                    <label className="button-secondary py-0.5 px-2 text-[11px] inline-flex items-center gap-1 cursor-pointer">
                                      {uploadingRowImage[rowId] ? (
                                        <Loader2 size={12} className="animate-spin" />
                                      ) : (
                                        <ImagePlus size={12} />
                                      )}
                                      {row.mediaImages?.length
                                        ? "Cambiar foto"
                                        : "Adjuntar foto para Speaking"}
                                      <input
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={(e) => {
                                          void handleRowImageUpload(idx, rowId, e.target.files, 1)
                                          e.target.value = ""
                                        }}
                                      />
                                    </label>
                                  </div>

                                  {row.mediaImages && row.mediaImages.length > 0 && (
                                    <div className="flex items-center gap-2">
                                      {row.mediaImages.map((img, imgIdx) => {
                                        const src =
                                          img.uploadedUrl ||
                                          (img.dataBase64
                                            ? `data:${img.mimeType};base64,${img.dataBase64}`
                                            : "")
                                        return (
                                          <div key={imgIdx} className="relative inline-block">
                                            {src ? (
                                              <img
                                                src={src}
                                                alt={img.name || "Speaking photo"}
                                                className="h-12 w-16 object-cover rounded border border-border"
                                              />
                                            ) : (
                                              <span className="tag text-[10px]">
                                                {img.name || "Foto adjunta"}
                                              </span>
                                            )}
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setBlueprint((prev) =>
                                                  prev.map((r, i) =>
                                                    i === idx
                                                      ? {
                                                          ...r,
                                                          mediaImages: (r.mediaImages ?? []).filter(
                                                            (_, j) => j !== imgIdx,
                                                          ),
                                                        }
                                                      : r,
                                                  ),
                                                )
                                              }
                                              className="absolute -top-1.5 -right-1.5 rounded-full bg-destructive text-white size-4 flex items-center justify-center text-[10px]"
                                              title="Quitar foto"
                                            >
                                              <X size={10} />
                                            </button>
                                          </div>
                                        )
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}

                              {(row.exerciseType === "cambridge_reading" ||
                                row.exerciseType === "cambridge_writing") && (
                                <div className="flex flex-wrap items-center justify-between gap-3 text-[11px]">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-primary">
                                      Captura de libro (opcional):
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setBlueprint((prev) =>
                                          prev.map((r, i) =>
                                            i === idx ? { ...r, captureMode: "digitize" } : r,
                                          ),
                                        )
                                      }
                                      className={`px-2 py-0.5 rounded border text-[11px] ${
                                        (row.captureMode ?? "digitize") === "digitize"
                                          ? "border-primary bg-primary/10 text-primary font-semibold"
                                          : "border-border bg-card text-muted-foreground"
                                      }`}
                                    >
                                      Digitalizar captura
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setBlueprint((prev) =>
                                          prev.map((r, i) =>
                                            i === idx ? { ...r, captureMode: "similar" } : r,
                                          ),
                                        )
                                      }
                                      className={`px-2 py-0.5 rounded border text-[11px] ${
                                        row.captureMode === "similar"
                                          ? "border-primary bg-primary/10 text-primary font-semibold"
                                          : "border-border bg-card text-muted-foreground"
                                      }`}
                                    >
                                      Generar similar
                                    </button>
                                    <label className="button-secondary py-0.5 px-2 text-[11px] inline-flex items-center gap-1 cursor-pointer">
                                      {uploadingRowImage[rowId] ? (
                                        <Loader2 size={12} className="animate-spin" />
                                      ) : (
                                        <ImagePlus size={12} />
                                      )}
                                      Adjuntar captura(s) ({row.mediaImages?.length ?? 0}/3)
                                      <input
                                        type="file"
                                        accept="image/*"
                                        multiple
                                        className="hidden"
                                        onChange={(e) => {
                                          void handleRowImageUpload(idx, rowId, e.target.files, 3)
                                          e.target.value = ""
                                        }}
                                      />
                                    </label>
                                  </div>

                                  {row.mediaImages && row.mediaImages.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-2">
                                      {row.mediaImages.map((img, imgIdx) => {
                                        const src =
                                          img.uploadedUrl ||
                                          (img.dataBase64
                                            ? `data:${img.mimeType};base64,${img.dataBase64}`
                                            : "")
                                        return (
                                          <div key={imgIdx} className="relative inline-block">
                                            {src ? (
                                              <img
                                                src={src}
                                                alt={img.name || `Captura ${imgIdx + 1}`}
                                                className="h-12 w-16 object-cover rounded border border-border"
                                              />
                                            ) : (
                                              <span className="tag text-[10px]">
                                                {img.name || `Captura ${imgIdx + 1}`}
                                              </span>
                                            )}
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setBlueprint((prev) =>
                                                  prev.map((r, i) =>
                                                    i === idx
                                                      ? {
                                                          ...r,
                                                          mediaImages: (r.mediaImages ?? []).filter(
                                                            (_, j) => j !== imgIdx,
                                                          ),
                                                        }
                                                      : r,
                                                  ),
                                                )
                                              }
                                              className="absolute -top-1.5 -right-1.5 rounded-full bg-destructive text-white size-4 flex items-center justify-center text-[10px]"
                                              title="Quitar captura"
                                            >
                                              <X size={10} />
                                            </button>
                                          </div>
                                        )
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}

                              {row.exerciseType === "cambridge_listening" && (
                                <div className="flex flex-col gap-2 text-[11px]">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <Volume2 size={13} className="text-primary" />
                                      <span className="font-semibold text-primary">
                                        Audio para Cambridge Listening
                                      </span>
                                      {(row.listeningMeta?.audioUrl ||
                                        row.listeningMeta?.youtubeUrl ||
                                        row.listeningMeta?.transcript) && (
                                        <span className="tag text-[10px] border-emerald-500/40 text-emerald-700 bg-emerald-50">
                                          ✓ Audio / script configurado
                                        </span>
                                      )}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedListeningRows((prev) => ({
                                          ...prev,
                                          [rowId]: !isListeningOpen,
                                        }))
                                      }
                                      className="button-secondary py-0.5 px-2 text-[11px] inline-flex items-center gap-1"
                                    >
                                      {isListeningOpen
                                        ? "Ocultar audio"
                                        : "Configurar audio / YouTube / script"}
                                    </button>
                                  </div>
                                  {isListeningOpen && (
                                    <TeacherAudioSourcePicker
                                      compact
                                      value={{
                                        ...DEFAULT_LISTENING_DRAFT,
                                        ...(row.listeningMeta ?? {}),
                                        audioUrl: row.listeningMeta?.audioUrl ?? "",
                                        youtubeUrl: row.listeningMeta?.youtubeUrl ?? "",
                                        youtubeVideoId: row.listeningMeta?.youtubeVideoId ?? "",
                                        maxPlays: row.listeningMeta?.maxPlays ?? 2,
                                        transcript: row.listeningMeta?.transcript ?? "",
                                      }}
                                      onChange={(nextDraft) =>
                                        setBlueprint((prev) =>
                                          prev.map((r, i) =>
                                            i === idx ? { ...r, listeningMeta: nextDraft } : r,
                                          ),
                                        )
                                      }
                                    />
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-muted-foreground">
                Los bloques IA usan el modelo elegido (<strong>Gemini Helium</strong> o{" "}
                <strong>Gemini 3.5 Flash-Lite</strong>) + QA Decision-2.
              </span>
              <button
                type="button"
                disabled={generating || blueprint.length === 0}
                onClick={() => void generateExamQuestions()}
                className="button-primary py-1.5 px-4 text-xs flex items-center gap-1.5"
              >
                <Sparkles size={14} />
                {generating
                  ? "Generando ejercicios…"
                  : `Generar / Cargar ${blueprintTotalQuestions} ejercicios`}
              </button>
            </div>
          </div>

          {/* Generated Questions Editable List */}
          {questions.length > 0 && (
            <div className="flex flex-col gap-2.5 border border-border rounded-md p-3.5 bg-background">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-primary">
                  Ejercicios incluidos ({questions.length}
                  {blueprintTotalQuestions > 0 ? `/${blueprintTotalQuestions}` : ""} ítems ·{" "}
                  {formatPts(generatedTotalPoints)} puntos totales)
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {totalMissing > 0 && (
                    <button
                      type="button"
                      disabled={regeneratingMissing || generating}
                      onClick={() => void regenerateMissingQuestions()}
                      className="button-primary py-1 px-2.5 text-xs inline-flex items-center gap-1.5"
                    >
                      <RefreshCw
                        size={12}
                        className={regeneratingMissing ? "animate-spin" : ""}
                      />
                      {regeneratingMissing
                        ? `Generando faltantes…`
                        : `Completar faltantes (+${totalMissing})`}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={generating || regeneratingMissing}
                    onClick={() => void generateExamQuestions()}
                    className="button-secondary py-1 px-2.5 text-xs inline-flex items-center gap-1.5"
                  >
                    <RefreshCw size={12} className={generating ? "animate-spin" : ""} />
                    Regenerar todo
                  </button>
                </div>
              </div>

              {totalMissing > 0 && (
                <div className="border border-amber-500/40 bg-amber-50/70 text-amber-950 rounded p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertTriangle size={14} className="shrink-0 text-amber-700" />
                    Faltan <strong>{totalMissing}</strong> de {blueprintTotalQuestions} ejercicios
                    solicitados (el decisor QA o una edición manual dejó {questions.length}).
                  </span>
                  <button
                    type="button"
                    disabled={regeneratingMissing || generating}
                    onClick={() => void regenerateMissingQuestions()}
                    className="button-secondary py-0.5 px-2.5 text-[11px] font-semibold"
                  >
                    {regeneratingMissing
                      ? "Completando…"
                      : `Regenerar ${totalMissing} faltantes`}
                  </button>
                </div>
              )}

              <div className="flex flex-col gap-2 max-h-72 overflow-y-auto pr-1">
                {questions.map((q, qIdx) => {
                  const isItemBusy = regeneratingItemId === q.id
                  return (
                    <div
                      key={q.id}
                      className="border border-border rounded p-2.5 flex flex-wrap items-center gap-2 text-xs bg-card"
                    >
                      <span className="font-mono font-bold text-muted-foreground">#{qIdx + 1}</span>
                      <span className="tag text-[10px]">
                        {EXERCISE_TYPE_LABELS[q.exerciseType]?.shortEs ?? q.exerciseType}
                      </span>
                      <input
                        type="text"
                        value={q.prompt}
                        onChange={(e) =>
                          setQuestions((prev) =>
                            prev.map((item, i) =>
                              i === qIdx ? { ...item, prompt: e.target.value } : item,
                            ),
                          )
                        }
                        className="input-field text-xs py-1 min-h-8 flex-1 min-w-48"
                      />
                      <label className="inline-flex items-center gap-1 text-[11px]">
                        Pts:
                        <input
                          type="number"
                          step="0.5"
                          min={0.5}
                          max={100}
                          value={q.points}
                          onChange={(e) =>
                            setQuestions((prev) =>
                              prev.map((item, i) =>
                                i === qIdx ? { ...item, points: Number(e.target.value) } : item,
                              ),
                            )
                          }
                          className="input-field text-xs w-16 py-1 min-h-8"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={isItemBusy || regeneratingMissing || generating}
                        onClick={() => void regenerateSingleQuestion(qIdx)}
                        className="icon-button size-7 text-primary disabled:opacity-40"
                        title="Regenerar este ejercicio"
                      >
                        <RefreshCw size={12} className={isItemBusy ? "animate-spin" : ""} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== qIdx))}
                        className="icon-button size-7 text-destructive"
                        title="Eliminar ejercicio"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Anti-Cheating & Student Assignment Grid */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="border border-border rounded-md p-3.5 flex flex-col gap-2">
              <span className="text-xs font-semibold flex items-center gap-1.5 text-primary">
                <ShieldAlert size={14} /> Seguridad Anti-Cheating del Examen
              </span>
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={antiCheat.fullscreen}
                  onChange={(e) => setAntiCheat({ ...antiCheat, fullscreen: e.target.checked })}
                  className="accent-primary"
                />
                Exigir pantalla completa obligatoria (bloquea contenido si sale)
              </label>
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={antiCheat.blockContextMenu}
                  onChange={(e) =>
                    setAntiCheat({ ...antiCheat, blockContextMenu: e.target.checked })
                  }
                  className="accent-primary"
                />
                Bloquear clic derecho / menú contextual
              </label>
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={antiCheat.blockCopyPaste}
                  onChange={(e) =>
                    setAntiCheat({ ...antiCheat, blockCopyPaste: e.target.checked })
                  }
                  className="accent-primary"
                />
                Bloquear selección de texto, copiar, pegar e impresión/PrintScreen
              </label>
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={antiCheat.detectTabSwitch}
                  onChange={(e) =>
                    setAntiCheat({ ...antiCheat, detectTabSwitch: e.target.checked })
                  }
                  className="accent-primary"
                />
                Detectar cambio de pestaña/ventana y registrar infracciones
              </label>
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={antiCheat.watermark}
                  onChange={(e) => setAntiCheat({ ...antiCheat, watermark: e.target.checked })}
                  className="accent-primary"
                />
                Marca de agua diagonal con email del alumno y código
              </label>
              <label className="flex items-center gap-2 text-xs pt-1">
                Auto-enviar examen al alcanzar infracciones:
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={antiCheat.maxViolations}
                  onChange={(e) =>
                    setAntiCheat({ ...antiCheat, maxViolations: Number(e.target.value) })
                  }
                  className="input-field text-xs w-16 py-1 min-h-8"
                />
              </label>
            </div>

            <div className="border border-border rounded-md p-3.5 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold flex items-center gap-1.5 text-primary">
                  <Users size={14} /> Asignar a alumnos ({assignedStudentIds.length}/{students.length})
                </span>
                <div className="flex gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setAssignedStudentIds(students.map((s) => s.userId))}
                    className="underline text-primary"
                  >
                    Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssignedStudentIds([])}
                    className="underline text-muted-foreground"
                  >
                    Ninguno
                  </button>
                </div>
              </div>
              {(() => {
                const groupMap = new Map<string, { label: string; userIds: string[] }>()
                for (const st of students) {
                  for (const rawTag of st.tags ?? []) {
                    const key = rawTag.toLowerCase()
                    const existing = groupMap.get(key)
                    if (existing) existing.userIds.push(st.userId)
                    else groupMap.set(key, { label: rawTag, userIds: [st.userId] })
                  }
                }
                const groups = Array.from(groupMap.values()).sort((a, b) =>
                  a.label.localeCompare(b.label),
                )
                if (groups.length === 0) return null
                return (
                  <div className="flex flex-wrap items-center gap-1.5 pb-1">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground mr-0.5">
                      Grupos:
                    </span>
                    {groups.map((grp) => {
                      const allSelected = grp.userIds.every((id) =>
                        assignedStudentIds.includes(id),
                      )
                      return (
                        <button
                          key={grp.label}
                          type="button"
                          onClick={() =>
                            setAssignedStudentIds((prev) => {
                              if (allSelected) {
                                return prev.filter((id) => !grp.userIds.includes(id))
                              }
                              return Array.from(new Set([...prev, ...grp.userIds]))
                            })
                          }
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                            allSelected
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-primary/35 bg-primary/10 text-primary hover:bg-primary/20"
                          }`}
                        >
                          {allSelected ? "✓ " : "+ "}
                          {grp.label} ({grp.userIds.length})
                        </button>
                      )
                    })}
                  </div>
                )
              })()}
              <div className="max-h-40 overflow-y-auto flex flex-col gap-1.5 pr-1">
                {students.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No hay alumnos registrados todavía.</p>
                ) : (
                  students.map((st) => {
                    const checked = assignedStudentIds.includes(st.userId)
                    return (
                      <label
                        key={st.userId}
                        className="flex items-center justify-between gap-2 text-xs p-1.5 rounded border border-border/70 bg-secondary/20 cursor-pointer"
                      >
                        <span className="inline-flex flex-wrap items-center gap-1.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setAssignedStudentIds((prev) =>
                                e.target.checked
                                  ? [...prev, st.userId]
                                  : prev.filter((id) => id !== st.userId),
                              )
                            }
                            className="accent-primary"
                          />
                          <span className="truncate font-medium">{st.name || st.email}</span>
                          {(st.tags ?? []).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full border border-primary/30 bg-primary/10 px-1.5 py-0 text-[9px] font-medium text-primary"
                            >
                              {tag}
                            </span>
                          ))}
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground truncate shrink-0">
                          {st.email}
                        </span>
                      </label>
                    )
                  })
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              disabled={savingExam}
              onClick={() => void saveExam("draft")}
              className="button-secondary text-xs"
            >
              Guardar borrador
            </button>
            <button
              type="button"
              disabled={savingExam}
              onClick={() => void saveExam("published")}
              className="button-primary text-xs"
            >
              {savingExam ? "Guardando…" : "Publicar examen privado"}
            </button>
          </div>
        </div>
      )}

      {/* Existing Exams List */}
      {loadingExams ? (
        <p className="text-sm text-muted-foreground py-6 text-center">Cargando exámenes…</p>
      ) : examsList.length === 0 ? (
        <div className="border border-dashed border-border bg-card/60 rounded-lg p-8 text-center text-sm text-muted-foreground">
          Aún no creaste ningún examen privado. Hacé clic en <strong>Nuevo Examen</strong> para armar el primero.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {examsList.map((exam) => (
            <div
              key={exam.id}
              className="border border-border rounded-lg bg-card p-4 flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-secondary border border-border">
                      {exam.code}
                    </span>
                    <span
                      className={`tag text-[10px] font-mono uppercase ${
                        exam.status === "published"
                          ? "text-primary border-primary/50"
                          : exam.status === "closed"
                          ? "text-amber-700 border-amber-500/40"
                          : ""
                      }`}
                    >
                      {exam.status}
                    </span>
                    <span className="tag text-[10px]">
                      <Lock size={10} className="mr-1" /> {exam.assignedCount} asignados
                    </span>
                    <span className="tag text-[10px]">
                      {exam.submissionCount} entregas
                    </span>
                  </div>
                  <h3 className="font-semibold text-base">{exam.title}</h3>
                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                    <span>{exam.questions?.length ?? 0} preguntas · {exam.totalPoints} pts</span>
                    <span>Duración: {exam.durationMinutes} min</span>
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock size={12} /> Abre: {formatDateTime(exam.opensAt)} · Cierra:{" "}
                      {formatDateTime(exam.closesAt)}
                    </span>
                    <span>
                      Aprob: {exam.passPercent}% · Promo: {exam.promotionPercent}%
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/exam/${exam.code}`
                      void navigator.clipboard?.writeText(url)
                      setCopiedCode(exam.code)
                      setTimeout(() => setCopiedCode(null), 2000)
                    }}
                    className="button-secondary py-1 px-2.5 text-xs flex items-center gap-1"
                  >
                    {copiedCode === exam.code ? <Check size={12} /> : <Copy size={12} />}
                    {copiedCode === exam.code ? "Copiado" : "Copiar link"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void openSubmissionsInspector(exam)}
                    className="button-secondary py-1 px-2.5 text-xs flex items-center gap-1 text-primary border-primary/40"
                  >
                    <Eye size={12} /> Entregas ({exam.submissionCount})
                  </button>
                  {exam.status !== "published" ? (
                    <button
                      type="button"
                      onClick={() => void updateExamStatus(exam.id, "published")}
                      className="button-secondary py-1 px-2.5 text-xs"
                    >
                      Publicar
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void updateExamStatus(exam.id, "closed")}
                      className="button-secondary py-1 px-2.5 text-xs"
                    >
                      Cerrar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditExam(exam)}
                    className="icon-button size-8"
                    title="Editar examen"
                  >
                    <Edit2 size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteExam(exam.id)}
                    className="icon-button size-8 text-destructive"
                    title="Eliminar examen"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Submissions & Proctor Inspector Modal */}
      {inspectingExam && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal-panel max-w-3xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-semibold">
                  Entregas: {inspectingExam.title} ({inspectingExam.code})
                </h3>
                <p className="text-xs text-muted-foreground">
                  Aprobación: {inspectingExam.passPercent}% · Promoción: {inspectingExam.promotionPercent}%
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectingExam(null)}
                className="icon-button"
              >
                <X size={16} />
              </button>
            </div>

            {loadingSubs ? (
              <p className="text-xs text-muted-foreground py-6 text-center">Cargando entregas…</p>
            ) : submissions.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                Todavía ningún alumno inició este examen.
              </p>
            ) : !activeSub ? (
              <div className="flex flex-col gap-2 mt-4">
                {submissions.map((sub) => (
                  <div
                    key={sub.id}
                    className="border border-border rounded p-3 flex flex-wrap items-center justify-between gap-3 text-xs bg-background"
                  >
                    <div>
                      <p className="font-semibold">{sub.studentName || sub.studentEmail}</p>
                      <p className="text-muted-foreground font-mono text-[11px]">{sub.studentEmail}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-primary">
                        {sub.earnedPoints}/{sub.totalPoints} ({sub.percentage}%)
                      </span>
                      <span
                        className={`tag text-[10px] uppercase ${
                          sub.gradeStatus === "promoted"
                            ? "text-primary border-primary/50"
                            : sub.gradeStatus === "passed"
                            ? "text-emerald-700 border-emerald-500/40"
                            : "text-destructive border-destructive/40"
                        }`}
                      >
                        {sub.gradeStatus === "promoted"
                          ? "Promocionado"
                          : sub.gradeStatus === "passed"
                          ? "Aprobado"
                          : "Desaprobado"}
                      </span>
                      {sub.violationsCount > 0 && (
                        <span className="tag text-[10px] text-amber-800 border-amber-500/50 bg-amber-50">
                          <AlertTriangle size={10} className="mr-1" />
                          {sub.violationsCount} alertas proctor
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSub(sub)
                          setFeedbackDraft(sub.teacherFeedback ?? "")
                          const draft: Record<string, string> = {}
                          for (const [qId, ans] of Object.entries(sub.answers ?? {})) {
                            draft[qId] =
                              typeof ans.teacherOverridePoints === "number"
                                ? String(ans.teacherOverridePoints)
                                : ""
                          }
                          setOverrideDraft(draft)
                        }}
                        className="button-secondary py-1 px-2.5 text-xs"
                      >
                        Revisar / Ajustar nota
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-col gap-4 mt-4">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setActiveSub(null)}
                    className="button-secondary py-1 px-2.5 text-xs"
                  >
                    ← Volver a entregas
                  </button>
                  <div className="flex items-center gap-2 text-xs">
                    <strong>{activeSub.studentName || activeSub.studentEmail}</strong>
                    <span className="font-mono text-primary font-bold">
                      {activeSub.earnedPoints}/{activeSub.totalPoints} ({activeSub.percentage}%)
                    </span>
                  </div>
                </div>

                {/* Proctor log */}
                {activeSub.proctorEvents?.length > 0 && (
                  <div className="border border-amber-500/40 bg-amber-50/50 rounded p-3 text-xs flex flex-col gap-1">
                    <strong className="text-amber-900">
                      Registro Anti-Cheating ({activeSub.violationsCount} infracciones):
                    </strong>
                    <div className="flex flex-wrap gap-1.5">
                      {activeSub.proctorEvents.map((ev, i) => (
                        <span key={i} className="tag text-[10px] font-mono">
                          {ev.type} ({new Date(ev.ts).toLocaleTimeString()})
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Answers + override */}
                <div className="flex flex-col gap-2">
                  {inspectingExam.questions.map((q, idx) => {
                    const ans = activeSub.answers?.[q.id]
                    return (
                      <div key={q.id} className="border border-border rounded p-3 text-xs flex flex-col gap-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold">
                            #{idx + 1}. {q.prompt}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono">
                              IA/Auto: {ans?.earnedPoints ?? 0}/{q.points} pts
                            </span>
                            <input
                              type="number"
                              step="0.5"
                              min={0}
                              max={q.points}
                              placeholder="Override"
                              value={overrideDraft[q.id] ?? ""}
                              onChange={(e) =>
                                setOverrideDraft((prev) => ({ ...prev, [q.id]: e.target.value }))
                              }
                              className="input-field text-xs w-20 py-0.5 min-h-7"
                            />
                          </div>
                        </div>
                        <p className="text-muted-foreground">
                          Respuesta alumno:{" "}
                          <span className="text-foreground">
                            {typeof ans?.selectedIndex === "number" && q.options[ans.selectedIndex]
                              ? q.options[ans.selectedIndex]
                              : ans?.textAnswer || JSON.stringify(ans?.subAnswers ?? "Sin responder")}
                          </span>
                        </p>
                      </div>
                    )
                  })}
                </div>

                <label className="flex flex-col gap-1 text-xs font-medium">
                  Devolución general del docente
                  <textarea
                    rows={2}
                    value={feedbackDraft}
                    onChange={(e) => setFeedbackDraft(e.target.value)}
                    placeholder="Comentarios para el alumno..."
                    className="input-field text-xs"
                  />
                </label>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={savingGrade}
                    onClick={() => void saveTeacherGradeOverride()}
                    className="button-primary py-1.5 px-4 text-xs flex items-center gap-1.5"
                  >
                    <CheckCircle2 size={14} />
                    {savingGrade ? "Guardando…" : "Guardar nota y devolución"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
