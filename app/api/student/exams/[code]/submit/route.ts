import { and, eq } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { exams, examSubmissions } from "@/lib/db/schema"
import {
  computeGradeStatus,
  roundPoints,
  type ExamQuestionSnapshot,
  type ExamSubmissionAnswer,
  type ProctorEvent,
} from "@/lib/exam-types"
import type {
  CambridgeListeningPayload,
  CambridgeSpeakingPayload,
  CambridgeWritingPayload,
  MatchPairsPayload,
  WordScramblePayload,
} from "@/lib/exercise-payloads"
import { evaluateCambridgeWriting, evaluateOpenAnswer } from "@/lib/gemini-decisions"
import { findTopic } from "@/lib/topics"

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ")
}

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const user = await getSessionUser()
  if (!user) {
    return jsonError("Iniciá sesión para enviar el examen.", 401)
  }

  const { code: rawCode } = await context.params
  const code = decodeURIComponent(rawCode).trim().toUpperCase()
  const serverNow = new Date()

  let body: {
    answers?: Record<string, ExamSubmissionAnswer>
    autoSubmitted?: boolean
    reason?: string
  }
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  try {
    const [exam] = await db.select().from(exams).where(eq(exams.code, code)).limit(1)
    if (!exam) return jsonError("Examen no encontrado.", 404)

    const [sub] = await db
      .select()
      .from(examSubmissions)
      .where(and(eq(examSubmissions.examId, exam.id), eq(examSubmissions.studentUserId, user.id)))
      .limit(1)

    if (!sub) return jsonError("No iniciaste este examen todavía.", 400)
    if (sub.status !== "in_progress") {
      return Response.json({
        alreadySubmitted: true,
        questions: exam.questions,
        submission: sub,
      })
    }

    const questions = Array.isArray(exam.questions) ? (exam.questions as ExamQuestionSnapshot[]) : []
    const incomingAnswers = body.answers && typeof body.answers === "object" ? body.answers : {}
    const gradedAnswers: Record<string, ExamSubmissionAnswer> = {}
    let earnedPoints = 0
    let totalPoints = 0

    for (const q of questions) {
      const maxPoints = Math.max(0.5, roundPoints(Number(q.points) || 1))
      totalPoints += maxPoints
      const rawAns = incomingAnswers[q.id] ?? {}
      let pts = 0
      let isCorrect = false
      let evaluation: unknown = undefined

      if (q.exerciseType === "multiple_choice" || q.exerciseType === "cambridge_reading") {
        const picked =
          typeof rawAns.selectedIndex === "number" ? rawAns.selectedIndex : -1
        isCorrect = picked === q.correctAnswerIndex
        pts = isCorrect ? maxPoints : 0
      } else if (q.exerciseType === "cambridge_listening") {
        const payload = q.payload as CambridgeListeningPayload | null
        const subQs = Array.isArray(payload?.questions) ? payload.questions : []
        const subAnswers = rawAns.subAnswers ?? {}
        if (subQs.length > 0) {
          let rightSubs = 0
          for (const sq of subQs) {
            const val = subAnswers[sq.id]
            if (sq.options && sq.options.length > 0) {
              if (Number(val) === (sq.correctAnswerIndex ?? 0)) rightSubs++
            } else if (
              typeof val === "string" &&
              sq.expectedAnswer &&
              normalizeText(val) === normalizeText(sq.expectedAnswer)
            ) {
              rightSubs++
            }
          }
          pts = roundPoints((rightSubs / subQs.length) * maxPoints)
          isCorrect = rightSubs >= Math.ceil(subQs.length * 0.6)
        }
      } else if (q.exerciseType === "match_pairs") {
        const payload = q.payload as MatchPairsPayload | null
        const pairs = Array.isArray(payload?.pairs) ? payload.pairs : []
        const subAnswers = rawAns.subAnswers ?? {}
        if (rawAns.pairsMatched === true) {
          pts = maxPoints
          isCorrect = true
        } else if (pairs.length > 0) {
          let rightPairs = 0
          for (const p of pairs) {
            if (normalizeText(String(subAnswers[p.id] ?? "")) === normalizeText(p.right)) {
              rightPairs++
            }
          }
          pts = roundPoints((rightPairs / pairs.length) * maxPoints)
          isCorrect = rightPairs === pairs.length
        }
      } else if (q.exerciseType === "word_scramble") {
        const payload = q.payload as WordScramblePayload | null
        const expected = payload?.targetSentence || q.expectedAnswer || ""
        const text = typeof rawAns.textAnswer === "string" ? rawAns.textAnswer : ""
        isCorrect = Boolean(expected && normalizeText(text) === normalizeText(expected))
        pts = isCorrect ? maxPoints : 0
      } else if (q.exerciseType === "open_response") {
        const text = typeof rawAns.textAnswer === "string" ? rawAns.textAnswer.trim() : ""
        const expected = q.expectedAnswer ?? ""
        if (text && expected) {
          try {
            const topicTitle = findTopic(q.topicSlug, q.level)?.title ?? q.topicSlug
            const ev = await evaluateOpenAnswer({
              prompt: q.prompt,
              expectedAnswer: expected,
              acceptableAnswers: q.acceptableAnswers ?? [],
              studentAnswer: text,
              level: q.level,
              topicTitle,
            })
            evaluation = ev
            isCorrect = ev.isCorrect
            pts = ev.isCorrect ? maxPoints : ev.verdict === "almost" ? roundPoints(maxPoints * 0.5) : 0
          } catch {
            isCorrect = normalizeText(text) === normalizeText(expected)
            pts = isCorrect ? maxPoints : 0
          }
        }
      } else if (q.exerciseType === "cambridge_writing") {
        const payload = q.payload as CambridgeWritingPayload | null
        const text = typeof rawAns.textAnswer === "string" ? rawAns.textAnswer.trim() : ""
        if (text.length >= 10 && payload) {
          try {
            const topicTitle = findTopic(q.topicSlug, q.level)?.title ?? q.topicSlug
            const ev = await evaluateCambridgeWriting({
              payload,
              studentText: text,
              level: q.level,
              topicTitle,
            })
            evaluation = ev
            isCorrect = ev.passed
            pts = roundPoints((ev.percentage / 100) * maxPoints)
          } catch {
            pts = roundPoints(maxPoints * 0.5)
            isCorrect = true
          }
        }
      } else if (q.exerciseType === "cambridge_speaking") {
        const payload = q.payload as CambridgeSpeakingPayload | null
        if (payload?.speakingMode === "guided_choices" && payload.turns?.length) {
          const subAnswers = rawAns.subAnswers ?? {}
          let rightTurns = 0
          for (const t of payload.turns) {
            if (Number(subAnswers[t.id]) === t.correctIndex) rightTurns++
          }
          pts = roundPoints((rightTurns / payload.turns.length) * maxPoints)
          isCorrect = rightTurns >= Math.ceil(payload.turns.length * 0.6)
        } else if (rawAns.completed) {
          pts = maxPoints
          isCorrect = true
        }
      } else if (rawAns.completed) {
        pts = maxPoints
        isCorrect = true
      }

      earnedPoints += pts
      gradedAnswers[q.id] = {
        ...rawAns,
        isCorrect,
        earnedPoints: pts,
        maxPoints,
        evaluation,
      }
    }

    earnedPoints = roundPoints(earnedPoints)
    totalPoints = roundPoints(totalPoints)
    const percentage =
      totalPoints > 0 ? Math.min(100, Math.round((earnedPoints / totalPoints) * 100)) : 0
    const gradeStatus = computeGradeStatus(percentage, exam.passPercent, exam.promotionPercent)
    const prevEvents = Array.isArray(sub.proctorEvents) ? (sub.proctorEvents as ProctorEvent[]) : []
    const nextEvents: ProctorEvent[] = [
      ...prevEvents,
      {
        type: body.autoSubmitted ? "exam_auto_submitted" : "exam_submitted",
        ts: serverNow.toISOString(),
        detail: body.reason,
      },
    ]

    const [updated] = await db
      .update(examSubmissions)
      .set({
        status: body.autoSubmitted ? "auto_submitted" : "submitted",
        answers: gradedAnswers,
        earnedPoints,
        totalPoints,
        percentage,
        gradeStatus,
        proctorEvents: nextEvents,
        submittedAt: serverNow,
      })
      .where(eq(examSubmissions.id, sub.id))
      .returning()

    return Response.json({
      questions,
      submission: updated,
    })
  } catch (error) {
    console.error("[api/student/exams/[code]/submit POST]", error)
    return jsonError("Error al corregir el examen.", 500)
  }
}
