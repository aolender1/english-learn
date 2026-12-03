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

export type ExercisePayload =
  | FlashcardPayload
  | MatchPairsPayload
  | WordScramblePayload
  | PronunciationPayload

export const EXERCISE_TYPE_LABELS: Record<ExerciseType, { es: string; shortEs: string }> = {
  multiple_choice: { es: "Opción múltiple", shortEs: "OPCIÓN MÚLTIPLE" },
  open_response: { es: "Respuesta abierta", shortEs: "ABIERTA" },
  flashcard: { es: "Flashcard", shortEs: "FLASHCARD" },
  match_pairs: { es: "Conectar pares", shortEs: "CONECTAR" },
  word_scramble: { es: "Armar oración", shortEs: "ORDENAR" },
  pronunciation: { es: "Pronunciación", shortEs: "PRONUNCIACIÓN" },
}

export function isValidExerciseType(value: unknown): value is ExerciseType {
  return typeof value === "string" && (ALL_EXERCISE_TYPES as readonly string[]).includes(value)
}

export function isInteractiveZeroAiType(type: ExerciseType): boolean {
  return (
    type === "multiple_choice" ||
    type === "match_pairs" ||
    type === "word_scramble" ||
    type === "flashcard"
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

  return null
}

export type FlashcardDeckItem = {
  id: string
  front: string
  back: string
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
  payload?: unknown
  media?: QuestionMedia | null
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
      front: payload.front,
      back: payload.back,
      phonetic: payload.phonetic,
      exampleEn: payload.exampleEn,
      exampleEs: payload.exampleEs,
      media: ex.media ?? findNotoMatchForExercise(payload.exampleEn || payload.front, payload.front, payload.front),
      source: "bank",
    })
  }

  // 2. Topic theory examples
  for (let i = 0; i < (params.theory?.examples ?? []).length; i++) {
    const ex = params.theory!.examples![i]
    if (!ex?.en?.trim() || !ex?.es?.trim()) continue
    pushCard({
      id: `theory-ex-${i}`,
      front: ex.en.trim(),
      back: ex.es.trim(),
      exampleEs: ex.tip?.trim() || undefined,
      media: findNotoMatchForExercise(ex.en, ex.en, ex.en),
      source: "theory",
    })
  }

  // 3. Exercises that have a word + Spanish translation
  for (const ex of params.exercises) {
    if (ex.exerciseType === "flashcard") continue
    const word = ex.word?.trim()
    const es = ex.spanishTranslation?.trim()
    if (!word || !es) continue
    const completedPrompt =
      ex.prompt.includes("______") && (ex.expectedAnswer || ex.options?.[ex.correctAnswerIndex])
        ? ex.prompt.replace(/_{2,}/g, (ex.expectedAnswer || ex.options[ex.correctAnswerIndex] || word).trim())
        : ex.prompt.trim()
    pushCard({
      id: `ex-word-${ex.id}`,
      front: word,
      back: es,
      phonetic: ex.phonetic?.trim() || undefined,
      exampleEn: completedPrompt.length <= 120 ? completedPrompt : undefined,
      media: ex.media ?? findNotoMatchForExercise(completedPrompt, word, word),
      source: "exercise",
    })
  }

  // 4. Key words from topic theory (match against exercise translations or fallback cleanly)
  for (const kw of params.theory?.keyWords ?? []) {
    const clean = kw.trim()
    if (!clean) continue
    const matchedEx = params.exercises.find(
      (ex) => ex.word?.trim().toLowerCase() === clean.toLowerCase() && ex.spanishTranslation?.trim(),
    )
    const matchingExample = (params.theory?.examples ?? []).find((ex) =>
      ex.en.toLowerCase().includes(clean.toLowerCase()),
    )
    pushCard({
      id: `kw-${clean.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      front: clean,
      back:
        matchedEx?.spanishTranslation?.trim() ||
        (matchingExample ? `Ejemplo: ${matchingExample.es}` : `Palabra clave del tema ("${clean}")`),
      phonetic: matchedEx?.phonetic?.trim() || undefined,
      exampleEn: matchingExample?.en,
      exampleEs: matchingExample?.es,
      media: matchedEx?.media ?? findNotoMatchForExercise(clean, clean, clean),
      source: "theory",
    })
  }

  return cards
}
