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

  // 2. Non-placeholder topic theory formulas (Concept / Rule cards)
  const validExamples = (params.theory?.examples ?? []).filter(
    (ex) =>
      ex?.en?.trim() &&
      ex?.es?.trim() &&
      !isGenericPlaceholderText(ex.en) &&
      !isGenericPlaceholderText(ex.es),
  )

  for (let i = 0; i < (params.theory?.formula ?? []).length; i++) {
    const formula = params.theory!.formula![i]
    if (!formula?.label?.trim() || !formula?.text?.trim()) continue
    if (isGenericPlaceholderText(formula.label) || isGenericPlaceholderText(formula.text)) continue
    const matchingEx = validExamples[i]
    pushCard({
      id: `theory-formula-${i}`,
      category: "Regla clave",
      front: formula.label.trim(),
      back: formula.text.trim(),
      exampleEn: matchingEx?.en?.trim(),
      exampleEs: matchingEx?.es?.trim(),
      source: "theory",
    })
  }

  // 3. Non-placeholder topic theory examples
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
