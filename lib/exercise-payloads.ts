import type { QuestionMedia } from "./question-bank"
import { findNotoMatchForExercise } from "./noto-emoji"
import type { TopicTheoryData } from "./topics"

export const ALL_EXERCISE_TYPES = [
  "multiple_choice",
  "open_response",
  "flashcard",
  "match_pairs",
  "word_scramble",
  "pronunciation",
  "cambridge_reading",
  "cambridge_listening",
  "cambridge_speaking",
  "cambridge_writing",
] as const

export type ExerciseType = (typeof ALL_EXERCISE_TYPES)[number]

export type FlashcardPayload = {
  front: string
  back: string
  exampleEn?: string
  exampleEs?: string
  phonetic?: string
  category?: string
}

export type MatchPairItem = {
  id: string
  left: string
  right: string
  emoji?: string
}

export type MatchPairsPayload = {
  pairs: MatchPairItem[]
  pairKind?: "en_es" | "grammar" | "sentence_halves"
}

export type WordScramblePayload = {
  tokens: string[]
  targetSentence: string
  spanishClue?: string
}

export type PronunciationPayload = {
  targetPhrase: string
  phonetic?: string
  spanishMeaning?: string
  focusSound?: string
  slowTipsEs?: string
}

export type CambridgeReadingArtifactType =
  | "phone_sms"
  | "email"
  | "sign_notice"
  | "ad_blurb"
  | "passage"

export type CambridgeReadingPayload = {
  partLabel?: string
  artifactType: CambridgeReadingArtifactType
  artifactTitle?: string
  sender?: string
  recipient?: string
  subject?: string
  body: string
  footerNote?: string
  questionStem?: string
  sourceImageUrl?: string
}

export type CambridgeListeningQuestion = {
  id: string
  prompt: string
  options?: string[]
  correctAnswerIndex?: number
  expectedAnswer?: string
  explanation?: string
}

export type CambridgeListeningPayload = {
  partLabel?: string
  audioSource: "upload" | "recording" | "youtube"
  audioUrl?: string
  youtubeUrl?: string
  youtubeVideoId?: string
  startSec?: number
  endSec?: number
  maxPlays?: number
  transcript?: string
  questions: CambridgeListeningQuestion[]
}

export type CambridgeSpeakingTurn = {
  id: string
  question: string
  options: string[]
  correctIndex: number
  explanation?: string
}

export type CambridgeSpeakingPayload = {
  partLabel?: string
  speakingMode: "guided_choices" | "photo_discussion"
  imageUrl?: string
  visualAnalysis?: string
  rememberTips?: string[]
  starterPhrases?: string[]
  followUpQuestions?: string[]
  turns?: CambridgeSpeakingTurn[]
}

export type CambridgeWritingPayload = {
  partLabel?: string
  taskKind: "email" | "story" | "article" | "essay" | "review"
  stimulusTitle?: string
  stimulusSender?: string
  stimulusBody: string
  annotations?: string[]
  checklist: string[]
  minWords: number
  maxWords: number
  modelAnswer?: string
}

export type ExercisePayload =
  | FlashcardPayload
  | MatchPairsPayload
  | WordScramblePayload
  | PronunciationPayload
  | CambridgeReadingPayload
  | CambridgeListeningPayload
  | CambridgeSpeakingPayload
  | CambridgeWritingPayload

export const EXERCISE_TYPE_LABELS: Record<ExerciseType, { es: string; shortEs: string }> = {
  multiple_choice: { es: "Opción múltiple", shortEs: "OPCIÓN MÚLTIPLE" },
  open_response: { es: "Respuesta abierta", shortEs: "ABIERTA" },
  flashcard: { es: "Flashcard", shortEs: "FLASHCARD" },
  match_pairs: { es: "Conectar pares", shortEs: "CONECTAR" },
  word_scramble: { es: "Armar oración", shortEs: "ORDENAR" },
  pronunciation: { es: "Pronunciación", shortEs: "PRONUNCIACIÓN" },
  cambridge_reading: { es: "Cambridge Trainer - Reading", shortEs: "CAMBRIDGE READING" },
  cambridge_listening: { es: "Cambridge Trainer - Listening", shortEs: "CAMBRIDGE LISTENING" },
  cambridge_speaking: { es: "Cambridge Trainer - Speaking", shortEs: "CAMBRIDGE SPEAKING" },
  cambridge_writing: { es: "Cambridge Trainer - Writing", shortEs: "CAMBRIDGE WRITING" },
}

export function isValidExerciseType(value: unknown): value is ExerciseType {
  return typeof value === "string" && (ALL_EXERCISE_TYPES as readonly string[]).includes(value)
}

export function isInteractiveZeroAiType(type: ExerciseType): boolean {
  return (
    type === "multiple_choice" ||
    type === "match_pairs" ||
    type === "word_scramble" ||
    type === "flashcard" ||
    type === "cambridge_reading" ||
    type === "cambridge_listening"
  )
}

export function splitSentenceToScrambleTokens(sentence: string): string[] {
  const cleaned = sentence.trim().replace(/\s+/g, " ")
  if (!cleaned) return []
  return cleaned.split(" ").filter(Boolean)
}

export function shuffleScrambleTokens(tokens: string[]): string[] {
  if (tokens.length <= 1) return [...tokens]
  const next = [...tokens]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  const sameOrder = next.every((tok, idx) => tok === tokens[idx])
  if (sameOrder && next.length >= 2) {
    ;[next[0], next[next.length - 1]] = [next[next.length - 1], next[0]]
  }
  return next
}

export function extractYoutubeVideoId(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed
  try {
    const url = new URL(trimmed)
    const host = url.hostname.replace(/^www\./, "").toLowerCase()
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0]
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null
    }
    if (host.endsWith("youtube.com") || host.endsWith("youtube-nocookie.com")) {
      const v = url.searchParams.get("v")
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v
      const segments = url.pathname.split("/").filter(Boolean)
      const markerIdx = segments.findIndex((s) => s === "embed" || s === "shorts" || s === "live" || s === "v")
      if (markerIdx >= 0 && segments[markerIdx + 1]) {
        const candidate = segments[markerIdx + 1]
        return /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null
      }
    }
  } catch {
    const regexMatch = trimmed.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([a-zA-Z0-9_-]{11})/)
    if (regexMatch?.[1]) return regexMatch[1]
  }
  return null
}

export function normalizeExercisePayload(
  type: ExerciseType,
  raw: unknown,
  fallback?: {
    prompt?: string
    expectedAnswer?: string | null
    word?: string | null
    phonetic?: string | null
    spanishTranslation?: string | null
    hint?: string | null
  },
): ExercisePayload | null {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}

  if (type === "flashcard") {
    const front =
      (typeof obj.front === "string" ? obj.front.trim() : "") ||
      fallback?.word?.trim() ||
      fallback?.expectedAnswer?.trim() ||
      fallback?.prompt?.trim() ||
      ""
    const back =
      (typeof obj.back === "string" ? obj.back.trim() : "") ||
      fallback?.spanishTranslation?.trim() ||
      ""
    if (!front || !back) return null
    return {
      front,
      back,
      exampleEn: typeof obj.exampleEn === "string" && obj.exampleEn.trim() ? obj.exampleEn.trim() : undefined,
      exampleEs: typeof obj.exampleEs === "string" && obj.exampleEs.trim() ? obj.exampleEs.trim() : undefined,
      phonetic:
        (typeof obj.phonetic === "string" && obj.phonetic.trim()) ||
        fallback?.phonetic?.trim() ||
        undefined,
      category: typeof obj.category === "string" && obj.category.trim() ? obj.category.trim() : undefined,
    }
  }

  if (type === "match_pairs") {
    const rawPairs = Array.isArray(obj.pairs) ? obj.pairs : []
    const pairs: MatchPairItem[] = []
    rawPairs.forEach((p, idx) => {
      if (!p || typeof p !== "object") return
      const rec = p as Record<string, unknown>
      const left = typeof rec.left === "string" ? rec.left.trim() : ""
      const right = typeof rec.right === "string" ? rec.right.trim() : ""
      if (!left || !right) return
      const emoji = typeof rec.emoji === "string" && rec.emoji.trim() ? rec.emoji.trim() : undefined
      const id = typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `pair_${idx + 1}`
      pairs.push({ id, left, right, emoji })
    })
    if (pairs.length < 2) return null
    const pairKind =
      obj.pairKind === "grammar" || obj.pairKind === "sentence_halves" || obj.pairKind === "en_es"
        ? obj.pairKind
        : "en_es"
    return { pairs: pairs.slice(0, 8), pairKind }
  }

  if (type === "word_scramble") {
    const targetSentence =
      (typeof obj.targetSentence === "string" ? obj.targetSentence.trim() : "") ||
      fallback?.expectedAnswer?.trim() ||
      ""
    if (!targetSentence) return null
    const rawTokens = Array.isArray(obj.tokens)
      ? obj.tokens.map((t) => String(t ?? "").trim()).filter(Boolean)
      : []
    const tokens = rawTokens.length >= 2 ? rawTokens : splitSentenceToScrambleTokens(targetSentence)
    if (tokens.length < 2) return null
    const spanishClue =
      (typeof obj.spanishClue === "string" && obj.spanishClue.trim()) ||
      fallback?.spanishTranslation?.trim() ||
      fallback?.hint?.trim() ||
      undefined
    return { tokens, targetSentence, spanishClue }
  }

  if (type === "pronunciation") {
    const targetPhrase =
      (typeof obj.targetPhrase === "string" ? obj.targetPhrase.trim() : "") ||
      fallback?.expectedAnswer?.trim() ||
      fallback?.word?.trim() ||
      fallback?.prompt?.trim() ||
      ""
    if (!targetPhrase) return null
    return {
      targetPhrase,
      phonetic:
        (typeof obj.phonetic === "string" && obj.phonetic.trim()) ||
        fallback?.phonetic?.trim() ||
        undefined,
      spanishMeaning:
        (typeof obj.spanishMeaning === "string" && obj.spanishMeaning.trim()) ||
        fallback?.spanishTranslation?.trim() ||
        undefined,
      focusSound:
        typeof obj.focusSound === "string" && obj.focusSound.trim() ? obj.focusSound.trim() : undefined,
      slowTipsEs:
        (typeof obj.slowTipsEs === "string" && obj.slowTipsEs.trim()) ||
        fallback?.hint?.trim() ||
        undefined,
    }
  }

  if (type === "cambridge_reading") {
    const body =
      (typeof obj.body === "string" ? obj.body.trim() : "") ||
      fallback?.prompt?.trim() ||
      ""
    if (!body) return null
    const rawArt = typeof obj.artifactType === "string" ? obj.artifactType.trim() : ""
    const artifactType: CambridgeReadingArtifactType =
      rawArt === "phone_sms" ||
      rawArt === "email" ||
      rawArt === "sign_notice" ||
      rawArt === "ad_blurb" ||
      rawArt === "passage"
        ? rawArt
        : "passage"

    return {
      partLabel:
        typeof obj.partLabel === "string" && obj.partLabel.trim()
          ? obj.partLabel.trim()
          : "Cambridge Trainer · Reading",
      artifactType,
      artifactTitle:
        typeof obj.artifactTitle === "string" && obj.artifactTitle.trim()
          ? obj.artifactTitle.trim()
          : undefined,
      sender: typeof obj.sender === "string" && obj.sender.trim() ? obj.sender.trim() : undefined,
      recipient:
        typeof obj.recipient === "string" && obj.recipient.trim() ? obj.recipient.trim() : undefined,
      subject: typeof obj.subject === "string" && obj.subject.trim() ? obj.subject.trim() : undefined,
      body,
      footerNote:
        typeof obj.footerNote === "string" && obj.footerNote.trim() ? obj.footerNote.trim() : undefined,
      questionStem:
        typeof obj.questionStem === "string" && obj.questionStem.trim()
          ? obj.questionStem.trim()
          : undefined,
      sourceImageUrl:
        typeof obj.sourceImageUrl === "string" && obj.sourceImageUrl.trim()
          ? obj.sourceImageUrl.trim()
          : undefined,
    }
  }

  if (type === "cambridge_listening") {
    const audioSource =
      obj.audioSource === "recording" || obj.audioSource === "youtube" || obj.audioSource === "upload"
        ? obj.audioSource
        : "upload"
    const audioUrl = typeof obj.audioUrl === "string" && obj.audioUrl.trim() ? obj.audioUrl.trim() : undefined
    const youtubeUrl =
      typeof obj.youtubeUrl === "string" && obj.youtubeUrl.trim() ? obj.youtubeUrl.trim() : undefined
    const explicitId =
      typeof obj.youtubeVideoId === "string" && obj.youtubeVideoId.trim()
        ? extractYoutubeVideoId(obj.youtubeVideoId)
        : null
    const youtubeVideoId = explicitId || (youtubeUrl ? extractYoutubeVideoId(youtubeUrl) : null) || undefined
    const transcript =
      typeof obj.transcript === "string" && obj.transcript.trim() ? obj.transcript.trim() : undefined

    const rawQuestions = Array.isArray(obj.questions) ? obj.questions : []
    const questions: CambridgeListeningQuestion[] = []
    rawQuestions.forEach((q, idx) => {
      if (!q || typeof q !== "object") return
      const rec = q as Record<string, unknown>
      const prompt = typeof rec.prompt === "string" ? rec.prompt.trim() : ""
      if (!prompt) return
      const options = Array.isArray(rec.options)
        ? rec.options
            .map((opt) => String(opt ?? "").replace(/^[A-D]\s*[).:-]\s+/i, "").trim())
            .filter(Boolean)
        : undefined
      let correctAnswerIndex =
        typeof rec.correctAnswerIndex === "number" && Number.isFinite(rec.correctAnswerIndex)
          ? Math.max(0, Math.round(rec.correctAnswerIndex))
          : 0
      if (options && options.length > 0 && correctAnswerIndex >= options.length) {
        correctAnswerIndex = 0
      }
      const expectedAnswer =
        typeof rec.expectedAnswer === "string" && rec.expectedAnswer.trim()
          ? rec.expectedAnswer.trim()
          : options && options.length > 0
          ? options[correctAnswerIndex]
          : undefined
      if ((!options || options.length < 2) && !expectedAnswer) return
      questions.push({
        id: typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `q_${idx + 1}`,
        prompt,
        options: options && options.length >= 2 ? options : undefined,
        correctAnswerIndex: options && options.length >= 2 ? correctAnswerIndex : undefined,
        expectedAnswer,
        explanation:
          typeof rec.explanation === "string" && rec.explanation.trim() ? rec.explanation.trim() : undefined,
      })
    })

    if (questions.length === 0) return null
    if (!audioUrl && !youtubeVideoId && !transcript) return null

    const startSec =
      typeof obj.startSec === "number" && Number.isFinite(obj.startSec) && obj.startSec >= 0
        ? Math.round(obj.startSec)
        : undefined
    const endSec =
      typeof obj.endSec === "number" &&
      Number.isFinite(obj.endSec) &&
      obj.endSec > (startSec ?? 0)
        ? Math.round(obj.endSec)
        : undefined
    const maxPlays =
      typeof obj.maxPlays === "number" && Number.isFinite(obj.maxPlays) && obj.maxPlays >= 0
        ? Math.min(10, Math.round(obj.maxPlays))
        : 2

    return {
      partLabel:
        typeof obj.partLabel === "string" && obj.partLabel.trim()
          ? obj.partLabel.trim()
          : "Cambridge Trainer · Listening",
      audioSource,
      audioUrl,
      youtubeUrl,
      youtubeVideoId,
      startSec,
      endSec,
      maxPlays,
      transcript,
      questions,
    }
  }

  if (type === "cambridge_writing") {
    const stimulusBody =
      (typeof obj.stimulusBody === "string" ? obj.stimulusBody.trim() : "") ||
      fallback?.prompt?.trim() ||
      ""
    if (!stimulusBody) return null
    const rawKind = typeof obj.taskKind === "string" ? obj.taskKind.trim().toLowerCase() : ""
    const taskKind: CambridgeWritingPayload["taskKind"] =
      rawKind === "email" ||
      rawKind === "story" ||
      rawKind === "article" ||
      rawKind === "essay" ||
      rawKind === "review"
        ? rawKind
        : "email"

    const annotations = Array.isArray(obj.annotations)
      ? obj.annotations.map((a) => String(a ?? "").trim()).filter(Boolean).slice(0, 6)
      : undefined
    const rawChecklist = Array.isArray(obj.checklist)
      ? obj.checklist.map((c) => String(c ?? "").trim()).filter(Boolean).slice(0, 8)
      : []
    const checklist =
      rawChecklist.length > 0 ? rawChecklist : ["Responder todos los puntos de la consigna."]

    const rawMin =
      typeof obj.minWords === "number" && Number.isFinite(obj.minWords) ? Math.round(obj.minWords) : 80
    const minWords = Math.min(500, Math.max(20, rawMin))
    const rawMax =
      typeof obj.maxWords === "number" && Number.isFinite(obj.maxWords)
        ? Math.round(obj.maxWords)
        : Math.max(minWords + 20, 120)
    const maxWords = Math.min(1000, Math.max(minWords + 10, rawMax))

    return {
      partLabel:
        typeof obj.partLabel === "string" && obj.partLabel.trim()
          ? obj.partLabel.trim()
          : "Cambridge Trainer · Writing",
      taskKind,
      stimulusTitle:
        typeof obj.stimulusTitle === "string" && obj.stimulusTitle.trim()
          ? obj.stimulusTitle.trim()
          : undefined,
      stimulusSender:
        typeof obj.stimulusSender === "string" && obj.stimulusSender.trim()
          ? obj.stimulusSender.trim()
          : undefined,
      stimulusBody,
      annotations: annotations && annotations.length > 0 ? annotations : undefined,
      checklist,
      minWords,
      maxWords,
      modelAnswer:
        (typeof obj.modelAnswer === "string" && obj.modelAnswer.trim()) ||
        fallback?.expectedAnswer?.trim() ||
        undefined,
    }
  }

  if (type === "cambridge_speaking") {
    const speakingMode: CambridgeSpeakingPayload["speakingMode"] =
      obj.speakingMode === "photo_discussion" ? "photo_discussion" : "guided_choices"
    const partLabel =
      typeof obj.partLabel === "string" && obj.partLabel.trim()
        ? obj.partLabel.trim()
        : speakingMode === "photo_discussion"
        ? "Speaking Part 2"
        : "Speaking Part 1"

    const imageUrl =
      typeof obj.imageUrl === "string" && obj.imageUrl.trim() ? obj.imageUrl.trim() : undefined
    const visualAnalysis =
      typeof obj.visualAnalysis === "string" && obj.visualAnalysis.trim()
        ? obj.visualAnalysis.trim()
        : undefined
    const rememberTips = Array.isArray(obj.rememberTips)
      ? obj.rememberTips.map((t) => String(t ?? "").trim()).filter(Boolean).slice(0, 6)
      : undefined
    const starterPhrases = Array.isArray(obj.starterPhrases)
      ? obj.starterPhrases.map((s) => String(s ?? "").trim()).filter(Boolean).slice(0, 8)
      : undefined
    const followUpQuestions = Array.isArray(obj.followUpQuestions)
      ? obj.followUpQuestions.map((q) => String(q ?? "").trim()).filter(Boolean).slice(0, 6)
      : undefined

    const rawTurns = Array.isArray(obj.turns) ? obj.turns : []
    const turns: CambridgeSpeakingTurn[] = []
    rawTurns.forEach((t, idx) => {
      if (!t || typeof t !== "object") return
      const rec = t as Record<string, unknown>
      const question = typeof rec.question === "string" ? rec.question.trim() : ""
      const options = Array.isArray(rec.options)
        ? rec.options.map((o) => String(o ?? "").trim()).filter(Boolean).slice(0, 4)
        : []
      if (!question || options.length < 2) return
      const correctIndex =
        typeof rec.correctIndex === "number" &&
        rec.correctIndex >= 0 &&
        rec.correctIndex < options.length
          ? rec.correctIndex
          : 0
      turns.push({
        id: typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `turn_${idx + 1}`,
        question,
        options,
        correctIndex,
        explanation:
          typeof rec.explanation === "string" && rec.explanation.trim()
            ? rec.explanation.trim()
            : undefined,
      })
    })

    if (speakingMode === "guided_choices" && turns.length === 0) return null
    if (
      speakingMode === "photo_discussion" &&
      !visualAnalysis &&
      !imageUrl &&
      (!followUpQuestions || followUpQuestions.length === 0)
    ) {
      return null
    }

    return {
      partLabel,
      speakingMode,
      imageUrl,
      visualAnalysis,
      rememberTips: rememberTips && rememberTips.length > 0 ? rememberTips : undefined,
      starterPhrases: starterPhrases && starterPhrases.length > 0 ? starterPhrases : undefined,
      followUpQuestions:
        followUpQuestions && followUpQuestions.length > 0 ? followUpQuestions : undefined,
      turns: turns.length > 0 ? turns : undefined,
    }
  }

  return null
}

export type FlashcardDeckItem = {
  id: string
  front: string
  back: string
  category?: string
  highlight?: string
  ruleTip?: string
  isBlankRecall?: boolean
  phonetic?: string
  exampleEn?: string
  exampleEs?: string
  media?: QuestionMedia | null
  source: "bank" | "theory" | "exercise"
}

export type FlashcardSourceExercise = {
  id: string
  exerciseType: string
  prompt: string
  options: string[]
  correctAnswerIndex: number
  expectedAnswer?: string | null
  word?: string | null
  phonetic?: string | null
  spanishTranslation?: string | null
  explanation?: string | null
  payload?: unknown
  media?: QuestionMedia | null
}

const GENERIC_PLACEHOLDER_PATTERNS = [
  /^practise\s+.+\s+(in real-world contexts|with everyday english)\.?$/i,
  /ejemplo contextualizado según el nivel/i,
  /con oraciones sencillas y claras en español/i,
  /^core linguistic structure$/i,
  /^use appropriate sentence structures/i,
  /^aprende la estructura básica/i,
]

const GENERIC_STOP_KEYWORDS = new Set([
  "grammar",
  "practice",
  "sentence",
  "context",
  "accuracy",
  "english",
  "learn",
  "words",
  "easy",
])

function isGenericPlaceholderText(text?: string | null): boolean {
  const clean = (text ?? "").trim()
  if (!clean) return true
  return GENERIC_PLACEHOLDER_PATTERNS.some((re) => re.test(clean))
}

function stripExerciseMetaPrefix(prompt: string): string {
  return prompt
    .replace(
      /^(?:complete|fill|choose|rewrite|traduc[íi]|report)\b[^:.]{0,90}[:.]\s*/i,
      "",
    )
    .trim()
}

export function buildAutoFlashcards(params: {
  theory?: TopicTheoryData | null
  exercises: FlashcardSourceExercise[]
  maxCards?: number
}): FlashcardDeckItem[] {
  const maxCards = params.maxCards ?? 16
  const cards: FlashcardDeckItem[] = []
  const seen = new Set<string>()

  const pushCard = (item: FlashcardDeckItem) => {
    const key = item.front.toLowerCase().replace(/\s+/g, " ").trim()
    if (!key || seen.has(key) || cards.length >= maxCards) return
    if (isGenericPlaceholderText(item.front) || isGenericPlaceholderText(item.back)) return
    seen.add(key)
    cards.push(item)
  }

  // 1. Dedicated DB flashcard exercises first
  for (const ex of params.exercises) {
    if (ex.exerciseType !== "flashcard") continue
    const payload = normalizeExercisePayload("flashcard", ex.payload, {
      prompt: ex.prompt,
      expectedAnswer: ex.expectedAnswer,
      word: ex.word,
      phonetic: ex.phonetic,
      spanishTranslation: ex.spanishTranslation,
    }) as FlashcardPayload | null
    if (!payload) continue
    pushCard({
      id: ex.id,
      category: payload.category || "Flashcard del tema",
      front: payload.front,
      back: payload.back,
      phonetic: payload.phonetic,
      exampleEn: payload.exampleEn,
      exampleEs: payload.exampleEs,
      ruleTip: ex.explanation?.trim() || undefined,
      media:
        ex.media ??
        findNotoMatchForExercise(payload.exampleEn || payload.front, payload.front, payload.front),
      source: "bank",
    })
  }

  // 2. Non-placeholder topic theory examples (each entry holds its own paired en/es/tip)
  const validExamples = (params.theory?.examples ?? []).filter(
    (ex) =>
      ex?.en?.trim() &&
      ex?.es?.trim() &&
      !isGenericPlaceholderText(ex.en) &&
      !isGenericPlaceholderText(ex.es),
  )

  for (let i = 0; i < validExamples.length; i++) {
    const ex = validExamples[i]
    pushCard({
      id: `theory-ex-${i}`,
      category: "Ejemplo clave",
      front: ex.en.trim(),
      back: ex.es.trim(),
      ruleTip: ex.tip?.trim() || undefined,
      media: findNotoMatchForExercise(ex.en, ex.en, ex.en),
      source: "theory",
    })
  }

  // 4. Individual pairs from DB match_pairs exercises
  for (const ex of params.exercises) {
    if (ex.exerciseType !== "match_pairs") continue
    const payload = normalizeExercisePayload("match_pairs", ex.payload) as MatchPairsPayload | null
    if (!payload) continue
    for (const pair of payload.pairs) {
      pushCard({
        id: `mp-${ex.id}-${pair.id}`,
        category: "Concepto clave",
        front: pair.left,
        back: pair.right,
        ruleTip: ex.explanation?.trim() || undefined,
        media: findNotoMatchForExercise(pair.left, pair.left, pair.left),
        source: "exercise",
      })
    }
  }

  // 5. DB pronunciation & word_scramble exercises
  for (const ex of params.exercises) {
    if (ex.exerciseType === "pronunciation") {
      const payload = normalizeExercisePayload("pronunciation", ex.payload, {
        prompt: ex.prompt,
        expectedAnswer: ex.expectedAnswer,
        word: ex.word,
        phonetic: ex.phonetic,
        spanishTranslation: ex.spanishTranslation,
      }) as PronunciationPayload | null
      if (!payload || !payload.spanishMeaning) continue
      pushCard({
        id: `pron-${ex.id}`,
        category: "Pronunciación",
        front: payload.targetPhrase,
        back: payload.spanishMeaning,
        phonetic: payload.phonetic,
        ruleTip: payload.slowTipsEs || payload.focusSound || ex.explanation?.trim() || undefined,
        media: ex.media ?? findNotoMatchForExercise(payload.targetPhrase, payload.targetPhrase, payload.targetPhrase),
        source: "exercise",
      })
    } else if (ex.exerciseType === "word_scramble") {
      const payload = normalizeExercisePayload("word_scramble", ex.payload, {
        prompt: ex.prompt,
        expectedAnswer: ex.expectedAnswer,
        spanishTranslation: ex.spanishTranslation,
      }) as WordScramblePayload | null
      if (!payload || !payload.spanishClue) continue
      pushCard({
        id: `ws-${ex.id}`,
        category: "Estructura",
        front: payload.targetSentence,
        back: payload.spanishClue,
        ruleTip: ex.explanation?.trim() || undefined,
        media: ex.media ?? findNotoMatchForExercise(payload.targetSentence, ex.word, payload.targetSentence),
        source: "exercise",
      })
    }
  }

  // 6. Clean pedagogical cards from DB multiple_choice and open_response exercises
  for (const ex of params.exercises) {
    if (ex.exerciseType !== "multiple_choice" && ex.exerciseType !== "open_response") continue

    const canonicalAnswer = (
      ex.expectedAnswer?.trim() ||
      ex.options?.[ex.correctAnswerIndex] ||
      ""
    ).trim()
    const cleanedPrompt = stripExerciseMetaPrefix(ex.prompt)
    if (!cleanedPrompt) continue

    const hasBlank = /_{2,}/.test(cleanedPrompt)
    const completedSentence = hasBlank
      ? canonicalAnswer
        ? cleanedPrompt.replace(/_{2,}(\s*\([^)]*\))?/g, canonicalAnswer).replace(/\s+/g, " ").trim()
        : ""
      : cleanedPrompt

    const spanish = ex.spanishTranslation?.trim() || ""
    const word = ex.word?.trim() || ""
    const explanation = ex.explanation?.trim() || undefined
    const rawPromptTrimmed = ex.prompt.trim()
    const isTranslationPrompt = /^traduc[ií]\b/i.test(rawPromptTrimmed)

    if (isTranslationPrompt && canonicalAnswer) {
      pushCard({
        id: `ex-trans-${ex.id}`,
        category: "Traducción",
        isBlankRecall: true,
        front: cleanedPrompt,
        back: canonicalAnswer,
        exampleEn: canonicalAnswer,
        exampleEs: cleanedPrompt,
        phonetic: ex.phonetic?.trim() || undefined,
        ruleTip: explanation,
        media: ex.media ?? findNotoMatchForExercise(canonicalAnswer, word, canonicalAnswer),
        source: "exercise",
      })
      continue
    }

    if (!hasBlank && /^responde\b/i.test(rawPromptTrimmed)) {
      continue
    }

    if (hasBlank && canonicalAnswer) {
      pushCard({
        id: `ex-recall-${ex.id}`,
        category: "Práctica rápida",
        isBlankRecall: true,
        front: cleanedPrompt,
        back: canonicalAnswer,
        exampleEn: completedSentence || undefined,
        exampleEs: spanish && spanish.split(/\s+/).length >= 3 ? spanish : undefined,
        phonetic: ex.phonetic?.trim() || undefined,
        ruleTip: explanation,
        media: ex.media ?? findNotoMatchForExercise(completedSentence || cleanedPrompt, word, canonicalAnswer),
        source: "exercise",
      })
    } else if (completedSentence && spanish) {
      const targetFront = completedSentence.length <= 160 ? completedSentence : word
      if (!targetFront) continue
      pushCard({
        id: `ex-sent-${ex.id}`,
        category: "Oración modelo",
        front: targetFront,
        highlight: word && word.toLowerCase() !== targetFront.toLowerCase() ? word : undefined,
        back: spanish,
        phonetic: ex.phonetic?.trim() || undefined,
        ruleTip: explanation,
        media: ex.media ?? findNotoMatchForExercise(completedSentence, word, canonicalAnswer),
        source: "exercise",
      })
    } else if (word && spanish) {
      pushCard({
        id: `ex-word-${ex.id}`,
        category: "Vocabulario",
        front: word,
        back: spanish,
        exampleEn: completedSentence && completedSentence.length <= 140 ? completedSentence : undefined,
        phonetic: ex.phonetic?.trim() || undefined,
        ruleTip: explanation,
        media: ex.media ?? findNotoMatchForExercise(completedSentence || word, word, word),
        source: "exercise",
      })
    }
  }

  // 7. Only if total cards < 8, add non-stop theory keywords that have a real translation or example
  if (cards.length < 8) {
    for (const kw of params.theory?.keyWords ?? []) {
      const clean = kw.trim()
      if (!clean || GENERIC_STOP_KEYWORDS.has(clean.toLowerCase())) continue
      const matchedEx = params.exercises.find(
        (ex) => ex.word?.trim().toLowerCase() === clean.toLowerCase() && ex.spanishTranslation?.trim(),
      )
      const matchingExample = validExamples.find((ex) =>
        ex.en.toLowerCase().includes(clean.toLowerCase()),
      )
      if (!matchedEx?.spanishTranslation?.trim() && !matchingExample) continue
      pushCard({
        id: `kw-${clean.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        category: "Palabra clave",
        front: clean,
        back: matchedEx?.spanishTranslation?.trim() || matchingExample!.es.trim(),
        phonetic: matchedEx?.phonetic?.trim() || undefined,
        exampleEn: matchingExample?.en.trim(),
        exampleEs: matchingExample?.es.trim(),
        ruleTip: matchingExample?.tip?.trim() || undefined,
        media: matchedEx?.media ?? findNotoMatchForExercise(clean, clean, clean),
        source: "theory",
      })
    }
  }

  return cards
}
