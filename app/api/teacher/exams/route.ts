import { desc, eq, inArray, sql } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { examAssignments, exams, examSubmissions } from "@/lib/db/schema"
import {
  generateExamCode,
  normalizeAntiCheatConfig,
  roundPoints,
  type ExamBlueprintRow,
  type ExamQuestionSnapshot,
  type ExamStatus,
} from "@/lib/exam-types"

export async function GET() {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  try {
    const examRows = await db
      .select()
      .from(exams)
      .where(eq(exams.teacherUserId, user.id))
      .orderBy(desc(exams.createdAt))

    const examIds = examRows.map((e) => e.id)
    const assignmentsMap = new Map<string, string[]>()
    const submissionsCountMap = new Map<string, number>()

    if (examIds.length > 0) {
      const assignmentRows = await db
        .select({
          examId: examAssignments.examId,
          studentUserId: examAssignments.studentUserId,
        })
        .from(examAssignments)
        .where(inArray(examAssignments.examId, examIds))

      for (const a of assignmentRows) {
        const list = assignmentsMap.get(a.examId) ?? []
        list.push(a.studentUserId)
        assignmentsMap.set(a.examId, list)
      }

      const subCounts = await db
        .select({
          examId: examSubmissions.examId,
          total: sql<number>`count(*)::int`,
        })
        .from(examSubmissions)
        .where(inArray(examSubmissions.examId, examIds))
        .groupBy(examSubmissions.examId)

      for (const sc of subCounts) {
        submissionsCountMap.set(sc.examId, Number(sc.total) || 0)
      }
    }

    return Response.json({
      exams: examRows.map((e) => {
        const assignedStudentIds = assignmentsMap.get(e.id) ?? []
        return {
          ...e,
          assignedStudentIds,
          assignedCount: assignedStudentIds.length,
          submissionCount: submissionsCountMap.get(e.id) ?? 0,
        }
      }),
    })
  } catch (error) {
    console.error("[api/teacher/exams GET]", error)
    return jsonError("Failed to fetch exams.", 500)
  }
}

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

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

  const title = typeof body.title === "string" ? body.title.trim() : ""
  if (!title) {
    return jsonError("El examen necesita un título.", 400)
  }

  const questions = Array.isArray(body.questions) ? body.questions : []
  if (questions.length === 0) {
    return jsonError("El examen debe incluir al menos 1 ejercicio generado.", 400)
  }

  const normalizedQuestions = questions.map((q, idx) => ({
    ...q,
    id: q.id || `eq_${idx + 1}`,
    orderIndex: idx,
    points: Math.max(0.5, roundPoints(Number(q.points) || 1)),
  }))
  const totalPoints = roundPoints(normalizedQuestions.reduce((acc, q) => acc + q.points, 0))

  const passPercent = Math.min(99, Math.max(10, Math.round(Number(body.passPercent) || 60)))
  const promotionPercent = Math.min(
    100,
    Math.max(passPercent + 1, Math.round(Number(body.promotionPercent) || 80)),
  )
  const durationMinutes = Math.min(240, Math.max(5, Math.round(Number(body.durationMinutes) || 45)))

  const opensAt = body.opensAt ? new Date(body.opensAt) : null
  const closesAt = body.closesAt ? new Date(body.closesAt) : null
  if (opensAt && Number.isNaN(opensAt.getTime())) {
    return jsonError("Fecha de apertura inválida.", 400)
  }
  if (closesAt && Number.isNaN(closesAt.getTime())) {
    return jsonError("Fecha de cierre inválida.", 400)
  }
  if (opensAt && closesAt && closesAt <= opensAt) {
    return jsonError("La fecha de cierre debe ser posterior a la apertura.", 400)
  }

  const status: ExamStatus =
    body.status === "published" || body.status === "closed" ? body.status : "draft"

  try {
    let code = generateExamCode()
    for (let i = 0; i < 4; i++) {
      const [dup] = await db.select({ id: exams.id }).from(exams).where(eq(exams.code, code)).limit(1)
      if (!dup) break
      code = generateExamCode()
    }

    const [created] = await db
      .insert(exams)
      .values({
        code,
        teacherUserId: user.id,
        title,
        description: body.description?.trim() || null,
        teacherNotes: body.teacherNotes?.trim() || null,
        blueprint: Array.isArray(body.blueprint) ? body.blueprint : [],
        questions: normalizedQuestions,
        totalPoints,
        durationMinutes,
        opensAt,
        closesAt,
        passPercent,
        promotionPercent,
        antiCheatConfig: normalizeAntiCheatConfig(body.antiCheatConfig),
        status,
      })
      .returning()

    const studentIds = Array.isArray(body.assignedStudentIds)
      ? Array.from(new Set(body.assignedStudentIds.map((s) => String(s).trim()).filter(Boolean)))
      : []

    if (studentIds.length > 0) {
      await db
        .insert(examAssignments)
        .values(
          studentIds.map((studentUserId) => ({
            examId: created.id,
            studentUserId,
          })),
        )
        .onConflictDoNothing()
    }

    return Response.json({
      exam: {
        ...created,
        assignedStudentIds: studentIds,
        assignedCount: studentIds.length,
        submissionCount: 0,
      },
    })
  } catch (error) {
    console.error("[api/teacher/exams POST]", error)
    return jsonError("Failed to create exam.", 500)
  }
}
