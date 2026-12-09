import { and, desc, eq, inArray, ne } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { examAssignments, exams, examSubmissions } from "@/lib/db/schema"

export async function GET() {
  const user = await getSessionUser()
  if (!user) {
    return jsonError("Authentication required.", 401)
  }

  const serverNow = new Date()

  try {
    const assignmentRows = await db
      .select({
        exam: exams,
        assignedAt: examAssignments.assignedAt,
      })
      .from(examAssignments)
      .innerJoin(exams, eq(examAssignments.examId, exams.id))
      .where(and(eq(examAssignments.studentUserId, user.id), ne(exams.status, "draft")))
      .orderBy(desc(exams.opensAt), desc(exams.createdAt))

    const examIds = assignmentRows.map((r) => r.exam.id)
    const submissionMap = new Map<string, typeof examSubmissions.$inferSelect>()

    if (examIds.length > 0) {
      const subs = await db
        .select()
        .from(examSubmissions)
        .where(
          and(
            eq(examSubmissions.studentUserId, user.id),
            inArray(examSubmissions.examId, examIds),
          ),
        )
      for (const s of subs) {
        submissionMap.set(s.examId, s)
      }
    }

    const list = assignmentRows.map(({ exam, assignedAt }) => {
      const sub = submissionMap.get(exam.id) ?? null
      const opensAt = exam.opensAt ? new Date(exam.opensAt) : null
      const closesAt = exam.closesAt ? new Date(exam.closesAt) : null

      let availability: "upcoming" | "available" | "in_progress" | "submitted" | "closed"
      if (sub && (sub.status === "submitted" || sub.status === "auto_submitted" || sub.status === "graded")) {
        availability = "submitted"
      } else if (sub && sub.status === "in_progress") {
        availability = closesAt && serverNow > closesAt ? "closed" : "in_progress"
      } else if (exam.status === "closed" || (closesAt && serverNow > closesAt)) {
        availability = "closed"
      } else if (opensAt && serverNow < opensAt) {
        availability = "upcoming"
      } else {
        availability = "available"
      }

      const opensInSec = opensAt ? Math.max(0, Math.floor((opensAt.getTime() - serverNow.getTime()) / 1000)) : null
      const closesInSec = closesAt ? Math.max(0, Math.floor((closesAt.getTime() - serverNow.getTime()) / 1000)) : null
      const questionCount = Array.isArray(exam.questions) ? exam.questions.length : 0

      return {
        id: exam.id,
        code: exam.code,
        title: exam.title,
        description: exam.description,
        totalPoints: exam.totalPoints,
        questionCount,
        durationMinutes: exam.durationMinutes,
        opensAt: opensAt?.toISOString() ?? null,
        closesAt: closesAt?.toISOString() ?? null,
        passPercent: exam.passPercent,
        promotionPercent: exam.promotionPercent,
        assignedAt: assignedAt.toISOString(),
        availability,
        opensInSec,
        closesInSec,
        submission: sub
          ? {
              status: sub.status,
              earnedPoints: sub.earnedPoints,
              totalPoints: sub.totalPoints,
              percentage: sub.percentage,
              gradeStatus: sub.gradeStatus,
              submittedAt: sub.submittedAt?.toISOString() ?? null,
            }
          : null,
      }
    })

    return Response.json({
      serverNow: serverNow.toISOString(),
      exams: list,
    })
  } catch (error) {
    console.error("[api/student/exams GET]", error)
    return jsonError("Failed to load assigned exams.", 500)
  }
}
