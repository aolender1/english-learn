import { and, desc, eq, inArray } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { examAssignments, exams, examSubmissions, userProfiles } from "@/lib/db/schema"
import {
  normalizeAntiCheatConfig,
  roundPoints,
  type ExamBlueprintRow,
  type ExamQuestionSnapshot,
  type ExamStatus,
} from "@/lib/exam-types"

export async function GET(
  _request: Request,
  context: { params: Promise<{ examId: string }> },
) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  const { examId } = await context.params

  try {
    const [exam] = await db
      .select()
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.teacherUserId, user.id)))
      .limit(1)

    if (!exam) return jsonError("Exam not found.", 404)

    const assignments = await db
      .select({ studentUserId: examAssignments.studentUserId })
      .from(examAssignments)
      .where(eq(examAssignments.examId, exam.id))

    const submissions = await db
      .select()
      .from(examSubmissions)
      .where(eq(examSubmissions.examId, exam.id))
      .orderBy(desc(examSubmissions.startedAt))

    const allStudentIds = Array.from(
      new Set([
        ...assignments.map((a) => a.studentUserId),
        ...submissions.map((s) => s.studentUserId),
      ]),
    )
    const profileMap = new Map<string, { email: string; name: string | null }>()
    if (allStudentIds.length > 0) {
      const profiles = await db
        .select({
          userId: userProfiles.userId,
          email: userProfiles.email,
          name: userProfiles.name,
        })
        .from(userProfiles)
        .where(inArray(userProfiles.userId, allStudentIds))
      for (const p of profiles) {
        profileMap.set(p.userId, { email: p.email, name: p.name })
      }
    }

    return Response.json({
      exam: {
        ...exam,
        assignedStudentIds: assignments.map((a) => a.studentUserId),
      },
      submissions: submissions.map((s) => ({
        ...s,
        studentEmail: profileMap.get(s.studentUserId)?.email ?? "",
        studentName: profileMap.get(s.studentUserId)?.name ?? null,
      })),
    })
  } catch (error) {
    console.error("[api/teacher/exams/[examId] GET]", error)
    return jsonError("Failed to fetch exam details.", 500)
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ examId: string }> },
) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  const { examId } = await context.params

  let body: {
    title?: string
    description?: string | null
    teacherNotes?: string | null
    blueprint?: ExamBlueprintRow[]
    questions?: ExamQuestionSnapshot[]
    durationMinutes?: number
    opensAt?: string | null
    closesAt?: string | null
    passPercent?: number
    promotionPercent?: number
    antiCheatConfig?: unknown
    status?: string
    assignedStudentIds?: string[]
  }
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  try {
    const [existing] = await db
      .select()
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.teacherUserId, user.id)))
      .limit(1)

    if (!existing) return jsonError("Exam not found.", 404)

    const updateData: Partial<typeof exams.$inferInsert> = {
      updatedAt: new Date(),
    }

    if (typeof body.title === "string" && body.title.trim()) {
      updateData.title = body.title.trim()
    }
    if (body.description !== undefined) updateData.description = body.description?.trim() || null
    if (body.teacherNotes !== undefined) updateData.teacherNotes = body.teacherNotes?.trim() || null
    if (Array.isArray(body.blueprint)) updateData.blueprint = body.blueprint

    if (Array.isArray(body.questions)) {
      const normalizedQuestions = body.questions.map((q, idx) => ({
        ...q,
        id: q.id || `eq_${idx + 1}`,
        orderIndex: idx,
        points: Math.max(0.5, roundPoints(Number(q.points) || 1)),
      }))
      updateData.questions = normalizedQuestions
      updateData.totalPoints = roundPoints(normalizedQuestions.reduce((acc, q) => acc + q.points, 0))
    }

    if (typeof body.durationMinutes === "number") {
      updateData.durationMinutes = Math.min(240, Math.max(5, Math.round(body.durationMinutes)))
    }
    if (body.opensAt !== undefined) {
      updateData.opensAt = body.opensAt ? new Date(body.opensAt) : null
    }
    if (body.closesAt !== undefined) {
      updateData.closesAt = body.closesAt ? new Date(body.closesAt) : null
    }
    const nextPass =
      typeof body.passPercent === "number"
        ? Math.min(99, Math.max(10, Math.round(body.passPercent)))
        : existing.passPercent
    const nextPromo =
      typeof body.promotionPercent === "number"
        ? Math.min(100, Math.max(nextPass + 1, Math.round(body.promotionPercent)))
        : Math.max(nextPass + 1, existing.promotionPercent)
    updateData.passPercent = nextPass
    updateData.promotionPercent = nextPromo

    if (body.antiCheatConfig !== undefined) {
      updateData.antiCheatConfig = normalizeAntiCheatConfig(body.antiCheatConfig)
    }
    if (body.status === "draft" || body.status === "published" || body.status === "closed") {
      updateData.status = body.status as ExamStatus
    }

    const [updated] = await db
      .update(exams)
      .set(updateData)
      .where(and(eq(exams.id, examId), eq(exams.teacherUserId, user.id)))
      .returning()

    if (Array.isArray(body.assignedStudentIds)) {
      const studentIds = Array.from(
        new Set(body.assignedStudentIds.map((s) => String(s).trim()).filter(Boolean)),
      )
      await db.delete(examAssignments).where(eq(examAssignments.examId, examId))
      if (studentIds.length > 0) {
        await db
          .insert(examAssignments)
          .values(
            studentIds.map((studentUserId) => ({
              examId,
              studentUserId,
            })),
          )
          .onConflictDoNothing()
      }
    }

    const assignments = await db
      .select({ studentUserId: examAssignments.studentUserId })
      .from(examAssignments)
      .where(eq(examAssignments.examId, examId))

    return Response.json({
      exam: {
        ...updated,
        assignedStudentIds: assignments.map((a) => a.studentUserId),
      },
    })
  } catch (error) {
    console.error("[api/teacher/exams/[examId] PUT]", error)
    return jsonError("Failed to update exam.", 500)
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ examId: string }> },
) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  const { examId } = await context.params

  try {
    const deleted = await db
      .delete(exams)
      .where(and(eq(exams.id, examId), eq(exams.teacherUserId, user.id)))
      .returning({ id: exams.id })

    if (deleted.length === 0) return jsonError("Exam not found.", 404)
    return Response.json({ success: true })
  } catch (error) {
    console.error("[api/teacher/exams/[examId] DELETE]", error)
    return jsonError("Failed to delete exam.", 500)
  }
}
