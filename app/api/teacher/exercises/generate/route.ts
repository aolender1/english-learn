import fs from "node:fs"
import path from "node:path"
import { and, eq } from "drizzle-orm"

import { db } from "@/lib/db"
import { exercises, topics as topicsTable } from "@/lib/db/schema"
import { getSessionUser, jsonError } from "@/lib/api-auth"
import { cefrLevels, type CefrLevel } from "@/lib/question-bank"
import { findTopic } from "@/lib/topics"
import {
  generateTopicExercisesDetailed,
  type CaptureMode,
  type ExerciseGenMode,
  type ExerciseGenTier,
  type InlineAudioInput,
  type InlineImageInput,
  type ListeningGenerationContext,
  type SpeakingGenerationContext,
} from "@/lib/gemini"
import { extractYoutubeVideoId } from "@/lib/exercise-payloads"
import { defaultTagsForLevel, getTrackMeta, sanitizeExerciseTags } from "@/lib/exercise-tags"
import {
  cumulativeVocabulary,
  parseVocabularyCsv,
  pickThemedVocabulary,
  vocabularyFileNames,
  type VocabularyEntry,
} from "@/lib/vocabulary"
import { difficultyForLevel } from "@/lib/practice-server"
import { findCachedMediaMap, mapMediaRow, normalizeConceptKey } from "@/lib/media-service"
import { extractVisualConcept } from "@/lib/noto-emoji"
import type { TopicTheoryData } from "@/lib/topics"

export const maxDuration = 60

const ALLOWED_GEN_MODES: readonly ExerciseGenMode[] = [
  "multiple_choice",
  "open_response",
  "mixed",
  "flashcard",
  "match_pairs",
  "word_scramble",
  "pronunciation",
  "interactive_mix",
  "cambridge_reading",
  "cambridge_listening",
  "cambridge_speaking",
  "cambridge_writing",
]

let vocabCache: Partial<Record<CefrLevel, VocabularyEntry[]>> | null = null

function getLoadedVocab(): Partial<Record<CefrLevel, VocabularyEntry[]>> {
  if (vocabCache) return vocabCache
  const dir = path.join(process.cwd(), "data", "vocabulary")
  const lists: Partial<Record<CefrLevel, VocabularyEntry[]>> = {}
  for (const [level, fileName] of Object.entries(vocabularyFileNames) as Array<[CefrLevel, string]>) {
    try {
      const content = fs.readFileSync(path.join(dir, fileName), "utf-8")
      lists[level] = parseVocabularyCsv(content, level)
    } catch {
      lists[level] = []
    }
  }
  vocabCache = lists
  return lists
}

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  let body: {
    topicSlug?: string
    level?: string
    count?: number
    mode?: string
    tier?: string
    runQa?: boolean
    previewOnly?: boolean
    teacherNotes?: string
    exerciseTheme?: string
    tags?: string[]
    captureMode?: string
    images?: Array<{ mimeType?: string; dataBase64?: string }>
    audioBase64?: { mimeType?: string; dataBase64?: string }
    listeningMeta?: {
      audioSource?: "upload" | "recording" | "youtube"
      audioUrl?: string
      youtubeUrl?: string
      startSec?: number
      endSec?: number
      maxPlays?: number
      transcript?: string
    }
    speakingMeta?: {
      speakingMode?: "guided_choices" | "photo_discussion"
      imageUrl?: string
    }
    excludePrompts?: string[]
  }
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  const mode: ExerciseGenMode = ALLOWED_GEN_MODES.includes(body.mode as ExerciseGenMode)
    ? (body.mode as ExerciseGenMode)
    : "multiple_choice"
  const captureMode: CaptureMode = body.captureMode === "similar" ? "similar" : "digitize"
  const teacherNotes = typeof body.teacherNotes === "string" ? body.teacherNotes.trim().slice(0, 1200) : ""
  const exerciseTheme = typeof body.exerciseTheme === "string" ? body.exerciseTheme.trim().slice(0, 250) : ""

  const inlineImages: InlineImageInput[] = []
  if (Array.isArray(body.images)) {
    for (const img of body.images.slice(0, 4)) {
      const mime = typeof img?.mimeType === "string" ? img.mimeType.trim().toLowerCase() : ""
      const rawB64 = typeof img?.dataBase64 === "string" ? img.dataBase64.replace(/^data:[^;]+;base64,/, "").trim() : ""
      if (!rawB64 || !["image/png", "image/jpeg", "image/webp"].includes(mime)) continue
      if (rawB64.length > 5_500_000) {
        return jsonError("Cada imagen debe pesar menos de 4 MB.", 400)
      }
      inlineImages.push({ mimeType: mime, data: rawB64 })
    }
  }

  let inlineAudio: InlineAudioInput | undefined
  if (body.audioBase64?.mimeType && body.audioBase64?.dataBase64) {
    const audioMime = body.audioBase64.mimeType.trim().toLowerCase()
    const rawAudio = body.audioBase64.dataBase64.replace(/^data:[^;]+;base64,/, "").trim()
    if (audioMime.startsWith("audio/") && rawAudio && rawAudio.length <= 5_500_000) {
      inlineAudio = { mimeType: audioMime, data: rawAudio }
    }
  }

  const lm = body.listeningMeta
  const listening: ListeningGenerationContext | undefined =
    mode === "cambridge_listening"
      ? {
          audioSource:
            lm?.audioSource === "recording" || lm?.audioSource === "youtube" || lm?.audioSource === "upload"
              ? lm.audioSource
              : "upload",
          audioUrl: typeof lm?.audioUrl === "string" && lm.audioUrl.trim() ? lm.audioUrl.trim() : undefined,
          youtubeUrl: typeof lm?.youtubeUrl === "string" && lm.youtubeUrl.trim() ? lm.youtubeUrl.trim() : undefined,
          youtubeVideoId:
            typeof lm?.youtubeUrl === "string" && lm.youtubeUrl.trim()
              ? extractYoutubeVideoId(lm.youtubeUrl) ?? undefined
              : undefined,
          startSec: typeof lm?.startSec === "number" && lm.startSec >= 0 ? Math.round(lm.startSec) : undefined,
          endSec: typeof lm?.endSec === "number" && lm.endSec >= 0 ? Math.round(lm.endSec) : undefined,
          maxPlays: typeof lm?.maxPlays === "number" && lm.maxPlays >= 0 ? Math.round(lm.maxPlays) : 2,
          transcript:
            typeof lm?.transcript === "string" && lm.transcript.trim() ? lm.transcript.trim() : undefined,
          inlineAudio,
        }
      : undefined

  const speaking: SpeakingGenerationContext | undefined =
    mode === "cambridge_speaking"
      ? {
          speakingMode:
            body.speakingMeta?.speakingMode === "photo_discussion"
              ? "photo_discussion"
              : "guided_choices",
          imageUrl:
            typeof body.speakingMeta?.imageUrl === "string" && body.speakingMeta.imageUrl.trim()
              ? body.speakingMeta.imageUrl.trim()
              : undefined,
        }
      : undefined

  const tier: ExerciseGenTier =
    body.tier === "lightweight" || body.tier === "heavy"
      ? body.tier
      : mode === "multiple_choice" && inlineImages.length === 0
      ? "lightweight"
      : "heavy"
  const runQa = body.runQa !== false
  const previewOnly = body.previewOnly === true

  const level = cefrLevels.find((item) => item.id === body.level)?.id
  if (!level) return jsonError("Unknown CEFR level.", 400)

  const catalogTopic = findTopic(body.topicSlug ?? "", level)
  const [dbTopic] = await db
    .select()
    .from(topicsTable)
    .where(and(eq(topicsTable.slug, body.topicSlug ?? ""), eq(topicsTable.level, level)))
    .limit(1)

  let topic = catalogTopic
  if (dbTopic) {
    topic = {
      slug: dbTopic.slug,
      level: dbTopic.level as CefrLevel,
      title: dbTopic.title,
      description: dbTopic.description ?? catalogTopic?.description ?? "",
      focus: dbTopic.focus ?? catalogTopic?.focus ?? "",
      theory: (dbTopic.theory as TopicTheoryData | null) ?? catalogTopic?.theory ?? null,
    }
  }
  if (!topic) return jsonError("Topic not found for this level.", 404)

  const count = Math.min(20, Math.max(1, body.count || 5))
  const resolvedTags = sanitizeExerciseTags(body.tags, defaultTagsForLevel(level))
  const primaryTrack = getTrackMeta(resolvedTags[0])
  const effectiveExerciseTheme =
    primaryTrack.id !== "general" && primaryTrack.promptContext
      ? exerciseTheme
        ? `${primaryTrack.label} (${exerciseTheme})`
        : primaryTrack.promptContext
      : exerciseTheme || undefined

  try {
    const [existingRows] = await Promise.all([
      db
        .select({ prompt: exercises.prompt })
        .from(exercises)
        .where(and(eq(exercises.topicSlug, topic.slug), eq(exercises.level, level))),
    ])
    const extraExclude = Array.isArray(body.excludePrompts)
      ? body.excludePrompts.map((p) => String(p ?? "").trim()).filter(Boolean)
      : []
    const existingPrompts = [...existingRows.map((r) => r.prompt).filter(Boolean), ...extraExclude]

    const vocabList = cumulativeVocabulary(level, getLoadedVocab())
    const pickedWords = pickThemedVocabulary(vocabList, exerciseTheme || undefined, 20)
    const levelCode = cefrLevels.find((item) => item.id === level)?.code ?? level

    const result = await generateTopicExercisesDetailed(
      count,
      level,
      levelCode,
      topic,
      pickedWords.map((w) => ({ english: w.english, spanish: w.spanish })),
      {
        mode,
        tier,
        runQa,
        existingPrompts,
        teacherNotes: teacherNotes || undefined,
        exerciseTheme: effectiveExerciseTheme,
        inlineImages,
        captureMode,
        listening,
        speaking,
      },
    )

    if (result.items.length === 0) {
      return jsonError("AI generation failed to produce valid exercises.", 502)
    }

    const extractedConcepts = result.items.map((item) => {
      const expected =
        item.expected_answer ??
        (item.exercise_type === "multiple_choice" || item.exercise_type === "cambridge_reading"
          ? item.options[item.correct_answer_index] ?? ""
          : "")
      const concept = extractVisualConcept(item.prompt, item.word, expected)
      return concept ? normalizeConceptKey(concept) : ""
    })
    const cachedMediaMap = await findCachedMediaMap(extractedConcepts)

    const newExercises = result.items.map((item, idx) => {
      const hasChoiceOptions =
        item.exercise_type === "multiple_choice" || item.exercise_type === "cambridge_reading"
      const conceptKey = extractedConcepts[idx]
      const matchedAsset = conceptKey ? cachedMediaMap.get(conceptKey) : undefined
      return {
        topicSlug: topic.slug,
        level,
        exerciseType: item.exercise_type,
        prompt: item.prompt,
        options: hasChoiceOptions ? item.options : [],
        correctAnswerIndex: hasChoiceOptions ? item.correct_answer_index : 0,
        expectedAnswer:
          item.expected_answer ??
          (hasChoiceOptions ? item.options[item.correct_answer_index] ?? "" : ""),
        acceptableAnswers: item.acceptable_answers ?? null,
        hint: item.hint ?? null,
        payload: item.payload ?? null,
        mediaAssetId: matchedAsset?.id ?? null,
        explanation: item.explanation,
        word: item.word,
        phonetic: item.phonetic,
        spanishTranslation: item.spanish_translation,
        tags: resolvedTags,
        difficulty: item.difficulty || difficultyForLevel(level),
        createdBy: "ai",
      }
    })

    if (previewOnly) {
      const previewItems = newExercises.map((item, idx) => {
        const conceptKey = extractedConcepts[idx]
        const matchedAsset = conceptKey ? cachedMediaMap.get(conceptKey) : undefined
        return {
          ...item,
          media: matchedAsset ? mapMediaRow(matchedAsset) : null,
        }
      })
      return Response.json({
        success: true,
        preview: true,
        requestedCount: count,
        count: previewItems.length,
        items: previewItems,
        modelUsed: result.modelUsed,
        qa: result.qa,
      })
    }

    const inserted = await db.insert(exercises).values(newExercises).returning()

    return Response.json({
      success: true,
      requestedCount: count,
      count: inserted.length,
      exercises: inserted,
      modelUsed: result.modelUsed,
      qa: result.qa,
    })
  } catch (error) {
    console.error("[api/teacher/exercises/generate POST]", error)
    const message =
      error instanceof Error && error.message.includes("GEMINI_API_KEY")
        ? "GEMINI_API_KEY is not configured on the server."
        : error instanceof Error
        ? error.message
        : "AI Generation failed."
    return jsonError(message, 500)
  }
}
