import fs from "node:fs"
import path from "node:path"
import { and, eq, inArray } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { exercises, topics as topicsTable } from "@/lib/db/schema"
import {
  normalizeExamOrigin,
  roundPoints,
  type ExamBlueprintRow,
  type ExamQuestionSnapshot,
} from "@/lib/exam-types"
import {
  EXERCISE_TYPE_LABELS,
  isValidExerciseType,
  normalizeExercisePayload,
  type ExerciseType,
} from "@/lib/exercise-payloads"
import {
  generateTopicExercisesDetailed,
  type ExerciseGenMode,
  type ListeningGenerationContext,
} from "@/lib/gemini"
import { cefrLevels, type CefrLevel } from "@/lib/question-bank"
import { findTopic, type TopicDef, type TopicTheoryData } from "@/lib/topics"
import { cumulativeVocabulary, parseVocabularyCsv, vocabularyFileNames, type VocabularyEntry } from "@/lib/vocabulary"

export const maxDuration = 60

let vocabCache: Partial<Record<CefrLevel, VocabularyEntry[]>> | null = null

function getLoadedVocab(): Partial<Record<CefrLevel, VocabularyEntry[]>> {
  if (vocabCache) return vocabCache
  const dir = path.join(process.cwd(), "data", "vocabulary")
  const lists: Partial<Record<CefrLevel, VocabularyEntry[]>> = {}
  for (const [level, fileName] of Object.entries(vocabularyFileNames) as Array<[CefrLevel, string]>) {
    try {
      const content = fs.readFileSync(path.join(dir, fileName), "utf-8")
      lists[level] = parseVocabularyCsv(content, level)
    } catch {
      lists[level] = []
    }
  }
  vocabCache = lists
  return lists
}

function shuffle<T>(items: T[]): T[] {
  const next = [...items]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  return next
}

async function resolveTopicForExam(level: CefrLevel, topicSlug: string): Promise<TopicDef | null> {
  const catalogTopic = findTopic(topicSlug, level)
  const [dbTopic] = await db
    .select()
    .from(topicsTable)
    .where(and(eq(topicsTable.slug, topicSlug), eq(topicsTable.level, level)))
    .limit(1)

  if (dbTopic) {
    return {
      slug: dbTopic.slug,
      level: dbTopic.level as CefrLevel,
      title: dbTopic.title,
      description: dbTopic.description ?? catalogTopic?.description ?? "",
      focus: dbTopic.focus ?? catalogTopic?.focus ?? "",
      theory: (dbTopic.theory as TopicTheoryData | null) ?? catalogTopic?.theory ?? null,
    }
  }
  return catalogTopic ?? null
}

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  let body: {
    blueprint?: ExamBlueprintRow[]
    teacherNotes?: string
    existingPrompts?: string[]
    existingBankIds?: string[]
  }
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  const rawRows = Array.isArray(body.blueprint) ? body.blueprint : []
  if (rawRows.length === 0 || rawRows.length > 12) {
    return jsonError("La tabla del examen debe tener entre 1 y 12 bloques.", 400)
  }

  const teacherNotes =
    typeof body.teacherNotes === "string" ? body.teacherNotes.trim().slice(0, 1200) : undefined

  const snapshots: ExamQuestionSnapshot[] = []
  const usedPromptKeys = new Set<string>(
    Array.isArray(body.existingPrompts)
      ? body.existingPrompts.map((p) => String(p ?? "").trim().toLowerCase()).filter(Boolean)
      : [],
  )
  const usedBankIds = new Set<string>(
    Array.isArray(body.existingBankIds)
      ? body.existingBankIds.map((id) => String(id ?? "").trim()).filter(Boolean)
      : [],
  )
  const modelsUsed = new Set<string>()
  const warnings: string[] = []
  let qaChecked = 0
  let qaRejected = 0
  const vocabAll = getLoadedVocab()

  function getSnapshotDedupeKey(q: {
    exerciseType: ExerciseType
    prompt: string
    expectedAnswer?: string | null
    payload?: unknown
  }): string {
    const payload = q.payload as Record<string, unknown> | null | undefined
    switch (q.exerciseType) {
      case "word_scramble":
        return String(
          (typeof payload?.targetSentence === "string" && payload.targetSentence) ||
            q.expectedAnswer ||
            q.prompt,
        )
          .trim()
          .toLowerCase()
      case "pronunciation":
        return String(
          (typeof payload?.targetPhrase === "string" && payload.targetPhrase) ||
            q.expectedAnswer ||
            q.prompt,
        )
          .trim()
          .toLowerCase()
      case "flashcard":
        return String(
          (typeof payload?.front === "string" && payload.front) || q.expectedAnswer || q.prompt,
        )
          .trim()
          .toLowerCase()
      case "match_pairs":
        return String(q.expectedAnswer || q.prompt)
          .trim()
          .toLowerCase()
      case "cambridge_reading":
        return String((typeof payload?.body === "string" && payload.body) || q.prompt)
          .trim()
          .toLowerCase()
      case "cambridge_writing":
        return String((typeof payload?.stimulusBody === "string" && payload.stimulusBody) || q.prompt)
          .trim()
          .toLowerCase()
      default:
        return q.prompt.trim().toLowerCase()
    }
  }

  function toSnapshotDraft(
    row: typeof exercises.$inferSelect,
    exerciseType: ExerciseType,
    level: CefrLevel,
    topicSlug: string,
    points: number,
    blueprintRowId?: string,
  ): Omit<ExamQuestionSnapshot, "id" | "orderIndex"> {
    const opts = Array.isArray(row.options) ? (row.options as string[]).map(String) : []
    return {
      blueprintRowId,
      points,
      exerciseType,
      level,
      topicSlug,
      prompt: row.prompt,
      options: opts,
      correctAnswerIndex: typeof row.correctAnswerIndex === "number" ? row.correctAnswerIndex : 0,
      expectedAnswer: row.expectedAnswer,
      acceptableAnswers: Array.isArray(row.acceptableAnswers)
        ? (row.acceptableAnswers as unknown[]).map(String)
        : null,
      hint: row.hint,
      payload: normalizeExercisePayload(exerciseType, row.payload, {
        prompt: row.prompt,
        expectedAnswer: row.expectedAnswer,
        word: row.word,
        phonetic: row.phonetic,
        spanishTranslation: row.spanishTranslation,
        hint: row.hint,
      }),
      explanation: row.explanation,
      word: row.word,
    }
  }

  try {
    for (const rawRow of rawRows) {
      const level = cefrLevels.find((l) => l.id === rawRow.level)?.id
      if (!level) return jsonError(`Nivel CEFR inválido: ${rawRow.level}`, 400)

      const exerciseType: ExerciseType = isValidExerciseType(rawRow.exerciseType)
        ? rawRow.exerciseType
        : "multiple_choice"
      const count = Math.min(15, Math.max(1, Math.round(Number(rawRow.count) || 1)))
      const points = Math.min(100, Math.max(0.5, roundPoints(Number(rawRow.pointsPerExercise) || 10)))
      const origin = normalizeExamOrigin(rawRow.origin)

      const topic = await resolveTopicForExam(level, String(rawRow.topicSlug ?? "").trim())
      if (!topic) {
        return jsonError(`Topic no encontrado (${rawRow.topicSlug}) para el nivel ${level}.`, 400)
      }

      const rowCollected: Omit<ExamQuestionSnapshot, "id" | "orderIndex">[] = []

      if (origin === "bank" || origin === "mixed") {
        const selectedIds = Array.isArray(rawRow.selectedBankIds)
          ? Array.from(new Set(rawRow.selectedBankIds.map((id) => String(id).trim()).filter(Boolean)))
          : []
        const bankTake =
          origin === "bank" ? count : Math.min(count, Math.max(selectedIds.length, Math.ceil(count / 2)))

        if (selectedIds.length > 0) {
          const pickedRows = await db
            .select()
            .from(exercises)
            .where(
              and(
                inArray(exercises.id, selectedIds),
                eq(exercises.topicSlug, topic.slug),
                eq(exercises.level, level),
                eq(exercises.exerciseType, exerciseType),
              ),
            )
          const rowById = new Map(pickedRows.map((r) => [r.id, r]))
          for (const id of selectedIds) {
            if (rowCollected.length >= count) break
            const row = rowById.get(id)
            if (!row || usedBankIds.has(row.id)) continue
            const draft = toSnapshotDraft(row, exerciseType, level, topic.slug, points, rawRow.id)
            const pKey = getSnapshotDedupeKey(draft)
            usedBankIds.add(row.id)
            if (pKey) usedPromptKeys.add(pKey)
            rowCollected.push(draft)
          }
        }

        if (rowCollected.length < bankTake) {
          const bankRows = await db
            .select()
            .from(exercises)
            .where(
              and(
                eq(exercises.topicSlug, topic.slug),
                eq(exercises.level, level),
                eq(exercises.exerciseType, exerciseType),
              ),
            )
          for (const row of shuffle(bankRows)) {
            if (rowCollected.length >= bankTake) break
            if (usedBankIds.has(row.id)) continue
            const draft = toSnapshotDraft(row, exerciseType, level, topic.slug, points, rawRow.id)
            const pKey = getSnapshotDedupeKey(draft)
            if (pKey && usedPromptKeys.has(pKey)) continue
            usedBankIds.add(row.id)
            if (pKey) usedPromptKeys.add(pKey)
            rowCollected.push(draft)
          }
        }

        if (origin === "bank" && rowCollected.length < count) {
          const typeLabel = EXERCISE_TYPE_LABELS[exerciseType]?.shortEs ?? exerciseType
          warnings.push(
            `Bloque "${topic.title}" (${typeLabel}): solo se encontraron ${rowCollected.length} de ${count} ejercicios en el banco.`,
          )
        }
      }

      const aiNeeded = origin === "bank" ? 0 : count - rowCollected.length
      if (aiNeeded > 0) {
        const levelCode = cefrLevels.find((l) => l.id === level)?.code ?? level
        const sampleWords = shuffle(cumulativeVocabulary(level, vocabAll))
          .slice(0, 15)
          .map((w) => ({ english: w.english, spanish: w.spanish }))

        const inlineImages = Array.isArray(rawRow.mediaImages)
          ? rawRow.mediaImages
              .filter(
                (img): img is { mimeType: string; dataBase64: string; uploadedUrl?: string } =>
                  Boolean(img && typeof img.mimeType === "string" && typeof img.dataBase64 === "string" && img.dataBase64.length > 0),
              )
              .slice(0, 3)
              .map((img) => ({ mimeType: img.mimeType, data: img.dataBase64 }))
          : []

        const speaking =
          exerciseType === "cambridge_speaking"
            ? {
                speakingMode:
                  rawRow.speakingMode ??
                  (inlineImages.length > 0 || rawRow.mediaImages?.[0]?.uploadedUrl
                    ? "photo_discussion"
                    : "guided_choices"),
                imageUrl: rawRow.mediaImages?.[0]?.uploadedUrl || undefined,
              }
            : undefined

        const listening: ListeningGenerationContext | undefined =
          exerciseType === "cambridge_listening" && rawRow.listeningMeta
            ? {
                audioSource: rawRow.listeningMeta.audioSource,
                audioUrl: rawRow.listeningMeta.audioUrl || undefined,
                youtubeUrl: rawRow.listeningMeta.youtubeUrl || undefined,
                startSec: rawRow.listeningMeta.startSec,
                endSec: rawRow.listeningMeta.endSec,
                maxPlays: rawRow.listeningMeta.maxPlays ?? 2,
                transcript: rawRow.listeningMeta.transcript || undefined,
                inlineAudio: rawRow.listeningMeta.audioBase64?.dataBase64
                  ? {
                      mimeType: rawRow.listeningMeta.audioBase64.mimeType,
                      data: rawRow.listeningMeta.audioBase64.dataBase64,
                    }
                  : undefined,
              }
            : undefined

        const tier = origin === "ai_flash_lite" ? "lightweight" : "heavy"

        const genRes = await generateTopicExercisesDetailed(
          aiNeeded,
          level,
          levelCode,
          topic,
          sampleWords,
          {
            mode: exerciseType as ExerciseGenMode,
            tier,
            runQa: true,
            existingPrompts: Array.from(usedPromptKeys),
            teacherNotes,
            inlineImages: inlineImages.length > 0 ? inlineImages : undefined,
            captureMode: rawRow.captureMode === "similar" ? "similar" : "digitize",
            listening,
            speaking,
            exactCount: true,
          },
        )
        modelsUsed.add(genRes.modelUsed)
        qaChecked += genRes.qa.checked
        qaRejected += genRes.qa.rejected

        for (const item of genRes.items.slice(0, aiNeeded)) {
          const hasChoices =
            item.exercise_type === "multiple_choice" || item.exercise_type === "cambridge_reading"
          const draft: Omit<ExamQuestionSnapshot, "id" | "orderIndex"> = {
            blueprintRowId: rawRow.id,
            points,
            exerciseType: item.exercise_type,
            level,
            topicSlug: topic.slug,
            prompt: item.prompt,
            options: hasChoices ? item.options : [],
            correctAnswerIndex: hasChoices ? item.correct_answer_index : 0,
            expectedAnswer: item.expected_answer ?? null,
            acceptableAnswers: item.acceptable_answers ?? null,
            hint: item.hint ?? null,
            payload: item.payload ?? null,
            explanation: item.explanation,
            word: item.word || null,
          }
          const pKey = getSnapshotDedupeKey(draft)
          if (pKey) usedPromptKeys.add(pKey)
          rowCollected.push(draft)
        }
      }

      for (const q of rowCollected) {
        snapshots.push({
          id: `eq_${snapshots.length + 1}_${Math.random().toString(36).slice(2, 7)}`,
          orderIndex: snapshots.length,
          ...q,
        })
      }
    }

    if (snapshots.length === 0) {
      return jsonError(
        warnings[0] ?? "No se encontraron ni generaron ejercicios para esta composición.",
        400,
      )
    }

    const totalPoints = roundPoints(snapshots.reduce((sum, q) => sum + q.points, 0))

    return Response.json({
      success: true,
      questions: snapshots,
      totalPoints,
      count: snapshots.length,
      modelsUsed: Array.from(modelsUsed),
      warnings,
      qa: {
        checked: qaChecked,
        rejected: qaRejected,
      },
    })
  } catch (error) {
    console.error("[api/teacher/exams/generate POST]", error)
    return jsonError(
      error instanceof Error ? error.message : "No se pudieron generar los ejercicios del examen.",
      500,
    )
  }
}
