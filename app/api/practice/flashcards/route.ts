import { and, eq } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { exercises, mediaAssets, topics as topicsTable } from "@/lib/db/schema"
import { buildAutoFlashcards } from "@/lib/exercise-payloads"
import { hasAdultOnlyTag, isValidExerciseTag } from "@/lib/exercise-tags"
import { mapMediaRow } from "@/lib/media-service"
import { cefrLevels, type CefrLevel } from "@/lib/question-bank"
import { findTopic, getDefaultTopicTheoryData, type TopicTheoryData } from "@/lib/topics"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const levelInput = searchParams.get("level") ?? ""
  const topicSlug = (searchParams.get("topicSlug") ?? "").trim()
  const rawTag = searchParams.get("tag")?.trim().toLowerCase() ?? ""
  const tag = rawTag && isValidExerciseTag(rawTag) ? rawTag : undefined
  const kidsModeParam =
    searchParams.get("kidsMode") === "true" || searchParams.get("theme") === "kids"

  const level = cefrLevels.find((item) => item.id === levelInput)?.id
  if (!level || !topicSlug) {
    return jsonError("Valid level and topicSlug parameters are required.", 400)
  }

  try {
    const catalogTopic = findTopic(topicSlug, level)
    const [user, [dbTopic], rows] = await Promise.all([
      getSessionUser().catch(() => null),
      db
        .select()
        .from(topicsTable)
        .where(and(eq(topicsTable.slug, topicSlug), eq(topicsTable.level, level)))
        .limit(1),
      db
        .select({
          exercise: exercises,
          mediaAsset: mediaAssets,
        })
        .from(exercises)
        .leftJoin(mediaAssets, eq(exercises.mediaAssetId, mediaAssets.id))
        .where(and(eq(exercises.topicSlug, topicSlug), eq(exercises.level, level))),
    ])

    const topic = dbTopic
      ? {
          slug: dbTopic.slug,
          level: dbTopic.level as CefrLevel,
          title: dbTopic.title,
          description: dbTopic.description ?? catalogTopic?.description ?? "",
          focus: dbTopic.focus ?? catalogTopic?.focus ?? "",
          theory: (dbTopic.theory as TopicTheoryData | null) ?? catalogTopic?.theory ?? null,
        }
      : catalogTopic

    if (!topic) {
      return jsonError("Topic not found.", 404)
    }

    const effectiveKidsMode =
      kidsModeParam ||
      (!tag &&
        user?.role === "student" &&
        Array.isArray(user.tags) &&
        user.tags.includes("kids") &&
        !hasAdultOnlyTag(user.tags))

    let filteredRows = rows
    if (tag) {
      const matched = rows.filter((item) => {
        const tags = item.exercise.tags
        return Array.isArray(tags) && tags.some((t) => String(t).toLowerCase() === tag)
      })
      filteredRows = matched.length > 0 ? matched : rows
    } else if (effectiveKidsMode) {
      const kidsTagged = rows.filter((item) => {
        const tags = item.exercise.tags
        return Array.isArray(tags) && tags.some((t) => String(t).toLowerCase() === "kids")
      })
      if (kidsTagged.length > 0) {
        filteredRows = kidsTagged
      } else {
        const kidFriendly = rows.filter((item) => !hasAdultOnlyTag(item.exercise.tags))
        filteredRows = kidFriendly.length > 0 ? kidFriendly : rows
      }
    }

    const theory = topic.theory ?? getDefaultTopicTheoryData(topic, level)

    const cards = buildAutoFlashcards({
      theory,
      exercises: filteredRows.map((r) => ({
        id: r.exercise.id,
        exerciseType: r.exercise.exerciseType,
        prompt: r.exercise.prompt,
        options: Array.isArray(r.exercise.options) ? (r.exercise.options as string[]).map(String) : [],
        correctAnswerIndex: r.exercise.correctAnswerIndex,
        expectedAnswer: r.exercise.expectedAnswer,
        word: r.exercise.word,
        phonetic: r.exercise.phonetic,
        spanishTranslation: r.exercise.spanishTranslation,
        explanation: r.exercise.explanation,
        payload: r.exercise.payload,
        media: r.mediaAsset ? mapMediaRow(r.mediaAsset) : null,
      })),
    })

    return Response.json({
      topic: { slug: topic.slug, title: topic.title, level },
      cards,
      total: cards.length,
    })
  } catch (error) {
    console.error("[api/practice/flashcards GET]", error)
    return jsonError("Failed to load flashcards.", 500)
  }
}
