import { and, eq } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { exams, examSubmissions } from "@/lib/db/schema"
import {
  normalizeAntiCheatConfig,
  PROCTOR_VIOLATION_TYPES,
  type ProctorEvent,
} from "@/lib/exam-types"

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const user = await getSessionUser()
  if (!user) {
    return jsonError("Authentication required.", 401)
  }

  const { code: rawCode } = await context.params
  const code = decodeURIComponent(rawCode).trim().toUpperCase()

  let body: { type?: string; detail?: string }
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  const eventType = typeof body.type === "string" ? body.type.trim().slice(0, 40) : ""
  if (!eventType) return jsonError("Proctor event type is required.", 400)

  try {
    const [exam] = await db.select().from(exams).where(eq(exams.code, code)).limit(1)
    if (!exam) return jsonError("Exam not found.", 404)

    const [sub] = await db
      .select()
      .from(examSubmissions)
      .where(and(eq(examSubmissions.examId, exam.id), eq(examSubmissions.studentUserId, user.id)))
      .limit(1)

    if (!sub || sub.status !== "in_progress") {
      return Response.json({ ignored: true })
    }

    const config = normalizeAntiCheatConfig(exam.antiCheatConfig)
    const prevEvents = Array.isArray(sub.proctorEvents) ? (sub.proctorEvents as ProctorEvent[]) : []
    const nextEvents: ProctorEvent[] = [
      ...prevEvents.slice(-80),
      {
        type: eventType,
        ts: new Date().toISOString(),
        detail: typeof body.detail === "string" ? body.detail.trim().slice(0, 200) : undefined,
      },
    ]

    const isViolation = PROCTOR_VIOLATION_TYPES.has(eventType)
    const nextViolations = sub.violationsCount + (isViolation ? 1 : 0)

    await db
      .update(examSubmissions)
      .set({
        proctorEvents: nextEvents,
        violationsCount: nextViolations,
      })
      .where(eq(examSubmissions.id, sub.id))

    return Response.json({
      violationsCount: nextViolations,
      maxViolations: config.maxViolations,
      shouldAutoSubmit: config.detectTabSwitch && nextViolations >= config.maxViolations,
    })
  } catch (error) {
    console.error("[api/student/exams/[code]/proctor POST]", error)
    return jsonError("Failed to record proctor event.", 500)
  }
}
