import { and, desc, eq } from "drizzle-orm"

import { db } from "@/lib/db"
import { exercises, mediaAssets } from "@/lib/db/schema"
import { getSessionUser, jsonError } from "@/lib/api-auth"
import {
  isValidExerciseType,
  normalizeExercisePayload,
  type CambridgeListeningPayload,
  type CambridgeSpeakingPayload,
  type CambridgeWritingPayload,
  type ExerciseType,
  type FlashcardPayload,
  type MatchPairsPayload,
  type PronunciationPayload,
  type WordScramblePayload,
} from "@/lib/exercise-payloads"
import { defaultTagsForLevel, sanitizeExerciseTags } from "@/lib/exercise-tags"
import { mapMediaRow } from "@/lib/media-service"
import type { CefrLevel, Difficulty } from "@/lib/question-bank"

type ExerciseInputBody = {
  topicSlug?: string
  level?: string
  exerciseType?: string
  prompt?: string
  options?: string[]
  correctAnswerIndex?: number
  expectedAnswer?: string
  acceptableAnswers?: string[]
  hint?: string
  payload?: unknown
  mediaAssetId?: string | null
  explanation?: string
  word?: string
  phonetic?: string
  spanishTranslation?: string
  tags?: string[]
  difficulty?: string
  createdBy?: string
}

function validateAndPrepareExerciseInsert(
  item: ExerciseInputBody,
  fallbackTopicSlug?: string,
  fallbackLevel?: string,
): { value?: typeof exercises.$inferInsert; error?: string } {
  const topicSlug = item.topicSlug?.trim() || fallbackTopicSlug?.trim() || ""
  const level = (item.level?.trim() || fallbackLevel?.trim() || "") as CefrLevel
  const prompt = item.prompt?.trim() || ""

  if (!topicSlug || !level || !prompt) {
    return { error: "Missing required fields (topicSlug, level, prompt)." }
  }

  const exerciseType: ExerciseType = isValidExerciseType(item.exerciseType)
    ? item.exerciseType
    : "multiple_choice"

  let cleanOptions: string[] = []
  let cleanIndex = 0
  let expectedAnswer: string | null = item.expectedAnswer?.trim() || null
  let normalizedPayload: unknown = null

  if (exerciseType === "multiple_choice" || exerciseType === "cambridge_reading") {
    if (
      !Array.isArray(item.options) ||
      item.options.length < 2 ||
      typeof item.correctAnswerIndex !== "number" ||
      item.correctAnswerIndex < 0 ||
      item.correctAnswerIndex >= item.options.length
    ) {
      return { error: "This exercise requires at least 2 options and a valid answer index." }
    }
    cleanOptions = item.options.map((o) => String(o).trim()).filter(Boolean)
    cleanIndex = Math.min(item.correctAnswerIndex, Math.max(0, cleanOptions.length - 1))
    expectedAnswer = expectedAnswer || cleanOptions[cleanIndex] || null

    if (exerciseType === "cambridge_reading") {
      normalizedPayload = normalizeExercisePayload("cambridge_reading", item.payload, {
        prompt,
        expectedAnswer,
      })
      if (!normalizedPayload) {
        return { error: "Cambridge Reading requires a text body inside payload." }
      }
    }
  } else if (exerciseType === "open_response") {
    if (!expectedAnswer) {
      return { error: "Expected answer is required for open-response exercises." }
    }
  } else {
    normalizedPayload = normalizeExercisePayload(exerciseType, item.payload, {
      prompt,
      expectedAnswer,
      word: item.word,
      phonetic: item.phonetic,
      spanishTranslation: item.spanishTranslation,
      hint: item.hint,
    })
    if (!normalizedPayload) {
      return { error: `Invalid payload for exercise type "${exerciseType}".` }
    }
    if (exerciseType === "flashcard") {
      const fp = normalizedPayload as FlashcardPayload
      expectedAnswer = expectedAnswer || fp.front
    } else if (exerciseType === "match_pairs") {
      const mp = normalizedPayload as MatchPairsPayload
      expectedAnswer = expectedAnswer || mp.pairs.map((p) => `${p.left} = ${p.right}`).join(" | ")
    } else if (exerciseType === "word_scramble") {
      const wp = normalizedPayload as WordScramblePayload
      expectedAnswer = expectedAnswer || wp.targetSentence
    } else if (exerciseType === "pronunciation") {
      const pp = normalizedPayload as PronunciationPayload
      expectedAnswer = expectedAnswer || pp.targetPhrase
    } else if (exerciseType === "cambridge_listening") {
      const lp = normalizedPayload as CambridgeListeningPayload
      expectedAnswer = expectedAnswer || `${lp.questions.length} preguntas de comprensión auditiva`
    } else if (exerciseType === "cambridge_writing") {
      const wp = normalizedPayload as CambridgeWritingPayload
      expectedAnswer = expectedAnswer || wp.modelAnswer || `${wp.taskKind} (${wp.minWords}-${wp.maxWords} words)`
    } else if (exerciseType === "cambridge_speaking") {
      const sp = normalizedPayload as CambridgeSpeakingPayload
      expectedAnswer =
        expectedAnswer ||
        (sp.speakingMode === "photo_discussion"
          ? `Speaking Part 2: ${(sp.visualAnalysis ?? "Photo discussion").slice(0, 90)}`
          : `${sp.turns?.length ?? 0} turnos de Speaking guiado`)
    }
  }

  const cleanAcceptable = Array.isArray(item.acceptableAnswers)
    ? item.acceptableAnswers.map((v) => String(v ?? "").trim()).filter(Boolean)
    : null

  return {
    value: {
      topicSlug,
      level,
      exerciseType,
      prompt,
      options: cleanOptions,
      correctAnswerIndex: cleanIndex,
      expectedAnswer,
      acceptableAnswers: cleanAcceptable,
      hint: item.hint?.trim() || null,
      payload: normalizedPayload,
      mediaAssetId: item.mediaAssetId || null,
      explanation: item.explanation?.trim() ?? "",
      word: item.word?.trim() || null,
      phonetic: item.phonetic?.trim() || null,
      spanishTranslation: item.spanishTranslation?.trim() || null,
      tags: sanitizeExerciseTags(item.tags, defaultTagsForLevel(level)),
      difficulty: (item.difficulty as Difficulty) || "medium",
      createdBy: item.createdBy === "ai" ? "ai" : "teacher",
    },
  }
}

export async function GET(request: Request) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  const { searchParams } = new URL(request.url)
  const topicSlug = searchParams.get("topicSlug")
  const level = searchParams.get("level") as CefrLevel | null

  if (!topicSlug || !level) {
    return jsonError("topicSlug and level parameters are required.", 400)
  }

  try {
    const rows = await db
      .select({
        exercise: exercises,
        mediaAsset: mediaAssets,
      })
      .from(exercises)
      .leftJoin(mediaAssets, eq(exercises.mediaAssetId, mediaAssets.id))
      .where(and(eq(exercises.topicSlug, topicSlug), eq(exercises.level, level)))
      .orderBy(desc(exercises.createdAt))

    const list = rows.map((row) => ({
      ...row.exercise,
      media: row.mediaAsset ? mapMediaRow(row.mediaAsset) : null,
    }))

    return Response.json({ exercises: list })
  } catch (error) {
    console.error("[api/teacher/exercises GET]", error)
    return jsonError("Failed to fetch exercises.", 500)
  }
}

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  let body: ExerciseInputBody & { items?: ExerciseInputBody[] }
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  if (Array.isArray(body.items)) {
    if (body.items.length === 0) {
      return jsonError("No exercises provided to save.", 400)
    }
    const prepared: Array<typeof exercises.$inferInsert> = []
    for (const item of body.items) {
      const res = validateAndPrepareExerciseInsert(item, body.topicSlug, body.level)
      if (res.error || !res.value) {
        return jsonError(res.error ?? "Invalid exercise item.", 400)
      }
      prepared.push(res.value)
    }

    try {
      const inserted = await db.insert(exercises).values(prepared).returning()
      return Response.json({ exercises: inserted, count: inserted.length })
    } catch (error) {
      console.error("[api/teacher/exercises POST bulk]", error)
      return jsonError("Failed to save exercises.", 500)
    }
  }

  const single = validateAndPrepareExerciseInsert(body)
  if (single.error || !single.value) {
    return jsonError(single.error ?? "Invalid exercise payload.", 400)
  }

  try {
    const [inserted] = await db.insert(exercises).values(single.value).returning()
    return Response.json({ exercise: inserted })
  } catch (error) {
    console.error("[api/teacher/exercises POST]", error)
    return jsonError("Failed to create exercise.", 500)
  }
}

export async function PUT(request: Request) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  let body: ExerciseInputBody & { id?: string }
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  if (!body.id) {
    return jsonError("Exercise ID is required.", 400)
  }

  try {
    const updateData: Partial<typeof exercises.$inferInsert> = {
      updatedAt: new Date(),
    }

    const nextType = isValidExerciseType(body.exerciseType) ? body.exerciseType : undefined
    if (nextType) {
      updateData.exerciseType = nextType
    }

    if (body.prompt !== undefined) updateData.prompt = body.prompt.trim()

    const hasChoiceOptions = nextType === "multiple_choice" || nextType === "cambridge_reading"
    if (nextType && !hasChoiceOptions) {
      updateData.options = []
      updateData.correctAnswerIndex = 0
    } else if (Array.isArray(body.options)) {
      updateData.options = body.options.map(String)
    }

    if (hasChoiceOptions && typeof body.correctAnswerIndex === "number") {
      updateData.correctAnswerIndex = body.correctAnswerIndex
    } else if (!nextType && typeof body.correctAnswerIndex === "number") {
      updateData.correctAnswerIndex = body.correctAnswerIndex
    }

    if (body.payload !== undefined) {
      const targetType: ExerciseType = nextType ?? "flashcard"
      updateData.payload = normalizeExercisePayload(targetType, body.payload, {
        prompt: body.prompt,
        expectedAnswer: body.expectedAnswer,
        word: body.word,
        phonetic: body.phonetic,
        spanishTranslation: body.spanishTranslation,
        hint: body.hint,
      })
    }

    if (body.expectedAnswer !== undefined) {
      updateData.expectedAnswer = body.expectedAnswer.trim() || null
    }
    if (Array.isArray(body.acceptableAnswers)) {
      updateData.acceptableAnswers = body.acceptableAnswers
        .map((v) => String(v ?? "").trim())
        .filter(Boolean)
    }
    if (body.hint !== undefined) updateData.hint = body.hint.trim() || null
    if (body.explanation !== undefined) updateData.explanation = body.explanation.trim()
    if (body.word !== undefined) updateData.word = body.word.trim() || null
    if (body.phonetic !== undefined) updateData.phonetic = body.phonetic.trim() || null
    if (body.spanishTranslation !== undefined) {
      updateData.spanishTranslation = body.spanishTranslation.trim() || null
    }
    if (Array.isArray(body.tags)) {
      updateData.tags = sanitizeExerciseTags(body.tags, defaultTagsForLevel(body.level ?? "a2-key"))
    }
    if (body.difficulty !== undefined) updateData.difficulty = body.difficulty

    const [updated] = await db
      .update(exercises)
      .set(updateData)
      .where(eq(exercises.id, body.id))
      .returning()

    if (!updated) return jsonError("Exercise not found.", 404)
    return Response.json({ exercise: updated })
  } catch (error) {
    console.error("[api/teacher/exercises PUT]", error)
    return jsonError("Failed to update exercise.", 500)
  }
}

export async function DELETE(request: Request) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  const { searchParams } = new URL(request.url)
  const id = searchParams.get("id")
  if (!id) return jsonError("Exercise ID is required.", 400)

  try {
    await db.delete(exercises).where(eq(exercises.id, id))
    return Response.json({ ok: true })
  } catch (error) {
    console.error("[api/teacher/exercises DELETE]", error)
    return jsonError("Failed to delete exercise.", 500)
  }
}
