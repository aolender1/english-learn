import { and, eq } from "drizzle-orm"

import { jsonError, requireAuthorizedAiUser } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { exercises, practiceAttempts, practiceRounds, topics as topicsTable } from "@/lib/db/schema"
import { normalizeExercisePayload, type CambridgeWritingPayload } from "@/lib/exercise-payloads"
import { evaluateCambridgeWriting } from "@/lib/gemini-decisions"
import { cefrLevels, type CefrLevel } from "@/lib/question-bank"
import { findTopic } from "@/lib/topics"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  const auth = await requireAuthorizedAiUser()
  if (auth.errorResponse) return auth.errorResponse
  const user = auth.user

  let body: {
    roundId?: string | null
    exerciseId?: string
    studentText?: string
    level?: string
    topicSlug?: string
    payload?: unknown
    responseTimeMs?: number
  }
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  const studentText = typeof body.studentText === "string" ? body.studentText.trim() : ""
  if (studentText.length < 10) {
    return jsonError("Escribí al menos unas frases antes de evaluar tu Writing.", 400)
  }
  if (studentText.length > 4500) {
    return jsonError("El texto supera el límite máximo permitido (4500 caracteres).", 400)
  }

  const level = cefrLevels.find((item) => item.id === body.level)?.id
  if (!level) return jsonError("Unknown CEFR level.", 400)

  const topicSlug = typeof body.topicSlug === "string" ? body.topicSlug.trim() : ""
  if (!topicSlug) return jsonError("Topic slug is required.", 400)

  let rawPayload: unknown = body.payload
  let fallbackPrompt: string | undefined
  let fallbackExpected: string | null = null

  if (typeof body.exerciseId === "string" && UUID_REGEX.test(body.exerciseId)) {
    const [exRow] = await db
      .select({
        prompt: exercises.prompt,
        expectedAnswer: exercises.expectedAnswer,
        payload: exercises.payload,
      })
      .from(exercises)
      .where(eq(exercises.id, body.exerciseId))
      .limit(1)

    if (exRow) {
      fallbackPrompt = exRow.prompt
      fallbackExpected = exRow.expectedAnswer
      if (exRow.payload) {
        rawPayload = exRow.payload
      }
    }
  }

  const normalized = normalizeExercisePayload("cambridge_writing", rawPayload, {
    prompt: fallbackPrompt,
    expectedAnswer: fallbackExpected,
  }) as CambridgeWritingPayload | null

  if (!normalized) {
    return jsonError("No se encontró una consigna válida de Cambridge Writing.", 400)
  }

  let topicTitle = topicSlug
  const catalogTopic = findTopic(topicSlug, level)
  if (catalogTopic) {
    topicTitle = catalogTopic.title
  } else {
    const [dbTopic] = await db
      .select({ title: topicsTable.title })
      .from(topicsTable)
      .where(and(eq(topicsTable.slug, topicSlug), eq(topicsTable.level, level as CefrLevel)))
      .limit(1)
    if (dbTopic) topicTitle = dbTopic.title
  }

  try {
    const evaluation = await evaluateCambridgeWriting({
      payload: normalized,
      studentText,
      level,
      topicTitle,
    })

    let recorded = false
    if (
      user?.id &&
      typeof body.roundId === "string" &&
      UUID_REGEX.test(body.roundId) &&
      typeof body.exerciseId === "string" &&
      UUID_REGEX.test(body.exerciseId)
    ) {
      const [round] = await db
        .select({ id: practiceRounds.id })
        .from(practiceRounds)
        .where(
          and(
            eq(practiceRounds.id, body.roundId),
            eq(practiceRounds.userId, user.id),
            eq(practiceRounds.status, "active"),
          ),
        )
        .limit(1)

      if (round) {
        await db
          .insert(practiceAttempts)
          .values({
            userId: user.id,
            roundId: body.roundId,
            exerciseId: body.exerciseId,
            selectedAnswer: studentText,
            correctAnswer:
              normalized.modelAnswer ??
              `${normalized.taskKind} (${normalized.minWords}-${normalized.maxWords} words)`,
            isCorrect: evaluation.passed,
            evaluation,
            responseTimeMs:
              typeof body.responseTimeMs === "number" && Number.isFinite(body.responseTimeMs)
                ? Math.max(0, Math.round(body.responseTimeMs))
                : null,
          })
          .onConflictDoNothing()
        recorded = true
      }
    }

    return Response.json({
      evaluation,
      recorded,
    })
  } catch (error) {
    console.error("[api/practice/writing-evaluate POST]", error)
    return jsonError("No pudimos evaluar tu Writing en este momento.", 502)
  }
}
