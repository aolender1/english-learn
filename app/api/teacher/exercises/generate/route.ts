import fs from "node:fs"
import path from "node:path"
import { and, eq } from "drizzle-orm"

import { db } from "@/lib/db"
import { exercises, topics as topicsTable } from "@/lib/db/schema"
import { getSessionUser, jsonError } from "@/lib/api-auth"
import { cefrLevels, type CefrLevel } from "@/lib/question-bank"
import { findTopic } from "@/lib/topics"
import {
  generateTopicExercisesDetailed,
  type ExerciseGenMode,
  type ExerciseGenTier,
} from "@/lib/gemini"
import { cumulativeVocabulary, parseVocabularyCsv, vocabularyFileNames, type VocabularyEntry } from "@/lib/vocabulary"
import { difficultyForLevel } from "@/lib/practice-server"
import { findCachedMediaMap, mapMediaRow, normalizeConceptKey } from "@/lib/media-service"
import { extractVisualConcept } from "@/lib/noto-emoji"
import type { TopicTheoryData } from "@/lib/topics"

export const maxDuration = 60

const ALLOWED_GEN_MODES: readonly ExerciseGenMode[] = [
  "multiple_choice",
  "open_response",
  "mixed",
  "flashcard",
  "match_pairs",
  "word_scramble",
  "pronunciation",
  "interactive_mix",
]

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

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  let body: {
    topicSlug?: string
    level?: string
    count?: number
    mode?: string
    tier?: string
    runQa?: boolean
    previewOnly?: boolean
  }
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  const mode: ExerciseGenMode = ALLOWED_GEN_MODES.includes(body.mode as ExerciseGenMode)
    ? (body.mode as ExerciseGenMode)
    : "multiple_choice"
  const tier: ExerciseGenTier =
    body.tier === "lightweight" || body.tier === "heavy"
      ? body.tier
      : mode === "multiple_choice"
      ? "lightweight"
      : "heavy"
  const runQa = body.runQa !== false
  const previewOnly = body.previewOnly === true

  const level = cefrLevels.find((item) => item.id === body.level)?.id
  if (!level) return jsonError("Unknown CEFR level.", 400)

  const catalogTopic = findTopic(body.topicSlug ?? "", level)
  const [dbTopic] = await db
    .select()
    .from(topicsTable)
    .where(and(eq(topicsTable.slug, body.topicSlug ?? ""), eq(topicsTable.level, level)))
    .limit(1)

  let topic = catalogTopic
  if (dbTopic) {
    topic = {
      slug: dbTopic.slug,
      level: dbTopic.level as CefrLevel,
      title: dbTopic.title,
      description: dbTopic.description ?? catalogTopic?.description ?? "",
      focus: dbTopic.focus ?? catalogTopic?.focus ?? "",
      theory: (dbTopic.theory as TopicTheoryData | null) ?? catalogTopic?.theory ?? null,
    }
  }
  if (!topic) return jsonError("Topic not found for this level.", 404)

  const count = Math.min(20, Math.max(1, body.count || 5))

  try {
    const [existingRows] = await Promise.all([
      db
        .select({ prompt: exercises.prompt })
        .from(exercises)
        .where(and(eq(exercises.topicSlug, topic.slug), eq(exercises.level, level))),
    ])
    const existingPrompts = existingRows.map((r) => r.prompt).filter(Boolean)

    const vocabList = cumulativeVocabulary(level, getLoadedVocab())
    const pickedWords = shuffle(vocabList).slice(0, 20)
    const levelCode = cefrLevels.find((item) => item.id === level)?.code ?? level

    const result = await generateTopicExercisesDetailed(
      count,
      level,
      levelCode,
      topic,
      pickedWords.map((w) => ({ english: w.english, spanish: w.spanish })),
      { mode, tier, runQa, existingPrompts },
    )

    if (result.items.length === 0) {
      return jsonError("AI generation failed to produce valid exercises.", 502)
    }

    const extractedConcepts = result.items.map((item) => {
      const expected =
        item.expected_answer ??
        (item.exercise_type === "multiple_choice"
          ? item.options[item.correct_answer_index] ?? ""
          : "")
      const concept = extractVisualConcept(item.prompt, item.word, expected)
      return concept ? normalizeConceptKey(concept) : ""
    })
    const cachedMediaMap = await findCachedMediaMap(extractedConcepts)

    const newExercises = result.items.map((item, idx) => {
      const isMc = item.exercise_type === "multiple_choice"
      const conceptKey = extractedConcepts[idx]
      const matchedAsset = conceptKey ? cachedMediaMap.get(conceptKey) : undefined
      return {
        topicSlug: topic.slug,
        level,
        exerciseType: item.exercise_type,
        prompt: item.prompt,
        options: isMc ? item.options : [],
        correctAnswerIndex: isMc ? item.correct_answer_index : 0,
        expectedAnswer:
          item.expected_answer ?? (isMc ? item.options[item.correct_answer_index] ?? "" : ""),
        acceptableAnswers: item.acceptable_answers ?? null,
        hint: item.hint ?? null,
        payload: item.payload ?? null,
        mediaAssetId: matchedAsset?.id ?? null,
        explanation: item.explanation,
        word: item.word,
        phonetic: item.phonetic,
        spanishTranslation: item.spanish_translation,
        difficulty: item.difficulty || difficultyForLevel(level),
        createdBy: "ai",
      }
    })

    if (previewOnly) {
      const previewItems = newExercises.map((item, idx) => {
        const conceptKey = extractedConcepts[idx]
        const matchedAsset = conceptKey ? cachedMediaMap.get(conceptKey) : undefined
        return {
          ...item,
          media: matchedAsset ? mapMediaRow(matchedAsset) : null,
        }
      })
      return Response.json({
        success: true,
        preview: true,
        count: previewItems.length,
        items: previewItems,
        modelUsed: result.modelUsed,
        qa: result.qa,
      })
    }

    const inserted = await db.insert(exercises).values(newExercises).returning()

    return Response.json({
      success: true,
      count: inserted.length,
      exercises: inserted,
      modelUsed: result.modelUsed,
      qa: result.qa,
    })
  } catch (error) {
    console.error("[api/teacher/exercises/generate POST]", error)
    const message =
      error instanceof Error && error.message.includes("GEMINI_API_KEY")
        ? "GEMINI_API_KEY is not configured on the server."
        : error instanceof Error
        ? error.message
        : "AI Generation failed."
    return jsonError(message, 500)
  }
}
