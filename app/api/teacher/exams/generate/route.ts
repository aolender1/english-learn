import fs from "node:fs"
import path from "node:path"
import { and, eq } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { exercises, topics as topicsTable } from "@/lib/db/schema"
import type { ExamBlueprintRow, ExamQuestionSnapshot } from "@/lib/exam-types"
import { isValidExerciseType, normalizeExercisePayload, type ExerciseType } from "@/lib/exercise-payloads"
import { generateTopicExercisesDetailed, type ExerciseGenMode } from "@/lib/gemini"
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
  const usedPromptKeys = new Set<string>()
  const vocabAll = getLoadedVocab()

  try {
    for (const rawRow of rawRows) {
      const level = cefrLevels.find((l) => l.id === rawRow.level)?.id
      if (!level) return jsonError(`Nivel CEFR inválido: ${rawRow.level}`, 400)

      const exerciseType: ExerciseType = isValidExerciseType(rawRow.exerciseType)
        ? rawRow.exerciseType
        : "multiple_choice"
      const count = Math.min(15, Math.max(1, Math.round(Number(rawRow.count) || 1)))
      const points = Math.min(100, Math.max(1, Math.round(Number(rawRow.pointsPerExercise) || 10)))
      const origin =
        rawRow.origin === "bank" || rawRow.origin === "mixed" || rawRow.origin === "ai"
          ? rawRow.origin
          : "ai"

      const topic = await resolveTopicForExam(level, String(rawRow.topicSlug ?? "").trim())
      if (!topic) {
        return jsonError(`Topic no encontrado (${rawRow.topicSlug}) para el nivel ${level}.`, 400)
      }

      const rowCollected: Omit<ExamQuestionSnapshot, "id" | "orderIndex">[] = []

      if (origin === "bank" || origin === "mixed") {
        const bankTake = origin === "bank" ? count : Math.ceil(count / 2)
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
          const pKey = row.prompt.trim().toLowerCase()
          if (usedPromptKeys.has(pKey)) continue
          usedPromptKeys.add(pKey)
          const opts = Array.isArray(row.options) ? (row.options as string[]).map(String) : []
          rowCollected.push({
            points,
            exerciseType,
            level,
            topicSlug: topic.slug,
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
          })
        }
      }

      const aiNeeded = count - rowCollected.length
      if (aiNeeded > 0) {
        const levelCode = cefrLevels.find((l) => l.id === level)?.code ?? level
        const sampleWords = shuffle(cumulativeVocabulary(level, vocabAll))
          .slice(0, 15)
          .map((w) => ({ english: w.english, spanish: w.spanish }))

        const genRes = await generateTopicExercisesDetailed(
          aiNeeded,
          level,
          levelCode,
          topic,
          sampleWords,
          {
            mode: exerciseType as ExerciseGenMode,
            tier: "heavy",
            runQa: true,
            existingPrompts: Array.from(usedPromptKeys),
            teacherNotes,
            exactCount: true,
          },
        )

        for (const item of genRes.items.slice(0, aiNeeded)) {
          const pKey = item.prompt.trim().toLowerCase()
          usedPromptKeys.add(pKey)
          const hasChoices =
            item.exercise_type === "multiple_choice" || item.exercise_type === "cambridge_reading"
          rowCollected.push({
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
          })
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

    const totalPoints = snapshots.reduce((sum, q) => sum + q.points, 0)

    return Response.json({
      success: true,
      questions: snapshots,
      totalPoints,
      count: snapshots.length,
    })
  } catch (error) {
    console.error("[api/teacher/exams/generate POST]", error)
    return jsonError(
      error instanceof Error ? error.message : "No se pudieron generar los ejercicios del examen.",
      500,
    )
  }
}
