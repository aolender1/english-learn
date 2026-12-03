import { and, eq } from "drizzle-orm"

import aiModelsConfig from "@/config/ai-models.json"
import { db } from "@/lib/db"
import { topics as topicsTable } from "@/lib/db/schema"
import {
  buildInterpreterMission,
  buildPronunciationMission,
  buildSpeakingMission,
  DEFAULT_LIVE_VOICE,
  isValidLiveVoice,
  type LivePracticeMode,
  type SpeakingMission,
} from "@/lib/live-missions"
import { cefrLevels, type CefrLevel } from "@/lib/question-bank"
import { findTopic, type TopicDef, type TopicTheoryData } from "@/lib/topics"

const AUTH_TOKENS_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/auth_tokens"
export const LIVE_WS_BASE_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained"

export const LIVE_MODEL =
  process.env.GEMINI_LIVE_MODEL ??
  aiModelsConfig.tasks.live?.primaryModel ??
  "gemini-4-live"

export const LIVE_FALLBACK_MODELS: string[] =
  aiModelsConfig.tasks.live?.fallbackModels ?? ["gemini-3.8-live"]

export const LIVE_TRANSLATE_MODEL =
  process.env.GEMINI_LIVE_TRANSLATE_MODEL ??
  aiModelsConfig.tasks.liveTranslate?.primaryModel ??
  "gemini-4-live-translate"

export const LIVE_TRANSLATE_FALLBACK_MODELS: string[] =
  aiModelsConfig.tasks.liveTranslate?.fallbackModels ?? ["gemini-3.5-live-translate-preview"]

export async function resolveTopicForLive(
  levelInput: string,
  topicSlugInput: string,
): Promise<{ level: CefrLevel; topic: TopicDef } | null> {
  const level = cefrLevels.find((item) => item.id === levelInput)?.id
  if (!level) return null

  const slug = topicSlugInput.trim()
  if (!slug) return null

  let topic = findTopic(slug, level)
  if (topic) return { level, topic }

  const [dbTopic] = await db
    .select()
    .from(topicsTable)
    .where(and(eq(topicsTable.slug, slug), eq(topicsTable.level, level)))
    .limit(1)

  if (!dbTopic) return null

  topic = {
    slug: dbTopic.slug,
    level: dbTopic.level as CefrLevel,
    title: dbTopic.title,
    description: dbTopic.description ?? "",
    focus: dbTopic.focus ?? "",
    theory: (dbTopic.theory as TopicTheoryData | null) ?? null,
    enabled: dbTopic.enabled,
  }
  return { level, topic }
}

export async function resolveMissionFromStoredSession(params: {
  level: string
  topicSlug: string
  missionTitle: string
  missionGoal: string
  studentName?: string | null
}): Promise<SpeakingMission> {
  const mode: LivePracticeMode = params.missionTitle.toLowerCase().includes("intérprete")
    ? "interpreter"
    : params.missionTitle.toLowerCase().includes("pronunciación") ||
      params.missionTitle.toLowerCase().includes("repetilo conmigo")
    ? "pronunciation"
    : "conversation"

  const resolved = await resolveTopicForLive(params.level, params.topicSlug)
  if (resolved) {
    if (mode === "pronunciation") {
      return buildPronunciationMission({
        level: resolved.level,
        topic: resolved.topic,
        studentName: params.studentName,
      })
    }
    if (mode === "interpreter") {
      return buildInterpreterMission({
        level: resolved.level,
        topic: resolved.topic,
        studentName: params.studentName,
      })
    }
    return buildSpeakingMission({
      level: resolved.level,
      topic: resolved.topic,
      studentName: params.studentName,
    })
  }

  const fallbackLevel: CefrLevel =
    cefrLevels.find((item) => item.id === params.level)?.id ?? "b1-preliminary"
  return buildSpeakingMission({
    level: fallbackLevel,
    topic: {
      slug: params.topicSlug,
      level: fallbackLevel,
      title: params.missionTitle.replace(/^Misión oral:\s*/i, "") || params.topicSlug,
      description: params.missionGoal,
      focus: params.missionGoal,
    },
    studentName: params.studentName,
  })
}

export async function createLiveEphemeralToken(params: {
  mission: SpeakingMission
  voiceName?: string
  mode?: LivePracticeMode
}): Promise<{ token: string; model: string; voiceName: string; expiresAt: string; wsBaseUrl: string }> {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured")
  }

  const mode: LivePracticeMode = params.mode ?? params.mission.mode ?? "conversation"
  const isInterpreter = mode === "interpreter"

  const voiceName =
    params.voiceName && isValidLiveVoice(params.voiceName) ? params.voiceName : DEFAULT_LIVE_VOICE
  const expireTime = new Date(Date.now() + 15 * 60 * 1000).toISOString()
  const newSessionExpireTime = new Date(Date.now() + 2 * 60 * 1000).toISOString()

  const modelsToTry = isInterpreter
    ? Array.from(new Set([LIVE_TRANSLATE_MODEL, ...LIVE_TRANSLATE_FALLBACK_MODELS].filter(Boolean)))
    : Array.from(new Set([LIVE_MODEL, ...LIVE_FALLBACK_MODELS].filter(Boolean)))
  let lastError: Error | null = null

  for (let i = 0; i < modelsToTry.length; i++) {
    const candidateModel = modelsToTry[i]
    const isLast = i === modelsToTry.length - 1
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 15_000)

    const bidiGenerateContentSetup = isInterpreter
      ? {
          model: `models/${candidateModel}`,
          generationConfig: {
            responseModalities: ["AUDIO"],
            translationConfig: {
              targetLanguageCode: "en",
              echoTargetLanguage: true,
            },
          },
          systemInstruction: {
            parts: [{ text: params.mission.systemInstruction }],
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        }
      : {
          model: `models/${candidateModel}`,
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
          systemInstruction: {
            parts: [{ text: params.mission.systemInstruction }],
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        }

    try {
      const res = await fetch(AUTH_TOKENS_ENDPOINT, {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          uses: 1,
          expireTime,
          newSessionExpireTime,
          bidiGenerateContentSetup,
        }),
        signal: controller.signal,
      })

      const data = (await res.json().catch(() => ({}))) as {
        name?: string
        error?: { message?: string; status?: string; code?: number }
      }

      if (res.ok && data.name) {
        return {
          token: data.name,
          model: candidateModel,
          voiceName,
          expiresAt: expireTime,
          wsBaseUrl: LIVE_WS_BASE_URL,
        }
      }

      const msg = data.error?.message || `Live auth token request failed (${res.status})`
      lastError = new Error(msg)
      const shouldFallback =
        !isLast && (res.status === 400 || res.status === 404 || res.status === 429 || res.status === 503)
      if (!shouldFallback) {
        throw lastError
      }
      console.warn(`[live-server] Model "${candidateModel}" token creation failed (${res.status}), falling back:`, msg)
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("Live auth token request failed")
      if (isLast) throw lastError
    } finally {
      clearTimeout(timeout)
    }
  }

  throw lastError ?? new Error("Live auth token request failed")
}
