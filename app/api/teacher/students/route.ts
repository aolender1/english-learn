import { and, desc, eq, inArray, sql } from "drizzle-orm"

import { db } from "@/lib/db"
import {
  exams,
  examSubmissions,
  practiceAttempts,
  practiceRounds,
  studentInvitations,
  teacherStudents,
  userProfiles,
} from "@/lib/db/schema"
import { getSessionUser, jsonError } from "@/lib/api-auth"

export async function GET() {
  const user = await getSessionUser()
  if (!user) return jsonError("Sign in required.", 401)
  if (user.role !== "teacher") return jsonError("Only teachers can view this data.", 403)

  const invitations = await db
    .select({
      id: studentInvitations.id,
      email: studentInvitations.email,
      status: studentInvitations.status,
      createdAt: studentInvitations.createdAt,
      acceptedAt: studentInvitations.acceptedAt,
    })
    .from(studentInvitations)
    .where(eq(studentInvitations.teacherUserId, user.id))
    .orderBy(desc(studentInvitations.createdAt))

  const students = await db
    .select({
      userId: userProfiles.userId,
      email: userProfiles.email,
      name: userProfiles.name,
      status: userProfiles.status,
      tags: teacherStudents.tags,
      joined: teacherStudents.createdAt,
    })
    .from(teacherStudents)
    .innerJoin(userProfiles, eq(userProfiles.userId, teacherStudents.studentUserId))
    .where(eq(teacherStudents.teacherUserId, user.id))
    .orderBy(desc(teacherStudents.createdAt))

  const ids = students.map((student) => student.userId)

  type Stats = {
    sessions: number
    totalAnswers: number
    correctAnswers: number
    lastActivity: string | null
    lastLevel: string | null
    examsSubmitted: number
    avgExamPercent: number | null
    examViolations: number
  }
  const stats = new Map<string, Stats>()
  for (const id of ids) {
    stats.set(id, {
      sessions: 0,
      totalAnswers: 0,
      correctAnswers: 0,
      lastActivity: null,
      lastLevel: null,
      examsSubmitted: 0,
      avgExamPercent: null,
      examViolations: 0,
    })
  }

  if (ids.length > 0) {
    const roundStats = await db
      .select({
        userId: practiceRounds.userId,
        completed: sql<number>`count(*) filter (where ${practiceRounds.status} = 'completed')`,
        lastRound: sql<string | null>`max(${practiceRounds.completedAt})`,
      })
      .from(practiceRounds)
      .where(inArray(practiceRounds.userId, ids))
      .groupBy(practiceRounds.userId)

    for (const row of roundStats) {
      const entry = stats.get(row.userId)
      if (!entry) continue
      entry.sessions = Number(row.completed ?? 0)
      if (row.lastRound && (!entry.lastActivity || new Date(row.lastRound) > new Date(entry.lastActivity))) {
        entry.lastActivity = row.lastRound
      }
    }

    const recentRounds = await db
      .select({
        userId: practiceRounds.userId,
        level: practiceRounds.level,
      })
      .from(practiceRounds)
      .where(inArray(practiceRounds.userId, ids))
      .orderBy(desc(practiceRounds.startedAt))

    for (const row of recentRounds) {
      const entry = stats.get(row.userId)
      if (entry && !entry.lastLevel) {
        entry.lastLevel = row.level
      }
    }

    const attemptStats = await db
      .select({
        userId: practiceAttempts.userId,
        answered: sql<number>`count(*)`,
        correct: sql<number>`sum(case when ${practiceAttempts.isCorrect} then 1 else 0 end)`,
        lastAttempt: sql<string | null>`max(${practiceAttempts.answeredAt})`,
      })
      .from(practiceAttempts)
      .where(inArray(practiceAttempts.userId, ids))
      .groupBy(practiceAttempts.userId)

    for (const row of attemptStats) {
      const entry = stats.get(row.userId)
      if (!entry) continue
      entry.totalAnswers = Number(row.answered ?? 0)
      entry.correctAnswers = Number(row.correct ?? 0)
      if (row.lastAttempt && (!entry.lastActivity || new Date(row.lastAttempt) > new Date(entry.lastActivity))) {
        entry.lastActivity = row.lastAttempt
      }
    }

    const examSubs = await db
      .select({
        userId: examSubmissions.studentUserId,
        status: examSubmissions.status,
        percentage: examSubmissions.percentage,
        violationsCount: examSubmissions.violationsCount,
        submittedAt: examSubmissions.submittedAt,
      })
      .from(examSubmissions)
      .innerJoin(exams, eq(examSubmissions.examId, exams.id))
      .where(and(eq(exams.teacherUserId, user.id), inArray(examSubmissions.studentUserId, ids)))

    const percentAccMap = new Map<string, number[]>()
    for (const row of examSubs) {
      const entry = stats.get(row.userId)
      if (!entry) continue
      entry.examViolations += Number(row.violationsCount ?? 0)
      if (row.status === "submitted" || row.status === "auto_submitted" || row.status === "graded") {
        entry.examsSubmitted++
        const list = percentAccMap.get(row.userId) ?? []
        list.push(Number(row.percentage ?? 0))
        percentAccMap.set(row.userId, list)
      }
      if (
        row.submittedAt &&
        (!entry.lastActivity || new Date(row.submittedAt) > new Date(entry.lastActivity))
      ) {
        entry.lastActivity = row.submittedAt.toISOString()
      }
    }
    for (const [uid, pcts] of percentAccMap.entries()) {
      const entry = stats.get(uid)
      if (entry && pcts.length > 0) {
        entry.avgExamPercent = Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length)
      }
    }
  }

  return Response.json({
    invitations,
    students: students.map((student) => ({
      ...student,
      tags: Array.isArray(student.tags)
        ? student.tags.map((t) => String(t ?? "").trim()).filter(Boolean)
        : [],
      ...stats.get(student.userId)!,
    })),
  })
}
