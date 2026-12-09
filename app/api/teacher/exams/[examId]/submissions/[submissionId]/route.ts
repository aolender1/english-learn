import { and, eq } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { exams, examSubmissions } from "@/lib/db/schema"
import {
  computeGradeStatus,
  roundPoints,
  type ExamQuestionSnapshot,
  type ExamSubmissionAnswer,
} from "@/lib/exam-types"

export async function PATCH(
  request: Request,
  context: { params: Promise<{ examId: string; submissionId: string }> },
) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  const { examId, submissionId } = await context.params

  let body: {
    teacherFeedback?: string | null
    overrides?: Record<string, number | null>
  }
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  try {
    const [exam] = await db
      .select()
      .from(exams)
      .where(and(eq(exams.id, examId), eq(exams.teacherUserId, user.id)))
      .limit(1)
    if (!exam) return jsonError("Exam not found.", 404)

    const [sub] = await db
      .select()
      .from(examSubmissions)
      .where(and(eq(examSubmissions.id, submissionId), eq(examSubmissions.examId, exam.id)))
      .limit(1)
    if (!sub) return jsonError("Submission not found.", 404)

    const questions = Array.isArray(exam.questions) ? (exam.questions as ExamQuestionSnapshot[]) : []
    const answers =
      sub.answers && typeof sub.answers === "object"
        ? { ...(sub.answers as Record<string, ExamSubmissionAnswer>) }
        : {}

    if (body.overrides && typeof body.overrides === "object") {
      for (const [qId, rawVal] of Object.entries(body.overrides)) {
        const q = questions.find((item) => item.id === qId)
        const existingAns = answers[qId] ?? {}
        const maxPts = q?.points ?? existingAns.maxPoints ?? 10
        if (rawVal === null) {
          answers[qId] = { ...existingAns, teacherOverridePoints: null }
        } else if (typeof rawVal === "number" && Number.isFinite(rawVal)) {
          const clamped = Math.min(maxPts, Math.max(0, roundPoints(rawVal)))
          answers[qId] = {
            ...existingAns,
            teacherOverridePoints: clamped,
            earnedPoints: clamped,
            isCorrect: clamped >= roundPoints(maxPts * 0.6),
          }
        }
      }
    }

    let earnedPoints = 0
    for (const q of questions) {
      const ans = answers[q.id]
      if (!ans) continue
      const pts =
        typeof ans.teacherOverridePoints === "number"
          ? ans.teacherOverridePoints
          : typeof ans.earnedPoints === "number"
          ? ans.earnedPoints
          : 0
      earnedPoints += pts
    }
    earnedPoints = roundPoints(earnedPoints)

    const totalPoints = roundPoints(
      exam.totalPoints > 0 ? exam.totalPoints : questions.reduce((s, q) => s + q.points, 0),
    )
    const percentage = totalPoints > 0 ? Math.min(100, Math.round((earnedPoints / totalPoints) * 100)) : 0
    const gradeStatus = computeGradeStatus(percentage, exam.passPercent, exam.promotionPercent)

    const [updated] = await db
      .update(examSubmissions)
      .set({
        status: "graded",
        answers,
        earnedPoints,
        totalPoints,
        percentage,
        gradeStatus,
        teacherFeedback:
          body.teacherFeedback !== undefined ? body.teacherFeedback?.trim() || null : sub.teacherFeedback,
      })
      .where(eq(examSubmissions.id, submissionId))
      .returning()

    return Response.json({ submission: updated })
  } catch (error) {
    console.error("[api/teacher/exams/[examId]/submissions/[submissionId] PATCH]", error)
    return jsonError("Failed to update submission.", 500)
  }
}
