import aiModelsConfig from "@/config/ai-models.json"
import {
  shuffleScrambleTokens,
  splitSentenceToScrambleTokens,
  type ExercisePayload,
  type ExerciseType,
  type MatchPairItem,
} from "./exercise-payloads"
import { auditGeneratedExercises } from "./gemini-decisions"
import type { CefrLevel } from "./question-bank"
import { getDefaultTopicTheoryData, type TopicDef } from "./topics"

const API_BASE = "https://generativelanguage.googleapis.com/v1beta"

export const AI_MODELS_CONFIG = aiModelsConfig

/** Primary model for lightweight/interactive exercise generation and brief explanations */
export const EXERCISE_MODEL =
  process.env.GEMINI_EXERCISE_MODEL ?? aiModelsConfig.tasks.lightweight.primaryModel
export const FALLBACK_MODELS =
  aiModelsConfig.tasks.lightweight.fallbackModels

/** Primary model for heavy/bulk exercise generation and calibration */
export const HEAVY_MODEL =
  process.env.GEMINI_HEAVY_MODEL ?? aiModelsConfig.tasks.heavy.primaryModel
export const HEAVY_FALLBACK_MODELS =
  aiModelsConfig.tasks.heavy.fallbackModels

export const PROMPT_VERSION = "v4"

export type ExerciseGenMode =
  | "multiple_choice"
  | "open_response"
  | "mixed"
  | "flashcard"
  | "match_pairs"
  | "word_scramble"
  | "pronunciation"
  | "interactive_mix"
export type ExerciseGenTier = "lightweight" | "heavy"
export type ThinkingLevel = "LOW" | "MEDIUM" | "HIGH" | "XHIGH"

export type GeneratedExerciseItem = {
  exercise_type: ExerciseType
  prompt: string
  options: string[]
  correct_answer_index: number
  expected_answer?: string
  acceptable_answers?: string[]
  hint?: string
  payload?: ExercisePayload | null
  explanation: string
  word: string
  phonetic: string
  spanish_translation: string
  difficulty: "easy" | "medium" | "hard"
}

export type ExerciseGenerationResult = {
  items: GeneratedExerciseItem[]
  modelUsed: string
  qa: {
    checked: number
    passed: number
    rejected: number
    skipped: boolean
  }
}

class TransientGeminiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = "TransientGeminiError"
    this.status = status
  }
}

function requireApiKey() {
  const key = process.env.GEMINI_API_KEY
  if (!key) throw new Error("GEMINI_API_KEY is not configured")
  return key
}

type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
  error?: { code?: number; message?: string; status?: string }
}

const LEVEL_PROFILES: Record<
  CefrLevel,
  {
    name: string
    ageGroup: string
    sentenceLength: string
    maxWords: number
    syntaxRules: string
    sampleSentences: string[]
  }
> = {
  "pre-a1-starters": {
    name: "Pre A1 Starters",
    ageGroup: "Young children (ages 6-8), absolute beginners",
    sentenceLength: "VERY SHORT (4 to 7 words maximum per sentence)",
    maxWords: 7,
    syntaxRules:
      "CRITICAL: Keep sentences extremely short (4 to 7 words max). Use only basic concrete words (cat, dog, ball, apple, red, big, car, book, boy, girl, table). NEVER use complex clauses, subclauses with 'because/although', or advanced adjectives. The blank must test the exact grammar focus in a crystal-clear, child-friendly way.",
    sampleSentences: [
      "The cat ______ on the chair. (is / are / am / be)",
      "This is ______ orange apple. (an / a / the / two)",
      "I have got three ______ today. (pencils / pencil / a pencil / penciled)",
      "Look! ______ is my red ball. (That / These / Those / They)",
      "She ______ ride a big bike. (can / cans / is / has)",
    ],
  },
  "a1-movers": {
    name: "A1 Movers",
    ageGroup: "Primary students (ages 8-10), elementary",
    sentenceLength: "SHORT (6 to 10 words)",
    maxWords: 10,
    syntaxRules:
      "Keep sentences concise (6 to 10 words). Use simple daily activities (school, sports, hobbies, home). Simple time markers (yesterday, now, on Sundays). Only simple connectors like 'and' or 'but'.",
    sampleSentences: [
      "Yesterday, Tom ______ football in the park. (played / play / plays / playing)",
      "She usually ______ orange juice for breakfast. (drinks / is drinking / drink / drinking)",
      "Look! The baby ______ right now. (is sleeping / sleeps / sleep / slept)",
    ],
  },
  "a2-flyers": {
    name: "A2 Flyers",
    ageGroup: "Upper primary (ages 10-12)",
    sentenceLength: "CLEAR & MODERATE (8 to 13 words)",
    maxWords: 13,
    syntaxRules:
      "Sentences of 8 to 13 words. Regular past events, comparisons, past continuous, going to, simple relative pronouns.",
    sampleSentences: [
      "While we were walking home, it ______ to rain heavily. (started / starts / starting / start)",
    ],
  },
  "a2-key": {
    name: "A2 Key for Schools",
    ageGroup: "Teens and young adults, basic practical English",
    sentenceLength: "PRACTICAL & DIRECT (8 to 14 words)",
    maxWords: 14,
    syntaxRules:
      "Practical daily contexts (shopping, directions, travel, routines). Modals (must, should, can), basic conjunctions.",
    sampleSentences: [
      "You ______ wear a helmet when you ride your bike. (must / mustn't / don't have to / might)",
    ],
  },
  "b1-preliminary": {
    name: "B1 Preliminary",
    ageGroup: "Intermediate learners",
    sentenceLength: "NATURAL INTERMEDIATE (10 to 16 words)",
    maxWords: 16,
    syntaxRules:
      "Present perfect, past continuous, 1st & 2nd conditionals, passive voice, relative clauses.",
    sampleSentences: [
      "If I ______ more free time, I would learn how to play the violin. (had / have / will have / would have)",
    ],
  },
  "b1-plus": {
    name: "B1+ Intermediate Plus",
    ageGroup: "Upper intermediate threshold",
    sentenceLength: "RICH INTERMEDIATE (12 to 18 words)",
    maxWords: 18,
    syntaxRules:
      "Modal deduction, passive voice, contrasting connectors (although, however, despite), complex verb patterns.",
    sampleSentences: [],
  },
  "b2-first": {
    name: "B2 First (FCE)",
    ageGroup: "Upper intermediate",
    sentenceLength: "UPPER INTERMEDIATE (14 to 22 words)",
    maxWords: 22,
    syntaxRules:
      "Inversions, cleft sentences, participle clauses, 3rd conditionals, sophisticated collocations.",
    sampleSentences: [],
  },
  "c1-advanced": {
    name: "C1 Advanced (CAE)",
    ageGroup: "Advanced academic & professional",
    sentenceLength: "ADVANCED (16 to 26 words)",
    maxWords: 26,
    syntaxRules: "Subjunctive, inversion, subtle nuances, idiomatic expressions, academic discourse.",
    sampleSentences: [],
  },
  "c2-proficiency": {
    name: "C2 Proficiency (CPE)",
    ageGroup: "Mastery level",
    sentenceLength: "MASTERY COMPLEXITY (18 to 30 words)",
    maxWords: 30,
    syntaxRules: "Stylistic perfection, subtle irony, rare collocations, native-level precision.",
    sampleSentences: [],
  },
}

function normalizePromptKey(prompt: string): string {
  return prompt.toLowerCase().replace(/\s+/g, " ").trim()
}

function buildTheoryContextBlock(topic: TopicDef, levelId: CefrLevel): string {
  const theory = topic.theory ?? getDefaultTopicTheoryData(topic, levelId)
  const parts: string[] = []
  if (theory.concept) parts.push(`- Core Concept: ${theory.concept}`)
  if (theory.formula && theory.formula.length > 0) {
    const formulas = theory.formula
      .slice(0, 5)
      .map((f) => `${f.label}: ${f.text}`)
      .join(" | ")
    parts.push(`- Key Formulas: ${formulas}`)
  }
  if (theory.examples && theory.examples.length > 0) {
    const examples = theory.examples
      .slice(0, 4)
      .map((e) => `"${e.en}" (${e.es})`)
      .join(" | ")
    parts.push(`- Reference Examples: ${examples}`)
  }
  if (theory.tips && theory.tips.length > 0) {
    parts.push(`- Common Pitfalls & Tips: ${theory.tips.slice(0, 3).join(" | ")}`)
  }
  if (theory.keyWords && theory.keyWords.length > 0) {
    parts.push(`- Topic Key Words: ${theory.keyWords.slice(0, 12).join(", ")}`)
  }
  return parts.length > 0 ? `\nTOPIC THEORY GROUNDING (align every item with these rules & pitfalls):\n${parts.join("\n")}\n` : ""
}

function buildAntiDuplicateBlock(existingPrompts: string[] = []): string {
  const cleaned = existingPrompts
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 30)
  if (cleaned.length === 0) return ""
  return `\nANTI-DUPLICATE RULE (CRITICAL):
Do NOT repeat, reuse the exact same sentence, or create near-identical variations of these existing bank items:
${cleaned.map((p) => `- ${p}`).join("\n")}\n`
}

function buildMultipleChoicePrompt(
  count: number,
  levelId: CefrLevel,
  levelCode: string,
  topic: TopicDef,
  sampleWords: Array<{ english: string; spanish: string }>,
  existingPrompts: string[] = [],
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const slug = (topic?.slug || "").toLowerCase()
  const isPhonetics = slug.includes("phonetics") || slug.includes("pronunciation")

  const sampleWordList = sampleWords.slice(0, 15).map((w) => w.english).join(", ")
  const isYoungLearner =
    levelId === "pre-a1-starters" || levelId === "a1-movers" || levelId === "a2-flyers"
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)

  if (isPhonetics) {
    return `You are a master Cambridge English phonetics author creating practice material for CEFR ${levelCode} (${profile.name}).

TOPIC: "${topic.title}"
FOCUS: "${topic.focus}"
DESCRIPTION: "${topic.description}"
LEVEL CONSTRAINT: ${profile.sentenceLength}. Designed for ${profile.ageGroup}.
${theoryBlock}${dedupeBlock}
TASK:
Create EXACTLY ${count} multiple-choice exercises testing pronunciation, phonetic sounds (IPA), syllable stress, vowel length, or sound discrimination suited for ${profile.name}.

FORMAT REQUIREMENTS:
- Exactly 4 options per question.
- "prompt": The question or sentence with "______".
- "options": Array of 4 strings.
- "correct_answer_index": 0, 1, 2, or 3.
- "explanation": ${
      isYoungLearner
        ? "Simple English phonetics tip followed by '🇪🇸 En español: ' explaining the sound in simple Spanish for children."
        : "Clear, simple explanation of the pronunciation rule."
    }
- "word": The target word.
- "phonetic": IPA pronunciation.
- "spanish_translation": Spanish translation or sound tip.
- "difficulty": "easy" or "medium".

Return ONLY a valid JSON array of ${count} objects matching the schema.`
  }

  const explanationInstruction = isYoungLearner
    ? `4. PEDAGOGICAL EXPLANATION (CRITICAL FOR YOUNG LEARNERS):
   - Since these students are young children and beginners who are just starting with English, the explanation MUST BE DUAL-LANGUAGE (Simple English rule + Clear Spanish explanation):
   - Structure: Short English rule sentence, followed by "🇪🇸 En español: " with a simple explanation in Spanish explaining WHY it is correct.
   - Example: "Use 'is' with singular third-person subjects. 🇪🇸 En español: Usamos 'is' porque 'The cat' es un solo animal."
   - Example: "Use 'an' before words that start with a vowel sound. 🇪🇸 En español: Usamos 'an' porque 'orange' comienza con sonido de vocal."
   - Example: "Use 'played' for actions finished in the past. 🇪🇸 En español: Usamos 'played' porque la oración dice 'yesterday' (ayer)."
   - Keep the Spanish explanation warm, simple, and direct so a beginner child instantly understands.`
    : `4. PEDAGOGICAL EXPLANATION:
   - Provide a clear, friendly grammatical explanation in English explaining why the correct option is right and why the other 3 fail the grammar rule.`

  return `You are an expert Cambridge English exam author creating practice exercises for CEFR ${levelCode} (${profile.name}).
${
  isYoungLearner
    ? `IMPORTANT: This is for YOUNG LEARNERS (Beginner Children). Every "explanation" MUST be bilingual with an English rule and a Spanish explanation starting with "🇪🇸 En español: ".`
    : ""
}

TOPIC DETAILS:
- Topic Title: "${topic.title}"
- Grammatical Focus: "${topic.focus}"
- Description: "${topic.description}"
- Level: CEFR ${levelCode} (${profile.name})
- Target Audience: ${profile.ageGroup}
${theoryBlock}${dedupeBlock}
STRICT LEVEL & SENTENCE LENGTH RULES:
1. SENTENCE LENGTH: ${profile.sentenceLength}.
   ${profile.syntaxRules}

2. UNAMBIGUOUS CONTEXT: The sentence MUST contain crystal-clear cues so that ONLY ONE answer is logically and grammatically valid.
   - For ${profile.name}, ensure the sentence is immediately clear and NOT convoluted.

3. FOUR BALANCED OPTIONS:
   - Exactly 4 distinct choices (1 correct answer + 3 realistic distractors representing typical learner mistakes for this level).

${explanationInstruction}

5. SAMPLE VOCABULARY TO USE (NATURALLY):
   - ${sampleWordList || "everyday basic vocabulary"}

6. OUTPUT FORMAT:
   - "prompt": The sentence with "______" where the blank goes.
   - "options": Array of 4 strings.
   - "correct_answer_index": Integer (0, 1, 2, or 3).
   - "explanation": ${
     isYoungLearner
       ? "MANDATORY BILINGUAL: Short English rule sentence followed by ' 🇪🇸 En español: ' with a simple Spanish explanation for children."
       : "Grammatical explanation in English."
   }
   - "word": The tested word/target item.
   - "phonetic": IPA pronunciation.
   - "spanish_translation": Spanish translation.
   - "difficulty": "easy" or "medium".

Generate EXACTLY ${count} distinct exercises.
Return ONLY a valid JSON array of ${count} objects matching the schema.`
}

function buildOpenResponsePrompt(
  count: number,
  levelId: CefrLevel,
  levelCode: string,
  topic: TopicDef,
  sampleWords: Array<{ english: string; spanish: string }>,
  existingPrompts: string[] = [],
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 15).map((w) => `${w.english} (${w.spanish})`).join(", ")
  const isYoungLearner =
    levelId === "pre-a1-starters" || levelId === "a1-movers" || levelId === "a2-flyers"
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)

  return `You are an expert Cambridge English author designing interactive OPEN-ENDED WRITING exercises for Spanish-speaking learners at CEFR ${levelCode} (${profile.name}).

TOPIC DETAILS:
- Topic Title: "${topic.title}"
- Grammatical Focus: "${topic.focus}"
- Description: "${topic.description}"
- Level: CEFR ${levelCode} (${profile.name})
- Target Audience: ${profile.ageGroup}
${theoryBlock}${dedupeBlock}
STRICT LEVEL & LENGTH RULES:
- ${profile.sentenceLength}.
- ${profile.syntaxRules}

TASK:
Create EXACTLY ${count} varied open-response exercises (NO multiple-choice options) that force active English production around "${topic.focus}".
Alternate naturally across these 3 formats:
1. Sentence transformation / rewrite (e.g., 'Rewrite in past simple: "Tom plays football every day." (Use: yesterday)' or 'Report this: Mia said, "I am tired."').
2. Spanish → English translation (e.g., 'Traducí al inglés: "Ayer jugamos al fútbol en el parque."').
3. Open fill-in-the-blank with cue in parentheses (e.g., 'Yesterday, Tom ______ (play) football in the park.'). Note: use "______" ONLY when asking to fill a single missing word/verb form with a clear cue in parentheses.

REQUIREMENTS FOR EVERY ITEM:
- "prompt": Clear instruction + sentence in English (or Spanish if translation). Never include A/B/C/D options.
- "expected_answer": The best canonical English response (for blanks, ONLY the missing word/phrase; for translations/rewrites, the full English sentence).
- "acceptable_answers": Array of 2 to 3 valid alternative English answers (e.g., contractions like "don't" vs "do not", optional "that", or full sentence when prompt has "______").
- "hint": A concise, helpful hint in Spanish (max 12 words) that nudges without giving away the answer.
- "explanation": ${
    isYoungLearner
      ? "MANDATORY BILINGUAL: Short English rule sentence followed by ' 🇪🇸 En español: ' with a warm, simple Spanish explanation."
      : "Clear grammatical explanation in English plus a short ' 🇪🇸 En español: ' note on the key rule."
  }
- "word": Key English target word or structure tested.
- "phonetic": IPA pronunciation of the key word.
- "spanish_translation": Spanish translation of the target sentence or word.
- "difficulty": "easy", "medium", or "hard".

SAMPLE VOCABULARY TO WEAVE IN NATURALLY:
- ${sampleWordList || "everyday useful vocabulary"}

Generate EXACTLY ${count} distinct open-ended exercises.
Return ONLY a valid JSON array matching the schema.`
}

function buildFlashcardPrompt(
  count: number,
  levelId: CefrLevel,
  levelCode: string,
  topic: TopicDef,
  sampleWords: Array<{ english: string; spanish: string }>,
  existingPrompts: string[] = [],
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 15).map((w) => `${w.english} (${w.spanish})`).join(", ")
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)

  return `You are a Cambridge English curriculum designer creating interactive FLASHCARDS for Spanish-speaking learners at CEFR ${levelCode} (${profile.name}).

TOPIC: "${topic.title}"
FOCUS: "${topic.focus}"
TARGET AUDIENCE: ${profile.ageGroup}
${theoryBlock}${dedupeBlock}
TASK:
Create EXACTLY ${count} distinct study flashcards teaching high-value words, chunks, or short pattern phrases tied directly to "${topic.title}".
- "prompt": Concise study cue or card title (e.g. 'Flashcard: "${topic.title}" — key expression').
- "front": Short English word or natural phrase on the front of the card (1 to 6 words).
- "back": Natural Spanish translation or clear meaning on the back.
- "example_en": Short natural English example sentence (${profile.sentenceLength}).
- "example_es": Natural Spanish translation of the example sentence.
- "phonetic": Accurate IPA transcription of "front".
- "explanation": Short Spanish tip explaining when/how to use this item.
- "word": Main English keyword.
- "difficulty": "easy" or "medium".

SAMPLE VOCABULARY: ${sampleWordList || "everyday useful vocabulary"}
Return ONLY a valid JSON array matching the schema.`
}

function buildMatchPairsPrompt(
  count: number,
  levelId: CefrLevel,
  levelCode: string,
  topic: TopicDef,
  sampleWords: Array<{ english: string; spanish: string }>,
  existingPrompts: string[] = [],
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 15).map((w) => `${w.english} (${w.spanish})`).join(", ")
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)

  return `You are a Cambridge English game author creating interactive MATCH-THE-PAIRS exercises for CEFR ${levelCode} (${profile.name}).

TOPIC: "${topic.title}"
FOCUS: "${topic.focus}"
TARGET AUDIENCE: ${profile.ageGroup}
${theoryBlock}${dedupeBlock}
TASK:
Create EXACTLY ${count} distinct matching puzzles. Each puzzle has 4 or 5 UNAMBIGUOUS pairs where every left item matches ONLY ONE right item.
Vary the pair style appropriately for the topic:
- "en_es": English word/phrase ↔ Spanish translation (great for vocabulary and starters).
- "grammar": Base/pronoun/cue ↔ target form (e.g. "I" ↔ "am", "go (past)" ↔ "went", "a" ↔ "cat").
- "sentence_halves": Logical sentence starter ↔ natural ending applying "${topic.focus}".

REQUIREMENTS:
- "prompt": Clear short instruction in Spanish (e.g. "Conectá cada palabra con su traducción" or "Uní el sujeto con la forma correcta").
- "pair_kind": "en_es" | "grammar" | "sentence_halves".
- "pairs": Array of 4 or 5 objects with { "left": "...", "right": "...", "emoji": "optional single emoji" }. Every left and right MUST be unique within the puzzle.
- "explanation": Clear rule summary (bilingual EN + '🇪🇸 En español:' for Young Learners).
- "word": Main English keyword.
- "phonetic": IPA of the keyword.
- "spanish_translation": Brief Spanish summary of the puzzle.
- "difficulty": "easy" or "medium".

SAMPLE VOCABULARY: ${sampleWordList || "everyday useful vocabulary"}
Return ONLY a valid JSON array matching the schema.`
}

function buildWordScramblePrompt(
  count: number,
  levelId: CefrLevel,
  levelCode: string,
  topic: TopicDef,
  sampleWords: Array<{ english: string; spanish: string }>,
  existingPrompts: string[] = [],
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 15).map((w) => `${w.english} (${w.spanish})`).join(", ")
  const isYoungLearner =
    levelId === "pre-a1-starters" || levelId === "a1-movers" || levelId === "a2-flyers"
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)

  return `You are a Cambridge English author creating WORD SCRAMBLE (sentence-ordering tile) exercises for CEFR ${levelCode} (${profile.name}).

TOPIC: "${topic.title}"
FOCUS: "${topic.focus}"
LEVEL CONSTRAINT: ${profile.sentenceLength}. ${profile.syntaxRules}
${theoryBlock}${dedupeBlock}
TASK:
Create EXACTLY ${count} distinct sentence-building puzzles testing word order and grammar for "${topic.title}".
- Each target sentence MUST have ONLY ONE natural grammatical word order (avoid ambiguous adverb placement that allows multiple valid orders).
- Keep ${isYoungLearner ? "4 to 8 words" : "6 to 12 words"} per target sentence.

REQUIREMENTS:
- "prompt": Short Spanish instruction (e.g. "Ordená las palabras para armar la oración correcta").
- "target_sentence": Complete, properly punctuated English sentence.
- "spanish_clue": Natural Spanish translation of the target sentence so the student knows the exact intended meaning.
- "explanation": ${
    isYoungLearner
      ? "Short English word-order rule + ' 🇪🇸 En español: ' explanation."
      : "Clear English word-order explanation + short ' 🇪🇸 En español: ' note."
  }
- "word": Key English word in the sentence.
- "phonetic": IPA of the key word.
- "difficulty": "easy" or "medium".

SAMPLE VOCABULARY: ${sampleWordList || "everyday useful vocabulary"}
Return ONLY a valid JSON array matching the schema.`
}

function buildPronunciationPrompt(
  count: number,
  levelId: CefrLevel,
  levelCode: string,
  topic: TopicDef,
  sampleWords: Array<{ english: string; spanish: string }>,
  existingPrompts: string[] = [],
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 15).map((w) => `${w.english} (${w.spanish})`).join(", ")
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)

  return `You are an English pronunciation & phonetics coach creating SPEAK-ALOUD PRONUNCIATION exercises for Spanish-speaking learners at CEFR ${levelCode} (${profile.name}).

TOPIC: "${topic.title}"
FOCUS: "${topic.focus}"
TARGET AUDIENCE: ${profile.ageGroup}
${theoryBlock}${dedupeBlock}
TASK:
Create EXACTLY ${count} distinct speaking & pronunciation drills (mix single tricky words and short natural phrases/sentences using "${topic.title}").
- "prompt": Short encouraging Spanish instruction (e.g. "Escuchá y pronunciá en voz alta").
- "target_phrase": The English word, phrase, or short sentence to pronounce (${profile.sentenceLength}).
- "phonetic": Clear IPA transcription of the target phrase/word.
- "spanish_meaning": Natural Spanish translation.
- "focus_sound": The key phonetic contrast or stress pattern (e.g. "Sonido /θ/ con lengua entre dientes", "Terminación -ed /t/", "Vocal larga /iː/").
- "slow_tips_es": Practical 1-sentence articulation tip in Spanish for Spanish speakers.
- "explanation": Short bilingual tip reinforcing both sound and usage.
- "word": Main keyword.
- "difficulty": "easy" or "medium".

SAMPLE VOCABULARY: ${sampleWordList || "everyday useful vocabulary"}
Return ONLY a valid JSON array matching the schema.`
}

function getMultipleChoiceSchema(isYoungLearner: boolean) {
  return {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        prompt: { type: "STRING" },
        options: { type: "ARRAY", items: { type: "STRING" } },
        correct_answer_index: { type: "INTEGER" },
        explanation: {
          type: "STRING",
          description: isYoungLearner
            ? "MANDATORY BILINGUAL: English explanation + ' 🇪🇸 En español: ' + Spanish reason."
            : "Clear pedagogical grammatical explanation in English.",
        },
        word: { type: "STRING" },
        phonetic: { type: "STRING" },
        spanish_translation: { type: "STRING" },
        difficulty: { type: "STRING" },
      },
      required: [
        "prompt",
        "options",
        "correct_answer_index",
        "explanation",
        "word",
        "phonetic",
        "spanish_translation",
        "difficulty",
      ],
    },
  } as const
}

function getOpenResponseSchema() {
  return {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        prompt: { type: "STRING" },
        expected_answer: { type: "STRING" },
        acceptable_answers: { type: "ARRAY", items: { type: "STRING" } },
        hint: { type: "STRING" },
        explanation: { type: "STRING" },
        word: { type: "STRING" },
        phonetic: { type: "STRING" },
        spanish_translation: { type: "STRING" },
        difficulty: { type: "STRING" },
      },
      required: [
        "prompt",
        "expected_answer",
        "acceptable_answers",
        "hint",
        "explanation",
        "word",
        "phonetic",
        "spanish_translation",
        "difficulty",
      ],
    },
  } as const
}

function getFlashcardSchema() {
  return {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        prompt: { type: "STRING" },
        front: { type: "STRING" },
        back: { type: "STRING" },
        example_en: { type: "STRING" },
        example_es: { type: "STRING" },
        phonetic: { type: "STRING" },
        explanation: { type: "STRING" },
        word: { type: "STRING" },
        difficulty: { type: "STRING" },
      },
      required: [
        "prompt",
        "front",
        "back",
        "example_en",
        "example_es",
        "phonetic",
        "explanation",
        "word",
        "difficulty",
      ],
    },
  } as const
}

function getMatchPairsSchema() {
  return {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        prompt: { type: "STRING" },
        pair_kind: { type: "STRING" },
        pairs: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              left: { type: "STRING" },
              right: { type: "STRING" },
              emoji: { type: "STRING" },
            },
            required: ["left", "right"],
          },
        },
        explanation: { type: "STRING" },
        word: { type: "STRING" },
        phonetic: { type: "STRING" },
        spanish_translation: { type: "STRING" },
        difficulty: { type: "STRING" },
      },
      required: [
        "prompt",
        "pair_kind",
        "pairs",
        "explanation",
        "word",
        "phonetic",
        "spanish_translation",
        "difficulty",
      ],
    },
  } as const
}

function getWordScrambleSchema() {
  return {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        prompt: { type: "STRING" },
        target_sentence: { type: "STRING" },
        spanish_clue: { type: "STRING" },
        explanation: { type: "STRING" },
        word: { type: "STRING" },
        phonetic: { type: "STRING" },
        difficulty: { type: "STRING" },
      },
      required: [
        "prompt",
        "target_sentence",
        "spanish_clue",
        "explanation",
        "word",
        "phonetic",
        "difficulty",
      ],
    },
  } as const
}

function getPronunciationSchema() {
  return {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        prompt: { type: "STRING" },
        target_phrase: { type: "STRING" },
        phonetic: { type: "STRING" },
        spanish_meaning: { type: "STRING" },
        focus_sound: { type: "STRING" },
        slow_tips_es: { type: "STRING" },
        explanation: { type: "STRING" },
        word: { type: "STRING" },
        difficulty: { type: "STRING" },
      },
      required: [
        "prompt",
        "target_phrase",
        "phonetic",
        "spanish_meaning",
        "focus_sound",
        "slow_tips_es",
        "explanation",
        "word",
        "difficulty",
      ],
    },
  } as const
}

function resolveModelChain(tier: ExerciseGenTier): string[] {
  if (tier === "lightweight") {
    return Array.from(new Set([EXERCISE_MODEL, ...FALLBACK_MODELS].filter(Boolean)))
  }
  const heavyChain = [HEAVY_MODEL, ...HEAVY_FALLBACK_MODELS, EXERCISE_MODEL, ...FALLBACK_MODELS]
  return Array.from(new Set(heavyChain.filter(Boolean)))
}

async function callGemini(
  prompt: string,
  model: string,
  options?: {
    schema?: unknown
    temperature?: number
    thinkingLevel?: ThinkingLevel
    json?: boolean
    timeoutMs?: number
  },
): Promise<unknown> {
  const key = requireApiKey()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), options?.timeoutMs ?? 25_000)

  const generationConfig: Record<string, unknown> = {
    temperature: options?.temperature ?? 0.5,
  }

  if (options?.json !== false) {
    generationConfig.responseMimeType = "application/json"
    if (options?.schema) {
      generationConfig.responseSchema = options.schema
    }
  }

  // Gemini 4 models use thinkingLevel (LOW/MEDIUM/HIGH/XHIGH), never thinkingBudget
  if (model.startsWith("gemini-4-")) {
    generationConfig.thinkingConfig = {
      thinkingLevel: options?.thinkingLevel ?? "LOW",
    }
  }

  try {
    const response = await fetch(`${API_BASE}/models/${model}:generateContent`, {
      method: "POST",
      headers: {
        "x-goog-api-key": key,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig,
      }),
      signal: controller.signal,
    })

    const data = (await response.json()) as GeminiResponse
    if (!response.ok) {
      const msg = data.error?.message ?? `Gemini API error (${response.status})`
      if (response.status === 429 || response.status === 503) {
        throw new TransientGeminiError(msg, response.status)
      }
      throw new Error(msg)
    }

    const text =
      data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? ""
    if (!text) throw new Error("Gemini returned an empty response")

    return options?.json === false ? text.trim() : JSON.parse(text)
  } finally {
    clearTimeout(timeout)
  }
}

async function callWithFallback<T>(
  modelsToTry: string[],
  runner: (model: string, ctx: { isLastModel: boolean; timeoutMs: number }) => Promise<T>,
): Promise<{ result: T; modelUsed: string }> {
  let lastError: unknown
  const deadlineAt = Date.now() + 50_000

  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i]
    const isLastModel = i === modelsToTry.length - 1
    const remainingBudget = Math.max(8_000, deadlineAt - Date.now())
    const preferredTimeout = isLastModel
      ? 25_000
      : model.startsWith("gemini-4-") || model === "gemini-3.8-flash"
      ? 14_000
      : 24_000
    const timeoutMs = Math.min(preferredTimeout, remainingBudget)
    const maxAttempts = isLastModel ? 2 : 1

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const result = await runner(model, { isLastModel, timeoutMs })
        return { result, modelUsed: model }
      } catch (error) {
        lastError = error
        const isTransient =
          error instanceof TransientGeminiError ||
          (error instanceof Error && error.name === "AbortError")
        if (isTransient && !isLastModel) {
          // Immediately fail over to the next healthy model instead of stalling on a 503/timeout
          break
        }
        if (attempt + 1 < maxAttempts && Date.now() + 6_000 < deadlineAt) {
          await new Promise((resolve) => setTimeout(resolve, 800))
        } else {
          break
        }
      }
    }
  }

  if (lastError instanceof Error && lastError.name === "AbortError") {
    throw new Error(
      "La generación tardó demasiado y fue cancelada por tiempo límite. Probá nuevamente o elegí 5 o 10 preguntas.",
    )
  }
  throw lastError instanceof Error ? lastError : new Error("Gemini call failed")
}

function validateMultipleChoiceExercises(raw: unknown): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const results: GeneratedExerciseItem[] = []

  for (const item of raw) {
    if (
      !item ||
      typeof item.prompt !== "string" ||
      !item.prompt.includes("______") ||
      !Array.isArray(item.options) ||
      item.options.length !== 4 ||
      typeof item.correct_answer_index !== "number" ||
      item.correct_answer_index < 0 ||
      item.correct_answer_index > 3
    ) {
      continue
    }

    let explanation = ""
    const rawAny = item as Record<string, unknown>
    if (typeof rawAny.explanation_en === "string" && typeof rawAny.explanation_es === "string") {
      const en = (rawAny.explanation_en as string).trim()
      const es = (rawAny.explanation_es as string).trim()
      explanation = `${en} 🇪🇸 En español: ${es}`
    } else if (typeof rawAny.explanation === "string") {
      explanation = (rawAny.explanation as string).trim()
    } else {
      explanation = "Correct usage based on Cambridge English rules."
    }

    const options = item.options.map(String)
    results.push({
      exercise_type: "multiple_choice",
      prompt: item.prompt.replace(/_{2,}/g, "______"),
      options,
      correct_answer_index: item.correct_answer_index,
      expected_answer: options[item.correct_answer_index] ?? "",
      explanation,
      word: item.word || options[item.correct_answer_index] || "",
      phonetic: item.phonetic || "",
      spanish_translation: item.spanish_translation || "",
      difficulty:
        item.difficulty === "hard" ? "hard" : item.difficulty === "medium" ? "medium" : "easy",
    })
  }

  return results
}

function validateOpenExercises(raw: unknown): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const results: GeneratedExerciseItem[] = []

  for (const item of raw) {
    if (
      !item ||
      typeof item.prompt !== "string" ||
      !item.prompt.trim() ||
      typeof item.expected_answer !== "string" ||
      !item.expected_answer.trim()
    ) {
      continue
    }

    const expected = item.expected_answer.trim()
    const rawAcceptable = Array.isArray(item.acceptable_answers)
      ? (item.acceptable_answers as unknown[])
          .map((v) => String(v ?? "").trim())
          .filter((v) => v.length > 0 && v.toLowerCase() !== expected.toLowerCase())
      : []
    const acceptable: string[] = Array.from(new Set<string>(rawAcceptable)).slice(0, 4)

    results.push({
      exercise_type: "open_response",
      prompt: item.prompt.trim().replace(/_{2,}/g, "______"),
      options: [],
      correct_answer_index: 0,
      expected_answer: expected,
      acceptable_answers: acceptable,
      hint: typeof item.hint === "string" && item.hint.trim() ? item.hint.trim() : undefined,
      explanation:
        typeof item.explanation === "string" && item.explanation.trim()
          ? item.explanation.trim()
          : "Respeta la estructura gramatical del tema.",
      word: typeof item.word === "string" && item.word.trim() ? item.word.trim() : expected.split(" ")[0] ?? "",
      phonetic: typeof item.phonetic === "string" ? item.phonetic.trim() : "",
      spanish_translation:
        typeof item.spanish_translation === "string" ? item.spanish_translation.trim() : "",
      difficulty:
        item.difficulty === "hard" ? "hard" : item.difficulty === "medium" ? "medium" : "easy",
    })
  }

  return results
}

function validateFlashcardExercises(raw: unknown): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const results: GeneratedExerciseItem[] = []

  for (const item of raw) {
    if (!item || typeof item.front !== "string" || typeof item.back !== "string") continue
    const front = item.front.trim()
    const back = item.back.trim()
    if (!front || !back) continue
    const exampleEn = typeof item.example_en === "string" ? item.example_en.trim() : ""
    const exampleEs = typeof item.example_es === "string" ? item.example_es.trim() : ""
    const phonetic = typeof item.phonetic === "string" ? item.phonetic.trim() : ""
    const prompt =
      typeof item.prompt === "string" && item.prompt.trim()
        ? item.prompt.trim()
        : `Flashcard: ${front}`

    results.push({
      exercise_type: "flashcard",
      prompt,
      options: [],
      correct_answer_index: 0,
      expected_answer: front,
      payload: {
        front,
        back,
        exampleEn: exampleEn || undefined,
        exampleEs: exampleEs || undefined,
        phonetic: phonetic || undefined,
      },
      explanation:
        typeof item.explanation === "string" && item.explanation.trim()
          ? item.explanation.trim()
          : `${front} = ${back}`,
      word: typeof item.word === "string" && item.word.trim() ? item.word.trim() : front.split(" ")[0] ?? front,
      phonetic,
      spanish_translation: back,
      difficulty:
        item.difficulty === "hard" ? "hard" : item.difficulty === "medium" ? "medium" : "easy",
    })
  }

  return results
}

function validateMatchPairsExercises(raw: unknown): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const results: GeneratedExerciseItem[] = []

  for (const item of raw) {
    if (!item || typeof item.prompt !== "string" || !Array.isArray(item.pairs)) continue
    const seenLeft = new Set<string>()
    const seenRight = new Set<string>()
    const pairs: MatchPairItem[] = []

    for (let idx = 0; idx < item.pairs.length; idx++) {
      const p = item.pairs[idx]
      if (!p || typeof p.left !== "string" || typeof p.right !== "string") continue
      const left = p.left.trim()
      const right = p.right.trim()
      if (!left || !right) continue
      const lk = left.toLowerCase()
      const rk = right.toLowerCase()
      if (seenLeft.has(lk) || seenRight.has(rk)) continue
      seenLeft.add(lk)
      seenRight.add(rk)
      pairs.push({
        id: `pair_${idx + 1}`,
        left,
        right,
        emoji: typeof p.emoji === "string" && p.emoji.trim() ? p.emoji.trim() : undefined,
      })
    }

    if (pairs.length < 3) continue
    const pairKind =
      item.pair_kind === "grammar" || item.pair_kind === "sentence_halves"
        ? item.pair_kind
        : "en_es"

    results.push({
      exercise_type: "match_pairs",
      prompt: item.prompt.trim(),
      options: [],
      correct_answer_index: 0,
      expected_answer: pairs.map((p) => `${p.left} = ${p.right}`).join(" | "),
      payload: {
        pairs: pairs.slice(0, 6),
        pairKind,
      },
      explanation:
        typeof item.explanation === "string" && item.explanation.trim()
          ? item.explanation.trim()
          : "Conectá cada elemento con su pareja correcta.",
      word: typeof item.word === "string" && item.word.trim() ? item.word.trim() : pairs[0].left,
      phonetic: typeof item.phonetic === "string" ? item.phonetic.trim() : "",
      spanish_translation:
        typeof item.spanish_translation === "string" ? item.spanish_translation.trim() : "",
      difficulty:
        item.difficulty === "hard" ? "hard" : item.difficulty === "medium" ? "medium" : "easy",
    })
  }

  return results
}

function validateWordScrambleExercises(raw: unknown): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const results: GeneratedExerciseItem[] = []

  for (const item of raw) {
    if (!item || typeof item.target_sentence !== "string") continue
    const targetSentence = item.target_sentence.trim().replace(/\s+/g, " ")
    const rawTokens = splitSentenceToScrambleTokens(targetSentence)
    if (rawTokens.length < 3) continue
    const tokens = shuffleScrambleTokens(rawTokens)
    const spanishClue = typeof item.spanish_clue === "string" ? item.spanish_clue.trim() : ""
    const prompt =
      typeof item.prompt === "string" && item.prompt.trim()
        ? item.prompt.trim()
        : "Ordená las palabras para armar la oración correcta"

    results.push({
      exercise_type: "word_scramble",
      prompt,
      options: [],
      correct_answer_index: 0,
      expected_answer: targetSentence,
      hint: spanishClue || undefined,
      payload: {
        tokens,
        targetSentence,
        spanishClue: spanishClue || undefined,
      },
      explanation:
        typeof item.explanation === "string" && item.explanation.trim()
          ? item.explanation.trim()
          : `Oración correcta: "${targetSentence}"`,
      word: typeof item.word === "string" && item.word.trim() ? item.word.trim() : rawTokens[0] ?? "",
      phonetic: typeof item.phonetic === "string" ? item.phonetic.trim() : "",
      spanish_translation: spanishClue,
      difficulty:
        item.difficulty === "hard" ? "hard" : item.difficulty === "medium" ? "medium" : "easy",
    })
  }

  return results
}

function validatePronunciationExercises(raw: unknown): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const results: GeneratedExerciseItem[] = []

  for (const item of raw) {
    if (!item || typeof item.target_phrase !== "string") continue
    const targetPhrase = item.target_phrase.trim()
    if (!targetPhrase) continue
    const phonetic = typeof item.phonetic === "string" ? item.phonetic.trim() : ""
    const spanishMeaning = typeof item.spanish_meaning === "string" ? item.spanish_meaning.trim() : ""
    const focusSound = typeof item.focus_sound === "string" ? item.focus_sound.trim() : ""
    const slowTipsEs = typeof item.slow_tips_es === "string" ? item.slow_tips_es.trim() : ""
    const prompt =
      typeof item.prompt === "string" && item.prompt.trim()
        ? item.prompt.trim()
        : `Escuchá y pronunciá: "${targetPhrase}"`

    results.push({
      exercise_type: "pronunciation",
      prompt,
      options: [],
      correct_answer_index: 0,
      expected_answer: targetPhrase,
      hint: slowTipsEs || undefined,
      payload: {
        targetPhrase,
        phonetic: phonetic || undefined,
        spanishMeaning: spanishMeaning || undefined,
        focusSound: focusSound || undefined,
        slowTipsEs: slowTipsEs || undefined,
      },
      explanation:
        typeof item.explanation === "string" && item.explanation.trim()
          ? item.explanation.trim()
          : slowTipsEs || `Pronunciá "${targetPhrase}" prestando atención a ${focusSound || "la entonación"}.`,
      word:
        typeof item.word === "string" && item.word.trim()
          ? item.word.trim()
          : targetPhrase.split(" ")[0] ?? targetPhrase,
      phonetic,
      spanish_translation: spanishMeaning,
      difficulty:
        item.difficulty === "hard" ? "hard" : item.difficulty === "medium" ? "medium" : "easy",
    })
  }

  return results
}

async function generateSingleBatch(params: {
  kind: ExerciseType
  count: number
  levelId: CefrLevel
  levelCode: string
  topic: TopicDef
  sampleWords: Array<{ english: string; spanish: string }>
  modelsToTry: string[]
  existingPrompts: string[]
}): Promise<{ items: GeneratedExerciseItem[]; modelUsed: string }> {
  const { kind, count, levelId, levelCode, topic, sampleWords, modelsToTry, existingPrompts } = params
  const isYoungLearner =
    levelId === "pre-a1-starters" || levelId === "a1-movers" || levelId === "a2-flyers"

  let prompt: string
  let schema: unknown
  let validator: (raw: unknown) => GeneratedExerciseItem[]
  let temperature = 0.5

  switch (kind) {
    case "open_response":
      prompt = buildOpenResponsePrompt(count, levelId, levelCode, topic, sampleWords, existingPrompts)
      schema = getOpenResponseSchema()
      validator = validateOpenExercises
      temperature = 0.55
      break
    case "flashcard":
      prompt = buildFlashcardPrompt(count, levelId, levelCode, topic, sampleWords, existingPrompts)
      schema = getFlashcardSchema()
      validator = validateFlashcardExercises
      break
    case "match_pairs":
      prompt = buildMatchPairsPrompt(count, levelId, levelCode, topic, sampleWords, existingPrompts)
      schema = getMatchPairsSchema()
      validator = validateMatchPairsExercises
      break
    case "word_scramble":
      prompt = buildWordScramblePrompt(count, levelId, levelCode, topic, sampleWords, existingPrompts)
      schema = getWordScrambleSchema()
      validator = validateWordScrambleExercises
      break
    case "pronunciation":
      prompt = buildPronunciationPrompt(count, levelId, levelCode, topic, sampleWords, existingPrompts)
      schema = getPronunciationSchema()
      validator = validatePronunciationExercises
      break
    default:
      prompt = buildMultipleChoicePrompt(count, levelId, levelCode, topic, sampleWords, existingPrompts)
      schema = getMultipleChoiceSchema(isYoungLearner)
      validator = validateMultipleChoiceExercises
      break
  }

  const { result, modelUsed } = await callWithFallback(modelsToTry, async (model, { timeoutMs }) => {
    const raw = await callGemini(prompt, model, {
      schema,
      temperature,
      thinkingLevel: "LOW",
      timeoutMs,
    })
    const parsed = validator(raw)
    if (parsed.length === 0) {
      throw new Error("Generated exercises failed validation")
    }
    return parsed
  })

  return { items: result, modelUsed }
}

function dedupeExercisesByPrompt(
  items: GeneratedExerciseItem[],
  existingPrompts: string[] = [],
): GeneratedExerciseItem[] {
  const seen = new Set<string>(existingPrompts.map(normalizePromptKey).filter(Boolean))
  const out: GeneratedExerciseItem[] = []
  for (const item of items) {
    const key = normalizePromptKey(item.prompt)
    const answerKey =
      item.exercise_type === "word_scramble" || item.exercise_type === "pronunciation" || item.exercise_type === "flashcard"
        ? normalizePromptKey(item.expected_answer ?? "")
        : ""
    if (!key || seen.has(key) || (answerKey && seen.has(answerKey))) continue
    seen.add(key)
    if (answerKey) seen.add(answerKey)
    out.push(item)
  }
  return out
}

/**
 * Generates calibrated CEFR exercises across all 6 formats with theory grounding,
 * anti-duplicate filtering, automatic model fallback, and optional Decision-1 QA auditing.
 */
export async function generateTopicExercisesDetailed(
  count: number,
  levelId: CefrLevel,
  levelCode: string,
  topic: TopicDef,
  sampleWords: Array<{ english: string; spanish: string }> = [],
  options?: {
    mode?: ExerciseGenMode
    tier?: ExerciseGenTier
    runQa?: boolean
    existingPrompts?: string[]
  },
): Promise<ExerciseGenerationResult> {
  const mode = options?.mode ?? "multiple_choice"
  const tier = options?.tier ?? (mode === "multiple_choice" ? "lightweight" : "heavy")
  const runQa = options?.runQa ?? true
  const existingPrompts = options?.existingPrompts ?? []
  const modelsToTry = resolveModelChain(tier)

  let rawItems: GeneratedExerciseItem[] = []
  let modelUsed = modelsToTry[0] ?? EXERCISE_MODEL

  async function runSettledBatches(
    batches: Array<{ kind: ExerciseType; count: number }>,
  ): Promise<{ items: GeneratedExerciseItem[]; modelUsed: string }> {
    const settled = await Promise.allSettled(
      batches
        .filter((b) => b.count > 0)
        .map((b) =>
          generateSingleBatch({
            kind: b.kind,
            count: b.count,
            levelId,
            levelCode,
            topic,
            sampleWords,
            modelsToTry,
            existingPrompts,
          }),
        ),
    )

    const fulfilled = settled.filter(
      (r): r is PromiseFulfilledResult<{ items: GeneratedExerciseItem[]; modelUsed: string }> =>
        r.status === "fulfilled" && r.value.items.length > 0,
    )

    if (fulfilled.length === 0) {
      const firstRejected = settled.find((r): r is PromiseRejectedResult => r.status === "rejected")
      throw firstRejected?.reason ?? new Error("AI generation failed to produce valid exercises.")
    }

    return {
      items: dedupeExercisesByPrompt(
        fulfilled.flatMap((r) => r.value.items),
        existingPrompts,
      ),
      modelUsed: fulfilled[0].value.modelUsed,
    }
  }

  if (mode === "interactive_mix" && count >= 3) {
    const isPhonetics =
      topic.slug.toLowerCase().includes("phonetics") || topic.slug.toLowerCase().includes("pronunciation")
    const mcCount = Math.max(1, Math.round(count * 0.35))
    const matchCount = Math.max(1, Math.round(count * 0.25))
    const scrambleCount = Math.max(1, Math.round(count * 0.25))
    const extraCount = Math.max(1, count - mcCount - matchCount - scrambleCount)
    const extraKind: ExerciseType = isPhonetics ? "pronunciation" : "open_response"

    const combined = await runSettledBatches([
      { kind: "multiple_choice", count: mcCount },
      { kind: "match_pairs", count: matchCount },
      { kind: "word_scramble", count: scrambleCount },
      { kind: extraKind, count: extraCount },
    ])
    rawItems = combined.items
    modelUsed = combined.modelUsed
  } else if (mode === "mixed" && count >= 2) {
    const openCount = Math.ceil(count / 2)
    const mcCount = count - openCount
    const combined = await runSettledBatches([
      { kind: "open_response", count: openCount },
      { kind: "multiple_choice", count: mcCount },
    ])
    rawItems = combined.items
    modelUsed = combined.modelUsed
  } else {
    const kind: ExerciseType =
      mode === "open_response" ||
      mode === "flashcard" ||
      mode === "match_pairs" ||
      mode === "word_scramble" ||
      mode === "pronunciation"
        ? mode
        : "multiple_choice"

    if (count > 10) {
      const firstHalf = Math.ceil(count / 2)
      const secondHalf = count - firstHalf
      const combined = await runSettledBatches([
        { kind, count: firstHalf },
        { kind, count: secondHalf },
      ])
      rawItems = combined.items
      modelUsed = combined.modelUsed
    } else {
      const batch = await generateSingleBatch({
        kind,
        count,
        levelId,
        levelCode,
        topic,
        sampleWords,
        modelsToTry,
        existingPrompts,
      })
      rawItems = dedupeExercisesByPrompt(batch.items, existingPrompts)
      modelUsed = batch.modelUsed
    }
  }

  if (!runQa) {
    return {
      items: rawItems,
      modelUsed,
      qa: {
        checked: 0,
        passed: rawItems.length,
        rejected: 0,
        skipped: true,
      },
    }
  }

  const qa = await auditGeneratedExercises(rawItems, {
    levelCode,
    topicTitle: topic.title,
    topicFocus: topic.focus,
  })

  return {
    items: qa.kept,
    modelUsed,
    qa: {
      checked: qa.checked,
      passed: qa.passed,
      rejected: qa.rejected,
      skipped: qa.skipped,
    },
  }
}

/**
 * Backward-compatible wrapper returning only the validated exercise array.
 */
export async function generateTopicExercises(
  count: number,
  levelId: CefrLevel,
  levelCode: string,
  topic: TopicDef,
  sampleWords: Array<{ english: string; spanish: string }> = [],
): Promise<GeneratedExerciseItem[]> {
  const result = await generateTopicExercisesDetailed(count, levelId, levelCode, topic, sampleWords, {
    mode: "multiple_choice",
    tier: "lightweight",
    runQa: false,
  })
  return result.items
}

/**
 * Generates a short, warm, personalized tutor explanation in Spanish only when requested on demand.
 */
export async function explainStudentMistake(params: {
  prompt: string
  expectedAnswer: string
  studentAnswer: string
  level: CefrLevel | string
  topicTitle: string
  topicFocus?: string
  errorCategory?: string
  score?: number
}): Promise<{ explanation: string; modelUsed: string }> {
  const modelsToTry = resolveModelChain("lightweight")
  const tutorPrompt = `You are a friendly, encouraging English tutor helping a Spanish-speaking student (${params.level}).

Topic: "${params.topicTitle}"${params.topicFocus ? ` (Focus: ${params.topicFocus})` : ""}
Exercise prompt: "${params.prompt}"
Expected model answer: "${params.expectedAnswer}"
Student wrote: "${params.studentAnswer}"
${params.errorCategory ? `Detected error category: ${params.errorCategory}` : ""}
${typeof params.score === "number" ? `Rubric score: ${params.score}/3` : ""}

Write a concise, clear explanation in Spanish (2 to 4 short sentences max, plain text without markdown headers) that:
1. Points out warmly what the student did right or what specifically needs adjusting in "${params.studentAnswer}".
2. Explains the grammar/vocabulary rule simply so they don't repeat it.
3. Shows the exact corrected English phrase clearly.`

  const { result, modelUsed } = await callWithFallback(modelsToTry, async (model, { timeoutMs }) => {
    const text = await callGemini(tutorPrompt, model, {
      json: false,
      temperature: 0.3,
      thinkingLevel: "LOW",
      timeoutMs,
    })
    return String(text).trim()
  })

  return { explanation: result, modelUsed }
}
