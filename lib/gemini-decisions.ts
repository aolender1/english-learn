import aiModelsConfig from "@/config/ai-models.json"
import type {
  CambridgeListeningPayload,
  CambridgeReadingPayload,
  CambridgeSpeakingPayload,
  CambridgeWritingPayload,
  ExerciseType,
  FlashcardPayload,
  MatchPairsPayload,
  PronunciationPayload,
  WordScramblePayload,
} from "./exercise-payloads"
import type { ChecklistItemState, SpeakingMission, TranscriptTurn } from "./live-missions"
import type { CefrLevel } from "./question-bank"

const DECISIONS_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/decisions"

export const DECISION_MODEL =
  process.env.GEMINI_DECISION_MODEL ??
  aiModelsConfig.tasks.decision?.primaryModel ??
  "gemini-decision-2"

export const DECISION_FALLBACK_MODELS: string[] =
  aiModelsConfig.tasks.decision?.fallbackModels ?? ["gemini-decision-1"]

export type ErrorCategory =
  | "none"
  | "wrong_tense"
  | "word_order"
  | "missing_or_extra_word"
  | "agreement_or_pronoun"
  | "vocabulary_meaning"
  | "spelling_minor"
  | "spanish_or_incomplete"

export type DecisionVerdict = "correct" | "almost" | "incorrect"

export type DecisionEvaluation = {
  isCorrect: boolean
  verdict: DecisionVerdict
  score: number
  maxScore: 3
  correctProbability: number
  ruleAppliedProbability: number
  confidence: number
  errorCategory: ErrorCategory
  errorLabelEs: string
  errorTipEs: string
  needsAiExplanation: boolean
  source: "exact" | "decision-api"
  latencyMs: number
  usage?: { inputTokens: number; outputTokens: number }
}

export type ExerciseQaResult = {
  passed: boolean
  unambiguousProb: number
  levelFitProb: number
  pedagogyProb: number
  avgScore: number
}

export type DecisionQuestion =
  | {
      type: "noul"
      instructions: string
      criteria?: {
        true_description?: string
        false_description?: string
      }
    }
  | {
      type: "choice"
      instructions: string
      criteria: Record<string, string>
    }
  | {
      type: "score"
      instructions: string
      criteria: string[]
    }

type DecisionsApiAnswer =
  | { type: "noul"; noul: number; confidence: number }
  | { type: "choice"; choice: string; probabilities?: Record<string, number>; confidence: number }
  | {
      type: "score"
      score: number
      probabilities?: Record<string, number>
      legend?: Record<string, string>
      confidence: number
    }

type DecisionsApiResponse = {
  answers?: Record<string, DecisionsApiAnswer>
  usage?: {
    total_tokens?: number
    total_input_tokens?: number
    total_output_tokens?: number
  }
  error?: { code?: number; message?: string; status?: string }
}

export const ERROR_CATEGORY_META: Record<ErrorCategory, { labelEs: string; tipEs: string }> = {
  none: {
    labelEs: "Sin errores",
    tipEs: "¡Excelente! Aplicaste correctamente la estructura gramatical y el vocabulario.",
  },
  wrong_tense: {
    labelEs: "Tiempo verbal",
    tipEs: "Revisá el tiempo verbal o la conjugación que pide el contexto de la consigna.",
  },
  word_order: {
    labelEs: "Orden de palabras",
    tipEs: "Prestá atención al orden sujeto + auxiliar/verbo + complementos en inglés.",
  },
  missing_or_extra_word: {
    labelEs: "Palabra faltante o sobrante",
    tipEs: "Falta o sobra alguna palabra clave (artículo, preposición, auxiliar o partícula).",
  },
  agreement_or_pronoun: {
    labelEs: "Concordancia / Pronombre",
    tipEs: "Revisá la concordancia sujeto-verbo (singular/plural) o la persona del pronombre.",
  },
  vocabulary_meaning: {
    labelEs: "Vocabulario / Sentido",
    tipEs: "La palabra elegida cambia el sentido esperado o no encaja con la expresión natural.",
  },
  spelling_minor: {
    labelEs: "Ortografía (casi perfecto)",
    tipEs: "La idea y la gramática son correctas, solo se escapó un pequeño detalle de ortografía.",
  },
  spanish_or_incomplete: {
    labelEs: "Incompleta / En español",
    tipEs: "Intentá completar la respuesta completa en inglés respetando la estructura del tema.",
  },
}

function requireApiKey(): string {
  const key = process.env.GEMINI_API_KEY
  if (!key) throw new Error("GEMINI_API_KEY is not configured")
  return key
}

function normalizeText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201F\u2033]/g, '"')
    .replace(/^[\s.,!?;:¡¿"'()]+|[\s.,!?;:¡¿"'()]+$/g, "")
    .replace(/\s+/g, " ")
}

function isExactMatch(
  studentAnswer: string,
  prompt: string,
  expectedAnswer: string,
  acceptableAnswers: string[] = [],
): boolean {
  const normalizedStudent = normalizeText(studentAnswer)
  if (!normalizedStudent) return false

  const candidates = [expectedAnswer, ...acceptableAnswers]
    .map((item) => item.trim())
    .filter(Boolean)

  for (const candidate of candidates) {
    if (normalizeText(candidate) === normalizedStudent) {
      return true
    }
    if (prompt.includes("______")) {
      const completed = prompt.replace(/_{2,}/g, candidate)
      if (normalizeText(completed) === normalizedStudent) {
        return true
      }
    }
  }

  return false
}

export type DecisionInputPart =
  | { type: "text"; text: string }
  | {
      type: "image"
      data: string
      mime_type: string
      resolution?: "low" | "medium" | "high"
    }

export async function callDecisionsApi(
  input: string | DecisionInputPart[],
  questions: Record<string, DecisionQuestion>,
): Promise<DecisionsApiResponse> {
  const key = requireApiKey()
  const modelsToTry = Array.from(
    new Set([DECISION_MODEL, ...DECISION_FALLBACK_MODELS].filter(Boolean)),
  )
  let lastError: unknown

  for (let mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
    const model = modelsToTry[mIdx]
    const isLastModel = mIdx === modelsToTry.length - 1
    const maxAttempts = isLastModel ? 2 : 1

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 25_000)

      try {
        const response = await fetch(DECISIONS_ENDPOINT, {
          method: "POST",
          headers: {
            "x-goog-api-key": key,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            input,
            questions,
          }),
          signal: controller.signal,
        })

        const data = (await response.json()) as DecisionsApiResponse
        if (response.ok) return data

        const message = data.error?.message ?? `Decisions API error (${response.status})`
        lastError = new Error(message)
        const isTransient = response.status === 429 || response.status === 503
        if (isTransient && !isLastModel) {
          console.warn(
            `[gemini-decisions] Model "${model}" returned ${response.status}, falling back:`,
            message,
          )
          break
        }
        if (isTransient && attempt + 1 < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 400))
          continue
        }
        if (!isLastModel && (response.status === 400 || response.status === 404)) {
          break
        }
        throw lastError
      } catch (error) {
        lastError = error
        if (attempt + 1 < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 400))
          continue
        }
        if (isLastModel) throw lastError
      } finally {
        clearTimeout(timeout)
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Decisions API request failed")
}

export async function evaluateOpenAnswer(params: {
  prompt: string
  expectedAnswer: string
  acceptableAnswers?: string[]
  studentAnswer: string
  level: CefrLevel | string
  topicTitle: string
  topicFocus?: string
}): Promise<DecisionEvaluation> {
  const {
    prompt,
    expectedAnswer,
    acceptableAnswers = [],
    studentAnswer,
    level,
    topicTitle,
    topicFocus = "",
  } = params

  if (isExactMatch(studentAnswer, prompt, expectedAnswer, acceptableAnswers)) {
    return {
      isCorrect: true,
      verdict: "correct",
      score: 3,
      maxScore: 3,
      correctProbability: 1,
      ruleAppliedProbability: 1,
      confidence: 1,
      errorCategory: "none",
      errorLabelEs: ERROR_CATEGORY_META.none.labelEs,
      errorTipEs: ERROR_CATEGORY_META.none.tipEs,
      needsAiExplanation: false,
      source: "exact",
      latencyMs: 0,
      usage: { inputTokens: 0, outputTokens: 0 },
    }
  }

  const isBlankPrompt = prompt.includes("______")
  const taskMode = isBlankPrompt
    ? "Fill-in-the-blank (accept either ONLY the missing blank word/phrase OR the full completed sentence)"
    : "Open English response (transformation, translation, or sentence production)"

  const inputLines = [
    `TASK MODE: ${taskMode}`,
    `CEFR LEVEL: ${level}`,
    `TOPIC TITLE: ${topicTitle}`,
    topicFocus ? `GRAMMAR FOCUS: ${topicFocus}` : "",
    `EXERCISE PROMPT: ${prompt}`,
    `REFERENCE EXPECTED ANSWER: ${expectedAnswer}`,
    acceptableAnswers.length > 0 ? `ACCEPTABLE ALTERNATIVES: ${acceptableAnswers.join(" | ")}` : "",
    `STUDENT ANSWER: ${studentAnswer.trim()}`,
  ].filter(Boolean)

  const t0 = Date.now()
  const response = await callDecisionsApi(inputLines.join("\n"), {
    is_correct: {
      type: "noul",
      instructions:
        "Determine whether the student's English answer is grammatically and semantically valid for the exercise prompt.",
      criteria: {
        true_description:
          "Valid English answer matching the expected meaning and grammar focus. Accept equivalent valid phrasing, standard contractions (don't/do not, she's/she is, I'm/I am), minor capitalization/punctuation differences, and either just the missing word(s) or the full completed sentence when the prompt contains '______'.",
        false_description:
          "Incorrect verb tense or grammar rule, wrong meaning, wrong word for the context, Spanish words mixed in, incomplete fragment, or gibberish.",
      },
    },
    rule_applied: {
      type: "noul",
      instructions:
        "Did the student accurately apply the target grammar focus of the topic in their answer?",
      criteria: {
        true_description:
          "The target grammar structure/focus of the topic is applied accurately even if there is a tiny non-grammatical typo.",
        false_description:
          "The target grammar structure is missing, misused, or uses the wrong tense/form/order.",
      },
    },
    error_category: {
      type: "choice",
      instructions:
        "Classify the primary issue in the student's answer relative to the reference expected answer.",
      criteria: {
        none: "No meaningful error; the answer is completely valid and natural.",
        wrong_tense: "Wrong verb tense, aspect, modal, or verb conjugation.",
        word_order: "Words are in the wrong order (e.g. question inversion or adverb placement).",
        missing_or_extra_word: "A required word (auxiliary, article, preposition, particle) is missing or an extra incorrect word was added.",
        agreement_or_pronoun: "Subject-verb agreement mismatch or wrong pronoun/possessive/perspective shift.",
        vocabulary_meaning: "Wrong lexical word or semantic meaning compared to the prompt/reference.",
        spelling_minor: "Grammar and structure are right, with only a small spelling typo (1-2 letters).",
        spanish_or_incomplete: "Answer is written in Spanish, blank, off-topic, or too incomplete to evaluate.",
      },
    },
    quality_score: {
      type: "score",
      instructions: "Score the student's answer on a 0 to 3 pedagogical rubric.",
      criteria: [
        "0 - Incorrect, off-topic, Spanish, or fails both meaning and target grammar.",
        "1 - Understandable attempt, but breaks the core grammar rule or changes key meaning.",
        "2 - Almost completely right; target grammar is applied, with only a tiny spelling slip or minor non-critical detail.",
        "3 - Completely correct, grammatical, and natural English response.",
      ],
    },
  })
  const latencyMs = Date.now() - t0

  const isCorrectAns = response.answers?.is_correct
  const ruleAns = response.answers?.rule_applied
  const categoryAns = response.answers?.error_category
  const scoreAns = response.answers?.quality_score

  const correctProbability = isCorrectAns?.type === "noul" ? isCorrectAns.noul : 0
  const ruleAppliedProbability = ruleAns?.type === "noul" ? ruleAns.noul : 0
  const rawScore = scoreAns?.type === "score" ? scoreAns.score : 0
  const score = Math.round(rawScore * 100) / 100

  const rawCategory = categoryAns?.type === "choice" ? categoryAns.choice : "vocabulary_meaning"
  const errorCategory: ErrorCategory =
    rawCategory in ERROR_CATEGORY_META ? (rawCategory as ErrorCategory) : "vocabulary_meaning"

  const confidences = [
    isCorrectAns?.confidence,
    ruleAns?.confidence,
    categoryAns?.confidence,
    scoreAns?.confidence,
  ].filter((c): c is number => typeof c === "number")
  const confidence =
    confidences.length > 0 ? Math.min(...confidences) : 0.5

  const spellingOnlyPass =
    errorCategory === "spelling_minor" && score >= 2.15 && ruleAppliedProbability >= 0.65
  const strictPass =
    correctProbability >= 0.65 && ruleAppliedProbability >= 0.55 && score >= 2.0
  const isCorrect = strictPass || spellingOnlyPass

  const verdict: DecisionVerdict =
    strictPass && errorCategory === "none"
      ? "correct"
      : isCorrect || (score >= 1.8 && correctProbability >= 0.45)
      ? "almost"
      : "incorrect"

  const needsAiExplanation = !isCorrect || verdict === "almost" || confidence < 0.72
  const meta = ERROR_CATEGORY_META[errorCategory]

  return {
    isCorrect,
    verdict,
    score,
    maxScore: 3,
    correctProbability,
    ruleAppliedProbability,
    confidence,
    errorCategory,
    errorLabelEs: meta.labelEs,
    errorTipEs: meta.tipEs,
    needsAiExplanation,
    source: "decision-api",
    latencyMs,
    usage: {
      inputTokens: response.usage?.total_input_tokens ?? response.usage?.total_tokens ?? 0,
      outputTokens: response.usage?.total_output_tokens ?? 0,
    },
  }
}

export type AuditableExercise = {
  exercise_type?: ExerciseType
  prompt: string
  options?: string[]
  correct_answer_index?: number
  expected_answer?: string
  acceptable_answers?: string[]
  payload?: unknown
  explanation: string
}

function formatAuditableAnswerPreview(item: AuditableExercise, type: ExerciseType): string {
  if (type === "match_pairs") {
    const payload = item.payload as MatchPairsPayload | undefined
    const pairsText = Array.isArray(payload?.pairs)
      ? payload.pairs.map((p, idx) => `${idx + 1}. "${p.left}" <-> "${p.right}"`).join(" | ")
      : ""
    return `Pairs: ${pairsText}`
  }
  if (type === "word_scramble") {
    const payload = item.payload as WordScramblePayload | undefined
    return `Target Sentence: ${payload?.targetSentence ?? item.expected_answer ?? ""}\nTokens: ${(payload?.tokens ?? []).join(" / ")}\nClue: ${payload?.spanishClue ?? ""}`
  }
  if (type === "flashcard") {
    const payload = item.payload as FlashcardPayload | undefined
    return `Front: ${payload?.front ?? ""}\nBack: ${payload?.back ?? ""}\nExample: ${payload?.exampleEn ?? ""}`
  }
  if (type === "pronunciation") {
    const payload = item.payload as PronunciationPayload | undefined
    return `Target Phrase: ${payload?.targetPhrase ?? item.expected_answer ?? ""}\nPhonetic: ${payload?.phonetic ?? ""}\nFocus Sound: ${payload?.focusSound ?? ""}`
  }
  if (type === "cambridge_reading") {
    const payload = item.payload as CambridgeReadingPayload | undefined
    return [
      `Reading Artifact (${payload?.artifactType ?? "passage"})`,
      payload?.artifactTitle ? `Title: ${payload.artifactTitle}` : "",
      payload?.sender ? `From: ${payload.sender}` : "",
      payload?.body ? `Text: ${payload.body}` : "",
      payload?.questionStem ? `Stem: ${payload.questionStem}` : "",
      `Options: ${(item.options ?? []).map((o, i) => `[${i}] ${o}`).join(" | ")}`,
      `Marked Correct Index: ${item.correct_answer_index ?? 0}`,
    ]
      .filter(Boolean)
      .join("\n")
  }
  if (type === "cambridge_listening") {
    const payload = item.payload as CambridgeListeningPayload | undefined
    const questions = Array.isArray(payload?.questions) ? payload.questions : []
    const first = questions[0]
    return [
      `Listening Source: ${payload?.audioSource ?? "upload"} (${questions.length} sub-questions)`,
      payload?.transcript ? `Transcript excerpt: ${payload.transcript.slice(0, 260)}` : "",
      first
        ? `Sample Q1: ${first.prompt} | Options: ${(first.options ?? []).join(" / ")} | Answer idx: ${first.correctAnswerIndex ?? 0}`
        : "",
    ]
      .filter(Boolean)
      .join("\n")
  }
  if (type === "cambridge_writing") {
    const payload = item.payload as CambridgeWritingPayload | undefined
    return [
      `Writing Task (${payload?.taskKind ?? "email"}, ${payload?.minWords ?? 80}-${payload?.maxWords ?? 120} words)`,
      payload?.stimulusTitle ? `Title: ${payload.stimulusTitle}` : "",
      payload?.stimulusBody ? `Stimulus: ${payload.stimulusBody}` : "",
      Array.isArray(payload?.checklist) ? `Checklist: ${payload.checklist.join(" | ")}` : "",
      payload?.modelAnswer ? `Model Answer: ${payload.modelAnswer.slice(0, 220)}` : "",
    ]
      .filter(Boolean)
      .join("\n")
  }
  if (type === "cambridge_speaking") {
    const payload = item.payload as CambridgeSpeakingPayload | undefined
    if (payload?.speakingMode === "photo_discussion") {
      return [
        `Speaking Part 2 (photo_discussion)`,
        payload.visualAnalysis ? `Visual Analysis: ${payload.visualAnalysis.slice(0, 260)}` : "",
        payload.rememberTips?.length ? `Remember: ${payload.rememberTips.join(" | ")}` : "",
        payload.followUpQuestions?.length
          ? `Questions: ${payload.followUpQuestions.join(" | ")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n")
    }
    const turns = Array.isArray(payload?.turns) ? payload.turns : []
    const t1 = turns[0]
    return [
      `Speaking Part 1 (guided_choices, ${turns.length} turns)`,
      t1
        ? `Turn 1: ${t1.question} | Options: ${t1.options.join(" / ")} | Answer idx: ${t1.correctIndex}`
        : "",
    ]
      .filter(Boolean)
      .join("\n")
  }
  if (type === "open_response") {
    return `Expected Answer: ${item.expected_answer ?? ""}\nAcceptable Alternatives: ${(item.acceptable_answers ?? []).join(" | ")}`
  }
  return `Options: ${(item.options ?? []).map((o, i) => `[${i}] ${o}`).join(" | ")}\nMarked Correct Index: ${item.correct_answer_index ?? 0}`
}

async function auditSingleExercise(
  item: AuditableExercise,
  context: { levelCode: string; topicTitle: string; topicFocus: string },
): Promise<ExerciseQaResult> {
  const type: ExerciseType =
    item.exercise_type ?? (item.options && item.options.length > 0 ? "multiple_choice" : "open_response")
  const answerPreview = formatAuditableAnswerPreview(item, type)

  const input = [
    `CEFR LEVEL: ${context.levelCode}`,
    `TOPIC: ${context.topicTitle}`,
    `FOCUS: ${context.topicFocus}`,
    `TYPE: ${type}`,
    `PROMPT: ${item.prompt}`,
    answerPreview,
    `EXPLANATION: ${item.explanation}`,
  ].join("\n")

  const res = await callDecisionsApi(input, {
    unambiguous: {
      type: "noul",
      instructions:
        "Is this exercise clear and unambiguous, with the marked answer clearly valid (and for multiple choice, only one valid option)?",
      criteria: {
        true_description: "Clear prompt, valid expected answer, no ambiguous competing options.",
        false_description: "Vague prompt, multiple options are equally valid, or expected answer is wrong.",
      },
    },
    level_appropriate: {
      type: "noul",
      instructions: `Does the vocabulary, sentence length, AND realistic everyday logic match CEFR ${context.levelCode}?`,
      criteria: {
        true_description:
          "Appropriate vocabulary and sentence length for the CEFR level (e.g., short 4-8 word sentences for Pre A1 Starters) AND plausible, real-life context without absurd textbook nonsense.",
        false_description:
          "Too long/complex for the CEFR level, too trivial, or contains absurd/surreal nonsense (e.g. an elephant under a table).",
      },
    },
    pedagogy_accurate: {
      type: "noul",
      instructions: "Is the explanation pedagogically accurate and helpful for the learner?",
      criteria: {
        true_description: "Explanation correctly states the grammar/phonetics rule and matches the answer.",
        false_description: "Explanation contradicts the answer, is factually wrong, or is unhelpful.",
      },
    },
  })

  const u = res.answers?.unambiguous?.type === "noul" ? res.answers.unambiguous.noul : 0
  const l = res.answers?.level_appropriate?.type === "noul" ? res.answers.level_appropriate.noul : 0
  const p = res.answers?.pedagogy_accurate?.type === "noul" ? res.answers.pedagogy_accurate.noul : 0
  const passed = u >= 0.6 && l >= 0.55 && p >= 0.55

  return {
    passed,
    unambiguousProb: u,
    levelFitProb: l,
    pedagogyProb: p,
    avgScore: (u + l + p) / 3,
  }
}

export async function auditGeneratedExercises<T extends AuditableExercise>(
  items: T[],
  context: { levelCode: string; topicTitle: string; topicFocus: string },
): Promise<{
  kept: T[]
  checked: number
  passed: number
  rejected: number
  skipped: boolean
}> {
  if (items.length === 0) {
    return { kept: [], checked: 0, passed: 0, rejected: 0, skipped: false }
  }

  try {
    const concurrency = 4
    const results: Array<{ item: T; qa: ExerciseQaResult }> = []

    for (let i = 0; i < items.length; i += concurrency) {
      const chunk = items.slice(i, i + concurrency)
      const chunkResults = await Promise.all(
        chunk.map(async (item) => ({
          item,
          qa: await auditSingleExercise(item, context),
        })),
      )
      results.push(...chunkResults)
    }

    const passedItems = results.filter((r) => r.qa.passed).map((r) => r.item)
    const rejected = results.length - passedItems.length

    if (passedItems.length > 0) {
      return {
        kept: passedItems,
        checked: results.length,
        passed: passedItems.length,
        rejected,
        skipped: false,
      }
    }

    // Never fail generation if strict QA rejects everything; keep the highest-scoring items.
    const topFallback = [...results]
      .sort((a, b) => b.qa.avgScore - a.qa.avgScore)
      .slice(0, Math.max(1, Math.ceil(results.length / 2)))
      .map((r) => r.item)

    return {
      kept: topFallback,
      checked: results.length,
      passed: 0,
      rejected: results.length,
      skipped: false,
    }
  } catch (error) {
    console.warn("[gemini-decisions] QA audit skipped due to API error:", error)
    return {
      kept: items,
      checked: 0,
      passed: items.length,
      rejected: 0,
      skipped: true,
    }
  }
}

export type VisualCandidateInput = {
  id: string
  title: string
  thumbnailUrl: string
}

export type VisualSelectionResult = {
  selectedIndex: number | null
  isRelevantProb: number
  classroomSafeProb: number
  clarityScore: number
  confidence: number
  latencyMs: number
  usage?: { inputTokens: number; outputTokens: number }
}

async function fetchThumbnailBase64(
  url: string,
): Promise<{ data: string; mimeType: string } | null> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 6_000)
  try {
    const res = await fetch(url, { signal: controller.signal })
    if (!res.ok) return null
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length === 0 || buf.length > 4_000_000) return null
    const rawMime = (res.headers.get("content-type") ?? "image/jpeg").split(";")[0].trim()
    const mimeType = rawMime.startsWith("image/") ? rawMime : "image/jpeg"
    return { data: buf.toString("base64"), mimeType }
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}

/**
 * Evaluates up to 4 candidate visual thumbnails in ONE multimodal Decision-1 call (0 output tokens)
 * and selects the clearest, classroom-safe match for an English learning concept.
 */
export async function selectBestVisualWithDecision(params: {
  concept: string
  promptContext?: string
  candidates: VisualCandidateInput[]
}): Promise<VisualSelectionResult> {
  const slice = params.candidates.slice(0, 4)
  if (slice.length === 0) {
    return {
      selectedIndex: null,
      isRelevantProb: 0,
      classroomSafeProb: 0,
      clarityScore: 0,
      confidence: 0,
      latencyMs: 0,
    }
  }

  const fetched = await Promise.all(
    slice.map(async (candidate, origIndex) => {
      const img = await fetchThumbnailBase64(candidate.thumbnailUrl)
      return img ? { candidate, origIndex, img } : null
    }),
  )
  const loaded = fetched.filter(
    (entry): entry is NonNullable<typeof entry> => entry !== null,
  )

  if (loaded.length === 0) {
    return {
      selectedIndex: null,
      isRelevantProb: 0,
      classroomSafeProb: 0,
      clarityScore: 0,
      confidence: 0,
      latencyMs: 0,
    }
  }

  const inputParts: DecisionInputPart[] = [
    {
      type: "text",
      text: [
        `Evaluate these ${loaded.length} visual candidates for an English learning exercise.`,
        `TARGET CONCEPT: "${params.concept}"`,
        params.promptContext ? `EXERCISE CONTEXT: "${params.promptContext}"` : "",
        `Goal: pick the cleanest, clearest, family-friendly visual that illustrates "${params.concept}" without distracting text memes or spoilers.`,
      ]
        .filter(Boolean)
        .join("\n"),
    },
  ]

  const choiceCriteria: Record<string, string> = {}
  loaded.forEach((entry, idx) => {
    const key = `candidate_${idx}`
    choiceCriteria[key] = `Candidate ${idx} ("${entry.candidate.title || params.concept}") is the best, clearest visual match.`
    inputParts.push({
      type: "text",
      text: `Candidate ${idx} (${key}): "${entry.candidate.title || params.concept}"`,
    })
    inputParts.push({
      type: "image",
      data: entry.img.data,
      mime_type: entry.img.mimeType,
      resolution: "low",
    })
  })
  choiceCriteria.none =
    "None of the candidates clearly illustrate the concept, or all are distracting/inappropriate."

  const t0 = Date.now()
  const response = await callDecisionsApi(inputParts, {
    best_candidate: {
      type: "choice",
      instructions: `Which candidate best illustrates "${params.concept}" for an English classroom exercise?`,
      criteria: choiceCriteria,
    },
    is_relevant: {
      type: "noul",
      instructions: `Does the strongest candidate clearly represent the English concept "${params.concept}"?`,
      criteria: {
        true_description: `Visually depicts "${params.concept}" clearly.`,
        false_description: "Unrelated, confusing, or mostly text/unrelated meme.",
      },
    },
    classroom_safe: {
      type: "noul",
      instructions:
        "Are the best visual candidates safe and appropriate for students of all ages (including young learners)?",
      criteria: {
        true_description: "Family-friendly, clean, appropriate for school.",
        false_description: "Contains violence, profanity, adult themes, or unsafe imagery.",
      },
    },
    visual_clarity: {
      type: "score",
      instructions: "Rate how clear and helpful the best visual candidate is for teaching this concept.",
      criteria: [
        "0 - Unrelated, confusing, or text-heavy meme.",
        "1 - Weak or indirect connection.",
        "2 - Good visual match for the concept.",
        "3 - Crystal clear, memorable visual match for English learners.",
      ],
    },
  })
  const latencyMs = Date.now() - t0

  const bestAns = response.answers?.best_candidate
  const relAns = response.answers?.is_relevant
  const safeAns = response.answers?.classroom_safe
  const clarityAns = response.answers?.visual_clarity

  let selectedIndex: number | null = null
  if (bestAns?.type === "choice" && bestAns.choice.startsWith("candidate_")) {
    const idx = Number(bestAns.choice.replace("candidate_", ""))
    if (Number.isInteger(idx) && loaded[idx]) {
      selectedIndex = loaded[idx].origIndex
    }
  }

  const isRelevantProb = relAns?.type === "noul" ? relAns.noul : 0
  const classroomSafeProb = safeAns?.type === "noul" ? safeAns.noul : 0
  const clarityScore =
    clarityAns?.type === "score" ? Math.round(clarityAns.score * 100) / 100 : 0

  const confidences = [
    bestAns?.confidence,
    relAns?.confidence,
    safeAns?.confidence,
    clarityAns?.confidence,
  ].filter((c): c is number => typeof c === "number")
  const confidence = confidences.length > 0 ? Math.min(...confidences) : 0.5

  return {
    selectedIndex,
    isRelevantProb,
    classroomSafeProb,
    clarityScore,
    confidence,
    latencyMs,
    usage: {
      inputTokens: response.usage?.total_input_tokens ?? response.usage?.total_tokens ?? 0,
      outputTokens: response.usage?.total_output_tokens ?? 0,
    },
  }
}

export type LiveTurnEvaluation = {
  checklist: ChecklistItemState[]
  usedTargetGrammarProb: number
  needsHint: boolean
  latencyMs: number
  usage?: { inputTokens: number; outputTokens: number }
}

export type SpeakingSessionEvaluation = {
  missionCompleted: boolean
  missionCompletedProb: number
  grammarScore: number
  communicationScore: number
  vocabularyScore: number
  overallScore: number
  maxScore: 3
  primaryErrorCategory: ErrorCategory
  errorLabelEs: string
  errorTipEs: string
  confidence: number
  latencyMs: number
  usage?: { inputTokens: number; outputTokens: number }
}

function formatTranscriptForDecision(turns: TranscriptTurn[], maxChars: number): string {
  const lines = turns
    .map((turn) => {
      const clean = turn.text.replace(/\s+/g, " ").trim()
      if (!clean) return ""
      return `${turn.role === "user" ? "Student" : "Tutor"}: ${clean}`
    })
    .filter(Boolean)

  let joined = lines.join("\n")
  if (joined.length > maxChars) {
    joined = "...\n" + joined.slice(-maxChars)
  }
  return joined
}

/**
 * Silent real-time referee powered by Gemini Decision 1 (0 output tokens).
 * Tracks student progress across the 3 mission objectives and detects if the student needs a Spanish nudge.
 */
export async function evaluateLiveTurn(params: {
  mission: SpeakingMission
  transcript: TranscriptTurn[]
  existingChecklist: ChecklistItemState[]
}): Promise<LiveTurnEvaluation> {
  const { mission, transcript, existingChecklist } = params
  const recentTurns = transcript.slice(-12)
  const latestStudentTurn = [...recentTurns].reverse().find((t) => t.role === "user")?.text.trim() ?? ""
  const transcriptText = formatTranscriptForDecision(recentTurns, 4_500)

  const input = [
    `CEFR LEVEL: ${mission.levelDisplay} (${mission.level})`,
    `TOPIC TITLE: ${mission.topicTitle}`,
    `TARGET FOCUS: ${mission.topicFocus}`,
    `MISSION GOAL: ${mission.missionGoal}`,
    latestStudentTurn ? `LATEST STUDENT UTTERANCE: "${latestStudentTurn}"` : "",
    ``,
    `RECENT CONVERSATION TRANSCRIPT:`,
    transcriptText || "(No dialogue yet)",
  ]
    .filter(Boolean)
    .join("\n")

  const questions: Record<string, DecisionQuestion> = {
    used_target_grammar: {
      type: "noul",
      instructions: `In the latest student utterance or recent turns, did the student apply "${mission.topicTitle}" (${mission.topicFocus}) in English?`,
      criteria: {
        true_description: "Student produced English using the target grammar or topic structure meaningfully.",
        false_description: "Student avoided the target structure, answered only Yes/No, or spoke in Spanish.",
      },
    },
    needs_hint: {
      type: "noul",
      instructions: "Does the student's latest turn show confusion, a freeze, a request for help, or mostly Spanish?",
      criteria: {
        true_description: "Student appears stuck, asked for help, answered mostly in Spanish, or clearly misunderstood.",
        false_description: "Student is communicating naturally in English and following the mission.",
      },
    },
  }

  mission.objectives.forEach((obj, idx) => {
    if (!existingChecklist[idx]?.completed) {
      questions[`obj_${idx}`] = {
        type: "noul",
        instructions: `Has the student achieved objective "${obj.labelEn}" so far in the conversation?`,
        criteria: {
          true_description: obj.criterionEn,
          false_description: "Not yet clearly demonstrated by the student in the transcript.",
        },
      }
    }
  })

  const t0 = Date.now()
  const response = await callDecisionsApi(input, questions)
  const latencyMs = Date.now() - t0

  const updatedChecklist: ChecklistItemState[] = mission.objectives.map((obj, idx) => {
    const prev = existingChecklist[idx]
    if (prev?.completed) {
      return { ...obj, completed: true, probability: Math.max(prev.probability ?? 0.9, 0.9) }
    }
    const ans = response.answers?.[`obj_${idx}`]
    const prob = ans?.type === "noul" ? ans.noul : prev?.probability ?? 0
    return {
      ...obj,
      completed: prob >= 0.72,
      probability: prob,
    }
  })

  const targetAns = response.answers?.used_target_grammar
  const hintAns = response.answers?.needs_hint

  return {
    checklist: updatedChecklist,
    usedTargetGrammarProb: targetAns?.type === "noul" ? targetAns.noul : 0,
    needsHint: hintAns?.type === "noul" ? hintAns.noul >= 0.72 : false,
    latencyMs,
    usage: {
      inputTokens: response.usage?.total_input_tokens ?? response.usage?.total_tokens ?? 0,
      outputTokens: response.usage?.total_output_tokens ?? 0,
    },
  }
}

/**
 * End-of-session speaking rubric evaluator powered by Gemini Decision 1 (0 output tokens).
 */
export async function evaluateLiveSession(params: {
  mission: SpeakingMission
  transcript: TranscriptTurn[]
  existingChecklist?: ChecklistItemState[]
}): Promise<{ evaluation: SpeakingSessionEvaluation; checklist: ChecklistItemState[] }> {
  const { mission, transcript, existingChecklist = [] } = params
  const studentTurns = transcript.filter((t) => t.role === "user" && t.text.trim().length > 0)
  const transcriptText = formatTranscriptForDecision(transcript, 8_000)

  const input = [
    `CEFR LEVEL: ${mission.levelDisplay} (${mission.level})`,
    `TOPIC TITLE: ${mission.topicTitle}`,
    `TARGET FOCUS: ${mission.topicFocus}`,
    `MISSION GOAL: ${mission.missionGoal}`,
    `STUDENT SPEAKING TURNS: ${studentTurns.length}`,
    ``,
    `FULL CONVERSATION TRANSCRIPT:`,
    transcriptText,
  ].join("\n")

  const questions: Record<string, DecisionQuestion> = {
    mission_completed: {
      type: "noul",
      instructions: `Overall, did the student meaningfully engage in English and accomplish the speaking mission for "${mission.topicTitle}"?`,
      criteria: {
        true_description:
          "Student participated across multiple turns in English and demonstrated the topic focus.",
        false_description:
          "Session had almost no English output from the student or failed to engage with the topic.",
      },
    },
    grammar_score: {
      type: "score",
      instructions: `Score the student's spoken grammar accuracy on "${mission.topicTitle}" (0 to 3) calibrated for ${mission.levelDisplay}.`,
      criteria: [
        "0 - Unable to form basic target structures or replied mostly in Spanish/fragments.",
        "1 - Frequent grammar errors that obscure meaning or rarely applies the target rule.",
        "2 - Generally accurate for the CEFR level with occasional minor slips.",
        "3 - Strong, accurate, natural command of the target grammar across turns.",
      ],
    },
    communication_score: {
      type: "score",
      instructions: `Score the student's spoken fluency, interaction, and responsiveness (0 to 3) for ${mission.levelDisplay}.`,
      criteria: [
        "0 - Minimal or no intelligible English interaction.",
        "1 - Very hesitant or overly brief replies requiring constant prompting.",
        "2 - Communicates ideas clearly and sustains the dialogue well.",
        "3 - Confident, responsive, natural back-and-forth interaction.",
      ],
    },
    vocabulary_score: {
      type: "score",
      instructions: `Score the student's topic vocabulary usage and appropriateness (0 to 3) for ${mission.levelDisplay}.`,
      criteria: [
        "0 - Relied on Spanish words or severely lacked basic vocabulary.",
        "1 - Very narrow repetitive words; struggled to express topic ideas.",
        "2 - Good, appropriate everyday vocabulary for the topic.",
        "3 - Rich, accurate, well-chosen vocabulary matching the scenario.",
      ],
    },
    primary_error_category: {
      type: "choice",
      instructions: "Identify the primary pattern the student should focus on improving next (or 'none' if spoken performance was strong).",
      criteria: {
        none: "Strong spoken control with only negligible slips.",
        wrong_tense: "Verb tense, aspect, or auxiliary selection slips.",
        word_order: "Sentence or question word-order issues.",
        missing_or_extra_word: "Omitted auxiliaries, articles, or prepositions.",
        agreement_or_pronoun: "Subject-verb agreement or pronoun mistakes.",
        vocabulary_meaning: "Limited or imprecise vocabulary choices.",
        spelling_minor: "Minor phonetic/form slips without blocking clarity.",
        spanish_or_incomplete: "Frequent Spanish switches or incomplete sentence fragments.",
      },
    },
  }

  mission.objectives.forEach((obj, idx) => {
    questions[`obj_${idx}`] = {
      type: "noul",
      instructions: `Did the student satisfy objective "${obj.labelEn}" during this speaking session?`,
      criteria: {
        true_description: obj.criterionEn,
        false_description: "Objective was not clearly met during the conversation.",
      },
    }
  })

  const t0 = Date.now()
  const response = await callDecisionsApi(input, questions)
  const latencyMs = Date.now() - t0

  const missionAns = response.answers?.mission_completed
  const grammarAns = response.answers?.grammar_score
  const commAns = response.answers?.communication_score
  const vocabAns = response.answers?.vocabulary_score
  const catAns = response.answers?.primary_error_category

  const round2 = (n: number) => Math.round(n * 100) / 100
  const grammarScore = round2(grammarAns?.type === "score" ? grammarAns.score : 0)
  const communicationScore = round2(commAns?.type === "score" ? commAns.score : 0)
  const vocabularyScore = round2(vocabAns?.type === "score" ? vocabAns.score : 0)
  const overallScore = round2((grammarScore + communicationScore + vocabularyScore) / 3)

  const missionCompletedProb = missionAns?.type === "noul" ? missionAns.noul : 0
  const checklist: ChecklistItemState[] = mission.objectives.map((obj, idx) => {
    const prev = existingChecklist[idx]
    const ans = response.answers?.[`obj_${idx}`]
    const prob = ans?.type === "noul" ? ans.noul : prev?.probability ?? 0
    return {
      ...obj,
      completed: Boolean(prev?.completed) || prob >= 0.65,
      probability: Math.max(prev?.probability ?? 0, prob),
    }
  })

  const completedCount = checklist.filter((c) => c.completed).length
  const missionCompleted = missionCompletedProb >= 0.6 || (completedCount >= 2 && overallScore >= 1.6)

  const rawCategory = catAns?.type === "choice" ? catAns.choice : "none"
  const primaryErrorCategory: ErrorCategory =
    rawCategory in ERROR_CATEGORY_META ? (rawCategory as ErrorCategory) : "none"
  const meta = ERROR_CATEGORY_META[primaryErrorCategory]

  const confidences = [
    missionAns?.confidence,
    grammarAns?.confidence,
    commAns?.confidence,
    vocabAns?.confidence,
    catAns?.confidence,
  ].filter((c): c is number => typeof c === "number")
  const confidence = confidences.length > 0 ? Math.min(...confidences) : 0.5

  return {
    checklist,
    evaluation: {
      missionCompleted,
      missionCompletedProb,
      grammarScore,
      communicationScore,
      vocabularyScore,
      overallScore,
      maxScore: 3,
      primaryErrorCategory,
      errorLabelEs: meta.labelEs,
      errorTipEs: meta.tipEs,
      confidence,
      latencyMs,
      usage: {
        inputTokens: response.usage?.total_input_tokens ?? response.usage?.total_tokens ?? 0,
        outputTokens: response.usage?.total_output_tokens ?? 0,
      },
    },
  }
}

export type CambridgeWritingEvaluation = {
  passed: boolean
  wordCount: number
  minWords: number
  maxWords: number
  contentScore: number
  communicativeScore: number
  organisationScore: number
  languageScore: number
  totalScore: number
  maxScore: 20
  percentage: number
  meetsLevelProb: number
  strengthsEs: string[]
  improvementsEs: string[]
  correctedSample?: string
  latencyMs: number
}

async function generateWritingFeedbackEs(params: {
  payload: CambridgeWritingPayload
  studentText: string
  level: CefrLevel
  scores: { content: number; communicative: number; organisation: number; language: number }
}): Promise<{ strengthsEs: string[]; improvementsEs: string[]; correctedSample?: string } | null> {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return null
  const model =
    process.env.GEMINI_EXERCISE_MODEL ??
    aiModelsConfig.tasks.lightweight.primaryModel ??
    "gemini-3.5-flash-lite"

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 12_000)

  try {
    const prompt = `Sos un examinador oficial de Cambridge English (${params.level.toUpperCase()}) dando devolución breve y clara en español rioplatense/neutro a un estudiante.

CONSIGNA (${params.payload.taskKind}, ${params.payload.minWords}-${params.payload.maxWords} palabras):
${params.payload.stimulusBody}

PUNTOS CLAVE DE LA CONSIGNA:
${params.payload.checklist.map((c, i) => `${i + 1}. ${c}`).join("\n")}

TEXTO DEL ESTUDIANTE:
"""
${params.studentText}
"""

PUNTAJES OBTENIDOS (0-5 cada eje):
- Content: ${params.scores.content}
- Communicative Achievement: ${params.scores.communicative}
- Organisation: ${params.scores.organisation}
- Language: ${params.scores.language}

Devolvé JSON estricto con:
- "strengths_es": 2 puntos positivos concretos en español citando qué hizo bien.
- "improvements_es": 2 a 3 recomendaciones concretas en español para mejorar el texto.
- "corrected_sample": versión pulida y corregida del texto del estudiante manteniendo sus ideas originales y respetando el rango de palabras.`

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                strengths_es: { type: "ARRAY", items: { type: "STRING" } },
                improvements_es: { type: "ARRAY", items: { type: "STRING" } },
                corrected_sample: { type: "STRING" },
              },
              required: ["strengths_es", "improvements_es"],
            },
          },
        }),
        signal: controller.signal,
      },
    )

    if (!response.ok) return null
    const raw = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
    }
    const text = raw.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? ""
    if (!text) return null
    const parsed = JSON.parse(text) as {
      strengths_es?: unknown[]
      improvements_es?: unknown[]
      corrected_sample?: unknown
    }
    const strengthsEs = Array.isArray(parsed.strengths_es)
      ? parsed.strengths_es.map((s) => String(s ?? "").trim()).filter(Boolean).slice(0, 3)
      : []
    const improvementsEs = Array.isArray(parsed.improvements_es)
      ? parsed.improvements_es.map((s) => String(s ?? "").trim()).filter(Boolean).slice(0, 4)
      : []
    const correctedSample =
      typeof parsed.corrected_sample === "string" && parsed.corrected_sample.trim()
        ? parsed.corrected_sample.trim()
        : undefined
    return { strengthsEs, improvementsEs, correctedSample }
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}

/**
 * Evaluates a Cambridge Writing submission using Gemini Decision-1's 4 official Cambridge scales (0-5 each)
 * plus actionable Spanish feedback.
 */
export async function evaluateCambridgeWriting(params: {
  payload: CambridgeWritingPayload
  studentText: string
  level: CefrLevel
  topicTitle: string
}): Promise<CambridgeWritingEvaluation> {
  const { payload, studentText, level, topicTitle } = params
  const wordCount = studentText.trim().split(/\s+/).filter(Boolean).length

  const input = [
    `CEFR TARGET LEVEL: ${level.toUpperCase()}`,
    `TOPIC: ${topicTitle}`,
    `WRITING TASK (${payload.partLabel ?? "Writing"}, ${payload.taskKind}, target ${payload.minWords}-${payload.maxWords} words, student wrote ${wordCount} words)`,
    payload.stimulusTitle ? `STIMULUS TITLE: ${payload.stimulusTitle}` : "",
    payload.stimulusSender ? `SENDER: ${payload.stimulusSender}` : "",
    `STIMULUS / PROMPT:\n${payload.stimulusBody}`,
    payload.annotations?.length ? `ANNOTATIONS: ${payload.annotations.join(" | ")}` : "",
    `REQUIRED CHECKLIST POINTS:\n${payload.checklist.map((c, i) => `${i + 1}. ${c}`).join("\n")}`,
    payload.modelAnswer ? `REFERENCE MODEL ANSWER:\n${payload.modelAnswer}` : "",
    ``,
    `STUDENT RESPONSE (${wordCount} words):\n${studentText}`,
  ]
    .filter(Boolean)
    .join("\n")

  const t0 = Date.now()
  const response = await callDecisionsApi(input, {
    content: {
      type: "score",
      instructions:
        "Score Cambridge Writing 'Content' (0 to 5): did the student cover ALL required checklist points and keep the response relevant?",
      criteria: [
        "0 - Totally irrelevant or fewer than 10 intelligible English words.",
        "1 - Minimal relevance; most required points omitted or misunderstood.",
        "2 - Some points addressed with major omissions or irrelevancies.",
        "3 - Most required points covered with minor omissions.",
        "4 - All required points covered with slight lack of detail.",
        "5 - All required content points fully developed, clear, and relevant.",
      ],
    },
    communicative_achievement: {
      type: "score",
      instructions: `Score Cambridge Writing 'Communicative Achievement' (0 to 5) for a ${payload.taskKind} at ${level.toUpperCase()}: register, tone, and clarity.`,
      criteria: [
        "0 - Communication not achieved.",
        "1 - Confusing or wrong register/format.",
        "2 - Basic ideas communicated, uneven tone or awkward format.",
        "3 - Holds target reader's attention and uses generally appropriate tone.",
        "4 - Natural tone and effective conventions for the task genre.",
        "5 - Effortlessly engages reader with wholly appropriate Cambridge genre conventions.",
      ],
    },
    organisation: {
      type: "score",
      instructions:
        "Score Cambridge Writing 'Organisation' (0 to 5): paragraphing, logical sequencing, and linking words/cohesive devices.",
      criteria: [
        "0 - No logical structure.",
        "1 - Disconnected sentences with no cohesive devices.",
        "2 - Basic connectors ('and', 'but', 'because') with weak paragraphing.",
        "3 - Generally well organised into logical paragraphs with varied basic linkers.",
        "4 - Coherent flow with effective paragraphing and natural cohesive devices.",
        "5 - Seamless progression, clear paragraphs, and varied cohesive structures.",
      ],
    },
    language: {
      type: "score",
      instructions: `Score Cambridge Writing 'Language' (0 to 5) for ${level.toUpperCase()}: vocabulary range, grammar accuracy, and spelling.`,
      criteria: [
        "0 - Too little accurate language to evaluate.",
        "1 - Frequent errors in basic grammar/spelling that impede comprehension.",
        "2 - Simple vocabulary and repetitive structures with noticeable errors.",
        "3 - Everyday vocabulary and basic/intermediate grammar mostly accurate for the level.",
        "4 - Good range of level vocabulary and complex structures with minor non-impeding slips.",
        "5 - Confident, accurate grammar and varied, natural vocabulary exceeding expectations.",
      ],
    },
    meets_level: {
      type: "noul",
      instructions: `Overall, does this writing meet a passing Cambridge standard for ${level.toUpperCase()}?`,
      criteria: {
        true_description: "Student fulfilled the task understandably at or near the target CEFR level.",
        false_description: "Task was left incomplete, off-topic, mostly Spanish, or far below target level.",
      },
    },
  })

  const round1 = (n: number) => Math.round(n * 10) / 10
  const cAns = response.answers?.content
  const caAns = response.answers?.communicative_achievement
  const oAns = response.answers?.organisation
  const lAns = response.answers?.language
  const mAns = response.answers?.meets_level

  const contentScore = round1(cAns?.type === "score" ? cAns.score : 0)
  const communicativeScore = round1(caAns?.type === "score" ? caAns.score : 0)
  const organisationScore = round1(oAns?.type === "score" ? oAns.score : 0)
  const languageScore = round1(lAns?.type === "score" ? lAns.score : 0)
  const totalScore = round1(contentScore + communicativeScore + organisationScore + languageScore)
  const percentage = Math.min(100, Math.max(0, Math.round((totalScore / 20) * 100)))
  const meetsLevelProb = mAns?.type === "noul" ? mAns.noul : 0
  const passed = totalScore >= 12 || (meetsLevelProb >= 0.55 && totalScore >= 10)

  const feedback = await generateWritingFeedbackEs({
    payload,
    studentText,
    level,
    scores: {
      content: contentScore,
      communicative: communicativeScore,
      organisation: organisationScore,
      language: languageScore,
    },
  })

  const latencyMs = Date.now() - t0
  const fallbackStrengths =
    totalScore >= 12
      ? ["Completaste la consigna principal de forma comprensible.", "Respetaste el formato solicitado."]
      : ["Intentaste responder en inglés dentro de la temática pedida."]
  const fallbackImprovements: string[] = []
  if (wordCount < payload.minWords) {
    fallbackImprovements.push(
      `Extensión corta (${wordCount} palabras): intentá llegar al menos a ${payload.minWords} palabras desarrollando más los puntos.`,
    )
  } else if (wordCount > payload.maxWords + 15) {
    fallbackImprovements.push(
      `Te excediste en palabras (${wordCount}): tratá de mantenerte cerca del máximo (${payload.maxWords}).`,
    )
  }
  if (contentScore < 3.5) {
    fallbackImprovements.push("Verificá cubrir cada ítem de la lista de verificación.")
  }
  if (organisationScore < 3.5) {
    fallbackImprovements.push("Organizá el texto en párrafos claros usando conectores (First, However, Also, Finally).")
  }
  if (languageScore < 3.5) {
    fallbackImprovements.push("Revisá tiempos verbales, preposiciones y ortografía antes de entregar.")
  }

  return {
    passed,
    wordCount,
    minWords: payload.minWords,
    maxWords: payload.maxWords,
    contentScore,
    communicativeScore,
    organisationScore,
    languageScore,
    totalScore,
    maxScore: 20,
    percentage,
    meetsLevelProb,
    strengthsEs: feedback?.strengthsEs.length ? feedback.strengthsEs : fallbackStrengths,
    improvementsEs: feedback?.improvementsEs.length
      ? feedback.improvementsEs
      : fallbackImprovements.length > 0
      ? fallbackImprovements
      : ["¡Buen nivel! Seguí sumando expresiones idiomáticas y conectores variados."],
    correctedSample: feedback?.correctedSample,
    latencyMs,
  }
}

export type TopicTheoryQaResult = {
  passed: boolean
  accuracyProb: number
  levelProb: number
  languageProb: number
}

export async function auditTopicTheory(
  theory: {
    concept?: string
    formula?: Array<{ label: string; text: string }>
    examples?: Array<{ en: string; es: string; tip?: string }>
    tips?: string[]
  },
  context: {
    level: CefrLevel | string
    levelCode: string
    title: string
    focus?: string
  },
): Promise<TopicTheoryQaResult> {
  const isKids =
    context.level === "pre-a1-starters" ||
    context.level === "a1-movers" ||
    context.level === "a2-flyers"

  const input = [
    `LEVEL: ${context.levelCode} (${context.level})`,
    `TOPIC: ${context.title}`,
    context.focus ? `FOCUS: ${context.focus}` : "",
    `CONCEPT: ${theory.concept ?? ""}`,
    `FORMULAS: ${(theory.formula ?? []).map((f) => `${f.label}: ${f.text}`).join(" | ")}`,
    `EXAMPLES: ${(theory.examples ?? []).map((e) => `EN: "${e.en}" / ES: "${e.es}"`).join(" | ")}`,
    `TIPS: ${(theory.tips ?? []).join(" | ")}`,
  ]
    .filter(Boolean)
    .join("\n")

  try {
    const res = await callDecisionsApi(input, {
      grammatically_accurate: {
        type: "noul",
        instructions:
          "Are all grammar rules, formulas, and English/Spanish examples accurate, natural, and realistic (no absurd textbook nonsense or placeholders)?",
        criteria: {
          true_description: "Accurate grammar rules, realistic modern examples, clean translations, no placeholders.",
          false_description: "Contains grammar errors, placeholder text ('Practise...'), or surreal nonsense.",
        },
      },
      level_calibrated: {
        type: "noul",
        instructions: `Do the vocabulary, sentence length, and depth fit CEFR ${context.levelCode}?`,
        criteria: {
          true_description: "Appropriate complexity and sentence length for the target CEFR level.",
          false_description: "Too hard/long for A1/Pre A1 or far too simplistic for B2/C1.",
        },
      },
      language_policy_compliant: {
        type: "noul",
        instructions: isKids
          ? "After 'En español:', is the explanation genuinely written in natural Spanish (NOT untranslated English)?"
          : "Is the theory concept and English prose written clearly in English (with Spanish only in example translations)?",
        criteria: {
          true_description: isKids
            ? "Contains real, natural Spanish explanation after 'En español:' and accurate Spanish translations."
            : "Clear, natural English concept/tips/formulas.",
          false_description: isKids
            ? "Missing Spanish explanation or duplicates English text under 'En español:'."
            : "Confusing language mix or untranslated placeholder text.",
        },
      },
    })

    const accuracyProb =
      res.answers?.grammatically_accurate?.type === "noul"
        ? res.answers.grammatically_accurate.noul
        : 0
    const levelProb =
      res.answers?.level_calibrated?.type === "noul" ? res.answers.level_calibrated.noul : 0
    const languageProb =
      res.answers?.language_policy_compliant?.type === "noul"
        ? res.answers.language_policy_compliant.noul
        : 0

    return {
      passed: accuracyProb >= 0.6 && levelProb >= 0.55 && languageProb >= 0.6,
      accuracyProb,
      levelProb,
      languageProb,
    }
  } catch (err) {
    console.warn("[gemini-decisions] auditTopicTheory skipped due to error:", err)
    return {
      passed: true,
      accuracyProb: 1,
      levelProb: 1,
      languageProb: 1,
    }
  }
}
