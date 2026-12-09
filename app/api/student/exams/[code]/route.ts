import { and, eq } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { examAssignments, exams, examSubmissions } from "@/lib/db/schema"
import {
  normalizeAntiCheatConfig,
  sanitizeQuestionsForStudent,
  type ExamQuestionSnapshot,
} from "@/lib/exam-types"

export async function GET(
  _request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const user = await getSessionUser()
  if (!user) {
    return jsonError("Iniciá sesión para acceder al examen.", 401)
  }

  const { code: rawCode } = await context.params
  const code = decodeURIComponent(rawCode).trim().toUpperCase()
  const serverNow = new Date()

  try {
    const [exam] = await db
      .select()
      .from(exams)
      .where(eq(exams.code, code))
      .limit(1)

    if (!exam) return jsonError("Examen no encontrado.", 404)

    const isOwnerTeacher = user.role === "teacher" && exam.teacherUserId === user.id

    const [assignment] = await db
      .select({ id: examAssignments.id })
      .from(examAssignments)
      .where(and(eq(examAssignments.examId, exam.id), eq(examAssignments.studentUserId, user.id)))
      .limit(1)

    if (!assignment && !isOwnerTeacher) {
      return jsonError("No estás asignado a este examen privado.", 403)
    }

    if (exam.status === "draft" && !isOwnerTeacher) {
      return jsonError("Este examen todavía está en borrador.", 403)
    }

    const [sub] = await db
      .select()
      .from(examSubmissions)
      .where(and(eq(examSubmissions.examId, exam.id), eq(examSubmissions.studentUserId, user.id)))
      .limit(1)

    const opensAt = exam.opensAt ? new Date(exam.opensAt) : null
    const closesAt = exam.closesAt ? new Date(exam.closesAt) : null
    const isUpcoming = Boolean(opensAt && serverNow < opensAt && !isOwnerTeacher)
    const isClosed = Boolean(
      (exam.status === "closed" || (closesAt && serverNow > closesAt)) &&
        !isOwnerTeacher &&
        (!sub || sub.status === "in_progress"),
    )

    const allQuestions = Array.isArray(exam.questions)
      ? (exam.questions as ExamQuestionSnapshot[])
      : []

    const isFinished =
      sub &&
      (sub.status === "submitted" || sub.status === "auto_submitted" || sub.status === "graded")

    const meta = {
      id: exam.id,
      code: exam.code,
      title: exam.title,
      description: exam.description,
      totalPoints: exam.totalPoints,
      questionCount: allQuestions.length,
      durationMinutes: exam.durationMinutes,
      opensAt: opensAt?.toISOString() ?? null,
      closesAt: closesAt?.toISOString() ?? null,
      passPercent: exam.passPercent,
      promotionPercent: exam.promotionPercent,
      antiCheatConfig: normalizeAntiCheatConfig(exam.antiCheatConfig),
      status: exam.status,
    }

    if (isUpcoming) {
      return Response.json({
        serverNow: serverNow.toISOString(),
        phase: "upcoming",
        exam: meta,
        studentEmail: user.email,
        questions: [],
        submission: null,
      })
    }

    if (isFinished) {
      return Response.json({
        serverNow: serverNow.toISOString(),
        phase: "completed",
        exam: meta,
        studentEmail: user.email,
        questions: allQuestions,
        submission: sub,
      })
    }

    if (isClosed) {
      return Response.json({
        serverNow: serverNow.toISOString(),
        phase: "closed",
        exam: meta,
        studentEmail: user.email,
        questions: [],
        submission: sub ?? null,
      })
    }

    return Response.json({
      serverNow: serverNow.toISOString(),
      phase: sub?.status === "in_progress" ? "in_progress" : "lobby",
      exam: meta,
      studentEmail: user.email,
      questions: sub?.status === "in_progress" ? sanitizeQuestionsForStudent(allQuestions) : [],
      submission: sub ?? null,
    })
  } catch (error) {
    console.error("[api/student/exams/[code] GET]", error)
    return jsonError("Error al cargar el examen.", 500)
  }
}
