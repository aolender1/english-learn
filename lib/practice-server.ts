import fs from "node:fs"
import path from "node:path"
import { and, eq } from "drizzle-orm"

import { db } from "@/lib/db"
import { exercises, mediaAssets } from "@/lib/db/schema"
import {
  isValidExerciseType,
  normalizeExercisePayload,
  type ExerciseType,
} from "@/lib/exercise-payloads"
import { hasAdultOnlyTag, isValidExerciseTag } from "@/lib/exercise-tags"
import { mapMediaRow, type MediaAssetRow } from "@/lib/media-service"
import { findNotoMatchForExercise } from "@/lib/noto-emoji"
import type { CefrLevel, Difficulty, Question } from "./question-bank"
import type { TopicDef } from "./topics"

export const SESSION_SIZE = 10
export type PracticeMode = "mixed" | "open_response" | "multiple_choice"

function shuffle<T>(items: T[]): T[] {
  const next = [...items]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  return next
}

export function difficultyForLevel(level: CefrLevel): Difficulty {
  switch (level) {
    case "pre-a1-starters":
    case "a1-movers":
      return "easy"
    case "a2-flyers":
    case "a2-key":
      return "medium"
    case "b1-preliminary":
    case "b1-plus":
      return "hard"
    default:
      return "master"
  }
}

type ExerciseRow = typeof exercises.$inferSelect

function resolveRowExerciseType(row: Pick<ExerciseRow, "exerciseType" | "options">): ExerciseType {
  if (isValidExerciseType(row.exerciseType)) {
    if (
      row.exerciseType === "multiple_choice" &&
      (!Array.isArray(row.options) || row.options.length === 0)
    ) {
      return "open_response"
    }
    return row.exerciseType
  }
  return Array.isArray(row.options) && row.options.length > 0 ? "multiple_choice" : "open_response"
}

function mapRowToQuestion(
  row: ExerciseRow,
  fallbackLevel: CefrLevel,
  mediaAsset?: MediaAssetRow | null,
): Question {
  const options = Array.isArray(row.options) ? (row.options as string[]).map(String) : []
  const exerciseType = resolveRowExerciseType(row)

  let answerIndex = typeof row.correctAnswerIndex === "number" ? row.correctAnswerIndex : 0
  if (options.length > 0 && (answerIndex < 0 || answerIndex >= options.length)) answerIndex = 0
  if (options.length === 0) answerIndex = 0

  const acceptableAnswers = Array.isArray(row.acceptableAnswers)
    ? (row.acceptableAnswers as unknown[]).map((v) => String(v ?? "").trim()).filter(Boolean)
    : undefined

  const expectedAnswer = row.expectedAnswer?.trim() || options[answerIndex] || undefined
  const payload = normalizeExercisePayload(exerciseType, row.payload, {
    prompt: row.prompt,
    expectedAnswer,
    word: row.word,
    phonetic: row.phonetic,
    spanishTranslation: row.spanishTranslation,
    hint: row.hint,
  })

  const media = mediaAsset
    ? mapMediaRow(mediaAsset)
    : findNotoMatchForExercise(row.prompt, row.word, expectedAnswer)

  return {
    id: row.id,
    difficulty: (row.difficulty as Difficulty) || difficultyForLevel(fallbackLevel),
    exerciseType,
    prompt: row.prompt,
    options,
    answer: answerIndex,
    expectedAnswer,
    acceptableAnswers,
    hint: row.hint?.trim() || undefined,
    payload,
    phonetic: row.phonetic?.trim() || undefined,
    spanishTranslation: row.spanishTranslation?.trim() || undefined,
    media,
    explanation: row.explanation,
    word: row.word ?? undefined,
  }
}

function selectSessionRows<T>(
  rows: T[],
  getEx: (item: T) => Pick<ExerciseRow, "exerciseType" | "options" | "mediaAssetId">,
  mode: PracticeMode,
  options?: { sessionSize?: number; kidsMode?: boolean },
): T[] {
  const targetSize = Math.min(15, Math.max(3, options?.sessionSize ?? SESSION_SIZE))
  const kidsMode = options?.kidsMode === true

  // Flashcards are studied in the dedicated SRS Flashcards deck, never mixed into scored quiz rounds
  const quizEligible = rows.filter((item) => resolveRowExerciseType(getEx(item)) !== "flashcard")
  const pool = quizEligible.length > 0 ? quizEligible : rows

  const openRows = pool.filter((item) => {
    const t = resolveRowExerciseType(getEx(item))
    return t === "open_response" || t === "cambridge_writing"
  })
  const mcRows = pool.filter((item) => {
    const t = resolveRowExerciseType(getEx(item))
    return t === "multiple_choice" || t === "cambridge_reading"
  })
  const interactiveRows = pool.filter((item) => {
    const t = resolveRowExerciseType(getEx(item))
    return (
      t === "match_pairs" ||
      t === "word_scramble" ||
      t === "pronunciation" ||
      t === "cambridge_listening" ||
      t === "cambridge_speaking"
    )
  })

  if (mode === "open_response") {
    if (openRows.length > 0) return shuffle(openRows).slice(0, targetSize)
    return shuffle(pool).slice(0, targetSize)
  }

  if (mode === "multiple_choice") {
    // Guests & paused users: zero-AI formats
    const zeroAiRows = pool.filter((item) => {
      const t = resolveRowExerciseType(getEx(item))
      return (
        t === "multiple_choice" ||
        t === "cambridge_reading" ||
        t === "cambridge_listening" ||
        t === "match_pairs" ||
        t === "word_scramble"
      )
    })
    if (kidsMode && zeroAiRows.length > 0) {
      const prioritized = [
        ...shuffle(zeroAiRows.filter((item) => resolveRowExerciseType(getEx(item)) !== "multiple_choice")),
        ...shuffle(mcRows.filter((item) => Boolean(getEx(item).mediaAssetId))),
        ...shuffle(mcRows.filter((item) => !getEx(item).mediaAssetId)),
      ]
      return prioritized.slice(0, targetSize)
    }
    if (zeroAiRows.length > 0) return shuffle(zeroAiRows).slice(0, targetSize)
    if (mcRows.length > 0) return shuffle(mcRows).slice(0, targetSize)
    return shuffle(pool).slice(0, targetSize)
  }

  // "mixed" mode: kidsMode prioritizes visual & interactive formats before open_response
  if (kidsMode) {
    const pickedInteractive = shuffle(interactiveRows).slice(0, Math.min(interactiveRows.length, 3))
    const mcWithMedia = shuffle(mcRows.filter((item) => Boolean(getEx(item).mediaAssetId)))
    const mcPlain = shuffle(mcRows.filter((item) => !getEx(item).mediaAssetId))
    const picked = [...pickedInteractive, ...mcWithMedia, ...mcPlain, ...shuffle(openRows)]
    return shuffle(picked.slice(0, targetSize))
  }

  // Standard mixed: blend interactive, open_response, and multiple_choice
  const pickedInteractive = shuffle(interactiveRows).slice(
    0,
    Math.min(interactiveRows.length, Math.max(2, Math.floor(targetSize * 0.3))),
  )
  const pickedOpen = shuffle(openRows).slice(
    0,
    Math.min(openRows.length, Math.max(2, Math.floor(targetSize * 0.3))),
  )
  const used = new Set([...pickedInteractive, ...pickedOpen])
  const remainingPool = shuffle(pool.filter((item) => !used.has(item)))
  return shuffle([...pickedInteractive, ...pickedOpen, ...remainingPool].slice(0, targetSize))
}

let seedBackupCache: ExerciseRow[] | null = null

function loadBackupSeed(): ExerciseRow[] {
  if (seedBackupCache) return seedBackupCache
  try {
    const filePath = path.join(process.cwd(), "data", "seed-exercises.json")
    if (fs.existsSync(filePath)) {
      const data = JSON.parse(fs.readFileSync(filePath, "utf-8")) as ExerciseRow[]
      seedBackupCache = data
      return data
    }
  } catch (e) {
    console.warn("Could not load seed-exercises backup:", e)
  }
  return []
}

/**
 * Returns a practice session for the given level+topic from the exercise bank.
 * Only exercises present in the database / bank are served to students.
 */
export async function getOrCreateSessionQuestions(
  level: CefrLevel,
  topic: TopicDef,
  practiceMode: PracticeMode = "mixed",
  options?: { sessionSize?: number; kidsMode?: boolean; tag?: string },
): Promise<Question[]> {
  const applyTagFilter = <T,>(items: T[], getTags: (item: T) => unknown): T[] => {
    const requestedTag = options?.tag && isValidExerciseTag(options.tag) ? options.tag : undefined
    if (requestedTag) {
      const matched = items.filter((item) => {
        const tags = getTags(item)
        return Array.isArray(tags) && tags.some((t) => String(t).toLowerCase() === requestedTag)
      })
      return matched.length > 0 ? matched : items
    }
    if (options?.kidsMode === true) {
      const kidsTagged = items.filter((item) => {
        const tags = getTags(item)
        return Array.isArray(tags) && tags.some((t) => String(t).toLowerCase() === "kids")
      })
      if (kidsTagged.length > 0) return kidsTagged
      const kidFriendly = items.filter((item) => !hasAdultOnlyTag(getTags(item)))
      return kidFriendly.length > 0 ? kidFriendly : items
    }
    return items
  }

  try {
    const rows = await db
      .select({
        exercise: exercises,
        mediaAsset: mediaAssets,
      })
      .from(exercises)
      .leftJoin(mediaAssets, eq(exercises.mediaAssetId, mediaAssets.id))
      .where(and(eq(exercises.topicSlug, topic.slug), eq(exercises.level, level)))

    if (rows.length > 0) {
      const filteredRows = applyTagFilter(rows, (item) => item.exercise.tags)
      const picked = selectSessionRows(filteredRows, (item) => item.exercise, practiceMode, options)
      return picked.map((row) => mapRowToQuestion(row.exercise, level, row.mediaAsset))
    }
  } catch (error) {
    console.error("[practice-server] DB query failed, checking seed backup:", error)
  }

  // Fallback to local seed file if DB is unavailable or empty
  const backup = loadBackupSeed()
  const matching = backup.filter((item) => item.topicSlug === topic.slug && item.level === level)
  if (matching.length > 0) {
    const filteredMatching = applyTagFilter(matching, (item) => item.tags)
    const picked = selectSessionRows(filteredMatching, (item) => item, practiceMode, options)
    return picked.map((row) => mapRowToQuestion(row, level))
  }

  return []
}
