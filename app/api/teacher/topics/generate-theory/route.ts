import { and, eq } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { topics as topicsTable } from "@/lib/db/schema"
import { generateTopicTheory } from "@/lib/gemini"
import { auditTopicTheory } from "@/lib/gemini-decisions"
import { cefrLevels, type CefrLevel } from "@/lib/question-bank"
import type { TopicDef } from "@/lib/topics"

export const maxDuration = 60

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  let body: {
    id?: string
    slug?: string
    level?: string
    title?: string
    description?: string
    focus?: string
    save?: boolean
  }
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  const levelDef = cefrLevels.find((l) => l.id === body.level)
  const title = typeof body.title === "string" ? body.title.trim() : ""
  if (!levelDef || !title) {
    return jsonError("Level y title son requeridos para generar la teoría.", 400)
  }

  const level = levelDef.id as CefrLevel
  const slug =
    body.slug?.trim() ||
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")

  const topicDef: TopicDef = {
    slug,
    level,
    title,
    description: typeof body.description === "string" ? body.description.trim() : "",
    focus: typeof body.focus === "string" ? body.focus.trim() : "",
  }

  try {
    let generated = await generateTopicTheory(topicDef, level, { tier: "heavy" })
    let qa = await auditTopicTheory(generated.theory, {
      level,
      levelCode: levelDef.code,
      title: topicDef.title,
      focus: topicDef.focus,
    })

    if (!qa.passed) {
      const retry = await generateTopicTheory(topicDef, level, {
        preferredModels: ["gemini-helium", "gemini-4-hydrogen", "gemini-3.5-flash-lite"],
      })
      const retryQa = await auditTopicTheory(retry.theory, {
        level,
        levelCode: levelDef.code,
        title: topicDef.title,
        focus: topicDef.focus,
      })
      const retryScore = retryQa.accuracyProb + retryQa.levelProb + retryQa.languageProb
      const firstScore = qa.accuracyProb + qa.levelProb + qa.languageProb
      if (retryScore >= firstScore) {
        generated = retry
        qa = retryQa
      }
    }

    if (body.save) {
      if (body.id) {
        await db
          .update(topicsTable)
          .set({ theory: generated.theory, updatedAt: new Date() })
          .where(eq(topicsTable.id, body.id))
      } else {
        await db
          .update(topicsTable)
          .set({ theory: generated.theory, updatedAt: new Date() })
          .where(and(eq(topicsTable.slug, slug), eq(topicsTable.level, level)))
      }
    }

    return Response.json({
      success: true,
      theory: generated.theory,
      modelUsed: generated.modelUsed,
      qa,
    })
  } catch (error) {
    console.error("[api/teacher/topics/generate-theory POST]", error)
    return jsonError(
      error instanceof Error ? error.message : "No se pudo generar la teoría del tema.",
      500,
    )
  }
}
