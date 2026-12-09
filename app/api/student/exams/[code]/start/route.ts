import { and, eq } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { examAssignments, exams, examSubmissions } from "@/lib/db/schema"
import { sanitizeQuestionsForStudent, type ExamQuestionSnapshot } from "@/lib/exam-types"

export async function POST(
  _request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const user = await getSessionUser()
  if (!user) {
    return jsonError("Iniciá sesión para rendir el examen.", 401)
  }

  const { code: rawCode } = await context.params
  const code = decodeURIComponent(rawCode).trim().toUpperCase()
  const serverNow = new Date()

  try {
    const [exam] = await db.select().from(exams).where(eq(exams.code, code)).limit(1)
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

    if (exam.status !== "published" && !isOwnerTeacher) {
      return jsonError("El examen no está habilitado.", 403)
    }

    const opensAt = exam.opensAt ? new Date(exam.opensAt) : null
    const closesAt = exam.closesAt ? new Date(exam.closesAt) : null

    if (opensAt && serverNow < opensAt && !isOwnerTeacher) {
      return jsonError("Todavía no llegó el horario de apertura del examen.", 403)
    }
    if (closesAt && serverNow > closesAt && !isOwnerTeacher) {
      return jsonError("La ventana horaria de este examen ya cerró.", 403)
    }

    const [existingSub] = await db
      .select()
      .from(examSubmissions)
      .where(and(eq(examSubmissions.examId, exam.id), eq(examSubmissions.studentUserId, user.id)))
      .limit(1)

    const allQuestions = Array.isArray(exam.questions)
      ? (exam.questions as ExamQuestionSnapshot[])
      : []

    if (existingSub) {
      if (existingSub.status !== "in_progress") {
        return jsonError("Ya entregaste este examen.", 409)
      }
      return Response.json({
        serverNow: serverNow.toISOString(),
        submission: existingSub,
        questions: sanitizeQuestionsForStudent(allQuestions),
      })
    }

    const durationDeadline = new Date(serverNow.getTime() + exam.durationMinutes * 60_000)
    const serverDeadlineAt =
      closesAt && closesAt < durationDeadline ? closesAt : durationDeadline

    const [created] = await db
      .insert(examSubmissions)
      .values({
        examId: exam.id,
        studentUserId: user.id,
        status: "in_progress",
        answers: {},
        earnedPoints: 0,
        totalPoints: exam.totalPoints,
        percentage: 0,
        gradeStatus: "failed",
        proctorEvents: [{ type: "exam_started", ts: serverNow.toISOString() }],
        violationsCount: 0,
        startedAt: serverNow,
        serverDeadlineAt,
      })
      .returning()

    return Response.json({
      serverNow: serverNow.toISOString(),
      submission: created,
      questions: sanitizeQuestionsForStudent(allQuestions),
    })
  } catch (error) {
    console.error("[api/student/exams/[code]/start POST]", error)
    return jsonError("No se pudo iniciar el examen.", 500)
  }
}
