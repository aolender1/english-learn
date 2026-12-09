import type { CefrLevel } from "./question-bank"
import type { ExercisePayload, ExerciseType } from "./exercise-payloads"

export type TeacherSettings = {
  defaultPassPercent: number
  defaultPromotionPercent: number
}

export const DEFAULT_TEACHER_SETTINGS: TeacherSettings = {
  defaultPassPercent: 60,
  defaultPromotionPercent: 80,
}

export function normalizeTeacherSettings(raw: unknown): TeacherSettings {
  const rec = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const passRaw =
    typeof rec.defaultPassPercent === "number" && Number.isFinite(rec.defaultPassPercent)
      ? Math.round(rec.defaultPassPercent)
      : DEFAULT_TEACHER_SETTINGS.defaultPassPercent
  const passPercent = Math.min(99, Math.max(10, passRaw))
  const promoRaw =
    typeof rec.defaultPromotionPercent === "number" && Number.isFinite(rec.defaultPromotionPercent)
      ? Math.round(rec.defaultPromotionPercent)
      : DEFAULT_TEACHER_SETTINGS.defaultPromotionPercent
  const promotionPercent = Math.min(100, Math.max(passPercent + 1, promoRaw))
  return {
    defaultPassPercent: passPercent,
    defaultPromotionPercent: promotionPercent,
  }
}

export type ExamOrigin = "ai_hydrogen" | "ai_flash_lite" | "bank" | "mixed" | "ai"

export function normalizeExamOrigin(raw: unknown): Exclude<ExamOrigin, "ai"> {
  if (raw === "ai_flash_lite") return "ai_flash_lite"
  if (raw === "bank") return "bank"
  if (raw === "mixed") return "mixed"
  return "ai_hydrogen"
}

export function roundPoints(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(value * 10) / 10
}

export type ExamBlueprintImage = {
  mimeType: string
  dataBase64?: string
  name?: string
  uploadedUrl?: string
}

export type ExamBlueprintListeningMeta = {
  audioSource: "upload" | "recording" | "youtube"
  audioUrl?: string
  youtubeUrl?: string
  youtubeVideoId?: string
  startSec?: number
  endSec?: number
  maxPlays?: number
  transcript?: string
  audioBase64?: { mimeType: string; dataBase64: string }
  localFileName?: string
}

export type ExamBlueprintRow = {
  id: string
  count: number
  level: CefrLevel
  topicSlug: string
  exerciseType: ExerciseType
  origin: ExamOrigin
  pointsPerExercise: number
  selectedBankIds?: string[]
  speakingMode?: "guided_choices" | "photo_discussion"
  captureMode?: "digitize" | "similar"
  mediaImages?: ExamBlueprintImage[]
  listeningMeta?: ExamBlueprintListeningMeta
}

export type ExamQuestionSnapshot = {
  id: string
  blueprintRowId?: string
  orderIndex: number
  points: number
  exerciseType: ExerciseType
  level: CefrLevel
  topicSlug: string
  prompt: string
  options: string[]
  correctAnswerIndex: number
  expectedAnswer?: string | null
  acceptableAnswers?: string[] | null
  hint?: string | null
  payload?: ExercisePayload | null
  explanation: string
  word?: string | null
}

export type SanitizedExamQuestion = Omit<
  ExamQuestionSnapshot,
  "correctAnswerIndex" | "expectedAnswer" | "acceptableAnswers" | "explanation"
>

export type AntiCheatConfig = {
  fullscreen: boolean
  blockContextMenu: boolean
  blockCopyPaste: boolean
  detectTabSwitch: boolean
  watermark: boolean
  maxViolations: number
}

export const DEFAULT_ANTI_CHEAT_CONFIG: AntiCheatConfig = {
  fullscreen: true,
  blockContextMenu: true,
  blockCopyPaste: true,
  detectTabSwitch: true,
  watermark: true,
  maxViolations: 3,
}

export function normalizeAntiCheatConfig(raw: unknown): AntiCheatConfig {
  const rec = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const maxV =
    typeof rec.maxViolations === "number" && Number.isFinite(rec.maxViolations)
      ? Math.min(20, Math.max(1, Math.round(rec.maxViolations)))
      : DEFAULT_ANTI_CHEAT_CONFIG.maxViolations
  return {
    fullscreen: rec.fullscreen !== false,
    blockContextMenu: rec.blockContextMenu !== false,
    blockCopyPaste: rec.blockCopyPaste !== false,
    detectTabSwitch: rec.detectTabSwitch !== false,
    watermark: rec.watermark !== false,
    maxViolations: maxV,
  }
}

export type ProctorEvent = {
  type: string
  ts: string
  detail?: string
}

export const PROCTOR_VIOLATION_TYPES = new Set([
  "tab_switch",
  "window_blur",
  "fullscreen_exit",
  "copy_paste",
  "screenshot_shortcut",
])

export type ExamSubmissionAnswer = {
  selectedIndex?: number
  textAnswer?: string
  subAnswers?: Record<string, string | number>
  pairsMatched?: boolean
  completed?: boolean
  isCorrect?: boolean
  earnedPoints?: number
  maxPoints?: number
  evaluation?: unknown
  teacherOverridePoints?: number | null
}

export type ExamStatus = "draft" | "published" | "closed"
export type ExamSubmissionStatus = "in_progress" | "submitted" | "auto_submitted" | "graded"
export type GradeStatus = "promoted" | "passed" | "failed"

export function generateExamCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
  const pick = () => chars[Math.floor(Math.random() * chars.length)]
  const part = () => `${pick()}${pick()}${pick()}${pick()}`
  return `EX-${part()}-${part()}`
}

export function computeGradeStatus(
  pct: number,
  passPercent: number,
  promotionPercent: number,
): GradeStatus {
  if (pct >= promotionPercent) return "promoted"
  if (pct >= passPercent) return "passed"
  return "failed"
}

export function sanitizeQuestionsForStudent(
  questions: ExamQuestionSnapshot[],
): SanitizedExamQuestion[] {
  return questions.map((q) => {
    let safePayload: ExercisePayload | null | undefined = q.payload
    if (q.exerciseType === "cambridge_listening" && q.payload && "questions" in q.payload) {
      safePayload = {
        ...q.payload,
        transcript: undefined,
        questions: q.payload.questions.map((sub) => ({
          id: sub.id,
          prompt: sub.prompt,
          options: sub.options,
        })),
      }
    } else if (q.exerciseType === "cambridge_writing" && q.payload && "stimulusBody" in q.payload) {
      safePayload = {
        ...q.payload,
        modelAnswer: undefined,
      }
    } else if (q.exerciseType === "cambridge_speaking" && q.payload && "speakingMode" in q.payload) {
      safePayload = {
        ...q.payload,
        turns: q.payload.turns?.map((t) => ({
          id: t.id,
          question: t.question,
          options: t.options,
          correctIndex: 0,
        })),
      }
    }

    return {
      id: q.id,
      orderIndex: q.orderIndex,
      points: q.points,
      exerciseType: q.exerciseType,
      level: q.level,
      topicSlug: q.topicSlug,
      prompt: q.prompt,
      options: q.options,
      hint: q.hint ?? null,
      payload: safePayload ?? null,
      word: q.word ?? null,
    }
  })
}
