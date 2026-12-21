import aiModelsConfig from "@/config/ai-models.json"
import {
  extractYoutubeVideoId,
  shuffleScrambleTokens,
  splitSentenceToScrambleTokens,
  type CambridgeListeningPayload,
  type CambridgeListeningQuestion,
  type CambridgeReadingArtifactType,
  type CambridgeReadingPayload,
  type CambridgeSpeakingPayload,
  type CambridgeSpeakingTurn,
  type CambridgeWritingPayload,
  type ExercisePayload,
  type ExerciseType,
  type MatchPairItem,
} from "./exercise-payloads"
import { auditGeneratedExercises } from "./gemini-decisions"
import type { CefrLevel } from "./question-bank"
import { getDefaultTopicTheoryData, type TopicDef, type TopicTheoryData } from "./topics"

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
  | "cambridge_reading"
  | "cambridge_listening"
  | "cambridge_speaking"
  | "cambridge_writing"
export type ExerciseGenTier = "lightweight" | "heavy"
export type ThinkingLevel = "LOW" | "MEDIUM" | "HIGH" | "XHIGH"
export type InlineImageInput = { mimeType: string; data: string }
export type InlineAudioInput = { mimeType: string; data: string }
export type CaptureMode = "digitize" | "similar"
export type SpeakingGenerationContext = {
  speakingMode: "guided_choices" | "photo_discussion"
  imageUrl?: string
}
export type ListeningGenerationContext = {
  audioSource?: "upload" | "recording" | "youtube"
  audioUrl?: string
  youtubeUrl?: string
  youtubeVideoId?: string
  startSec?: number
  endSec?: number
  maxPlays?: number
  transcript?: string
  inlineAudio?: InlineAudioInput
}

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
    sentenceLength: "SHORT (5 to 9 words)",
    maxWords: 9,
    syntaxRules:
      "STRICT A1 CAP: Keep sentences short (5 to 9 words max). Use ONLY elementary A1 vocabulary (family, school, sports, hobbies, home, food, weather, town). Simple time markers (yesterday, now, every day). Only 'and', 'but', or 'or' — NEVER subordinate clauses or B1/B2 vocabulary.",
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

function buildTeacherNotesBlock(teacherNotes?: string): string {
  const clean = teacherNotes?.trim()
  if (!clean) return ""
  return `\nTEACHER OBSERVATIONS & CUSTOM INSTRUCTIONS (PRIORITIZE THESE):
${clean}\n`
}

function composeTeacherDirectives(
  teacherNotes?: string,
  exerciseTheme?: string,
  topicTitle?: string,
  levelCode?: string,
): string | undefined {
  const cleanTheme = exerciseTheme?.trim().slice(0, 250) ?? ""
  const cleanNotes = teacherNotes?.trim().slice(0, 1200) ?? ""
  const parts: string[] = []
  if (cleanTheme) {
    parts.push(`MANDATORY THEMATIC FOCUS / KEYWORDS: "${cleanTheme}"
- Base EVERY generated exercise naturally around "${cleanTheme}" (scenarios, nouns, verbs, examples, matching pairs, flashcards, readings, or speaking prompts) while strictly practicing "${topicTitle ?? "the selected grammar topic"}" at CEFR ${levelCode ?? "target level"}.
- If the teacher wrote the theme/keywords in Spanish (e.g. "animales", "comida", "escuela"), use the corresponding natural English vocabulary appropriate for the CEFR level.
- Keep every sentence realistic and plausible (never absurd textbook nonsense).`)
  }
  if (cleanNotes) {
    parts.push(cleanNotes)
  }
  return parts.length > 0 ? parts.join("\n\n") : undefined
}

type LanguageBand = "kids" | "transition" | "immersion"

function getLanguagePolicy(levelId: CefrLevel): LanguageBand {
  if (levelId === "pre-a1-starters" || levelId === "a1-movers" || levelId === "a2-flyers") {
    return "kids"
  }
  if (levelId === "a2-key" || levelId === "b1-preliminary") {
    return "transition"
  }
  return "immersion"
}

function buildLanguagePolicyBlock(levelId: CefrLevel): string {
  const band = getLanguagePolicy(levelId)
  if (band === "kids") {
    return `\nLANGUAGE POLICY (YOUNG LEARNERS — BILINGUAL SUPPORT):
- Student-facing instructions ("prompt" in matching/word-scramble/pronunciation) and clues may use friendly Spanish so young children immediately understand the task.
- All English sentences and options must stay simple and natural.
- Explanations MUST be bilingual: short English rule followed by ' 🇪🇸 En español: ' and a warm, child-friendly Spanish explanation.\n`
  }
  if (band === "transition") {
    return `\nLANGUAGE POLICY (TRANSITION LEVEL — ENGLISH PROMPTS + OPTIONAL SPANISH HINTS):
- ALL student-facing prompts, task instructions, stems, checklists, and questions MUST be written STRICTLY in English (NEVER write Spanish instructions like "Ordená...", "Conectá...", or "Traducí al inglés:").
- "explanation" MUST be written in clear, pedagogical English.
- Only "hint" / "spanish_clue" (or optional short translation metadata) may include a brief Spanish clue to support the learner's transition to full English.\n`
  }
  return `\nLANGUAGE POLICY (UPPER LEVEL — 100% ENGLISH IMMERSION):
- ALL student-facing prompts, task instructions, hints, checklists, questions, and explanations MUST be written 100% in English.
- Do NOT write Spanish instructions, Spanish hints, or ' 🇪🇸 En español: ' summaries in prompts, hints, checklists, or explanations.
- Only pure dictionary metadata fields (like "spanish_translation" or flashcard "back"/"example_es") should contain Spanish.\n`
}

function buildRealismAndLevelBlock(levelId: CefrLevel, levelCode: string): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const vocabCeiling =
    levelId === "pre-a1-starters"
      ? `\n- PRE A1 STARTERS HARD CAP: Strictly 4 to 7 words per sentence. Use ONLY ultra-basic concrete words (family, pets, colors, toys, school, food, home). NEVER write compound clauses or words above Pre A1.`
      : levelId === "a1-movers"
      ? `\n- A1 MOVERS HARD CAP: Strictly 5 to 9 words per sentence. Use ONLY elementary A1 vocabulary (daily routine, hobbies, weather, town, sports, food, school). NEVER use B1/B2 words or complex subordinate clauses.`
      : levelId === "a2-flyers" || levelId === "a2-key"
      ? `\n- A2 VOCABULARY CEILING: 6 to 13 words. Keep vocabulary practical and concrete (shopping, travel, school, work basics, free time). Avoid C1 idioms or academic vocabulary.`
      : levelId === "b1-preliminary" || levelId === "b1-plus"
      ? `\n- B1 VOCABULARY TARGET: Natural intermediate English (work, travel, technology, friendships, plans, opinions). 8 to 18 words with clear real-world context.`
      : `\n- B2–C2 VOCABULARY TARGET: Rich, idiomatic, upper-intermediate to mastery English (workplace, culture, media, debates, nuanced collocations). Avoid overly simplistic A1 filler sentences.`
  return `\nQUALITY & REALISM RULES (MANDATORY):
- Realistic Context: Every sentence MUST reflect a plausible, modern, real-life situation (e.g., ordering coffee, talking to a coworker, texting a friend, traveling, shopping — or realistic everyday family, school, pets, and hobbies for young learners).
- Avoid "Textbook" Nonsense: Do NOT generate absurd, surreal, or unnatural sentences (e.g., "The purple elephant drinks milk on Tuesday" or "An elephant is under the table"). Every scenario must make logical real-world sense.
- Self-Contained Meaning: Each sentence must contain enough clear context so the learner understands why the word or grammar structure is used without needing extra explanation.
- Strict CEFR Level & Length: Adapt vocabulary and grammar strictly to CEFR ${levelCode} (${profile.name}) — ${profile.sentenceLength} (max ${profile.maxWords} words). ${profile.syntaxRules}${vocabCeiling}\n`
}

function buildMultipleChoicePrompt(
  count: number,
  levelId: CefrLevel,
  levelCode: string,
  topic: TopicDef,
  sampleWords: Array<{ english: string; spanish: string }>,
  existingPrompts: string[] = [],
  teacherNotes?: string,
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const slug = (topic?.slug || "").toLowerCase()
  const isPhonetics = slug.includes("phonetics") || slug.includes("pronunciation")

  const sampleWordList = sampleWords.slice(0, 15).map((w) => w.english).join(", ")
  const band = getLanguagePolicy(levelId)
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)
  const notesBlock = buildTeacherNotesBlock(teacherNotes)
  const realismBlock = buildRealismAndLevelBlock(levelId, levelCode)
  const languageBlock = buildLanguagePolicyBlock(levelId)

  if (isPhonetics) {
    return `You are a master Cambridge English phonetics author creating practice material for CEFR ${levelCode} (${profile.name}).

TOPIC: "${topic.title}"
FOCUS: "${topic.focus}"
DESCRIPTION: "${topic.description}"
TARGET AUDIENCE: ${profile.ageGroup}
${theoryBlock}${realismBlock}${languageBlock}${dedupeBlock}${notesBlock}
TASK:
Create EXACTLY ${count} multiple-choice exercises testing pronunciation, phonetic sounds (IPA), syllable stress, vowel length, or sound discrimination suited for ${profile.name}.

FORMAT REQUIREMENTS:
- Exactly 4 options per question.
- "prompt": Clear English question or realistic sentence with "______".
- "options": Array of 4 strings.
- "correct_answer_index": 0, 1, 2, or 3.
- "explanation": ${
      band === "kids"
        ? "Simple English phonetics tip followed by ' 🇪🇸 En español: ' explaining the sound in simple Spanish for children."
        : "Clear, natural explanation of the pronunciation rule strictly in English."
    }
- "word": The target word.
- "phonetic": IPA pronunciation.
- "spanish_translation": Brief Spanish gloss.
- "difficulty": "easy" or "medium".

Return ONLY a valid JSON array of ${count} objects matching the schema.`
  }

  const explanationInstruction =
    band === "kids"
      ? `4. PEDAGOGICAL EXPLANATION (BILINGUAL FOR YOUNG LEARNERS):
   - Structure: Short English rule sentence, followed by " 🇪🇸 En español: " with a warm, simple explanation in Spanish explaining WHY it is correct.`
      : `4. PEDAGOGICAL EXPLANATION (STRICTLY IN ENGLISH):
   - Provide a clear, concise grammatical explanation strictly in English explaining why the correct option is right and why the distractors fail.`

  return `You are an expert Cambridge English exam author creating practice exercises for CEFR ${levelCode} (${profile.name}).

TOPIC DETAILS:
- Topic Title: "${topic.title}"
- Grammatical Focus: "${topic.focus}"
- Description: "${topic.description}"
- Level: CEFR ${levelCode} (${profile.name})
- Target Audience: ${profile.ageGroup}
${theoryBlock}${realismBlock}${languageBlock}${dedupeBlock}${notesBlock}
EXERCISE DESIGN RULES:
1. UNAMBIGUOUS CONTEXT: The sentence MUST contain crystal-clear real-life cues so ONLY ONE option is logically and grammatically valid.

2. FOUR BALANCED OPTIONS:
   - Exactly 4 distinct choices (1 correct answer + 3 realistic distractors representing typical learner mistakes for CEFR ${levelCode}).

${explanationInstruction}

3. SAMPLE VOCABULARY TO USE (NATURALLY):
   - ${sampleWordList || "everyday basic vocabulary"}

4. OUTPUT FORMAT:
   - "prompt": Realistic English sentence with "______" where the blank goes.
   - "options": Array of 4 strings.
   - "correct_answer_index": Integer (0, 1, 2, or 3).
   - "explanation": ${
     band === "kids"
       ? "MANDATORY BILINGUAL: Short English rule sentence followed by ' 🇪🇸 En español: ' with a simple Spanish explanation for children."
       : "Clear grammatical explanation strictly in English (no Spanish)."
   }
   - "word": The tested word/target item.
   - "phonetic": IPA pronunciation.
   - "spanish_translation": Brief Spanish gloss.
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
  teacherNotes?: string,
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 15).map((w) => `${w.english} (${w.spanish})`).join(", ")
  const band = getLanguagePolicy(levelId)
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)
  const notesBlock = buildTeacherNotesBlock(teacherNotes)
  const realismBlock = buildRealismAndLevelBlock(levelId, levelCode)
  const languageBlock = buildLanguagePolicyBlock(levelId)

  const formatsInstruction =
    band === "kids"
      ? `Alternate naturally across these formats (keep every sentence 4–8 words max for Starters/Movers):
1. Simple Spanish → English translation (e.g., 'Traducí al inglés: "El libro está sobre la mesa."').
2. Short fill-in-the-blank with cue in parentheses (e.g., 'My sister ______ (like) apples.').
3. Short rewrite (e.g., 'Write the negative: "He has a bike."').`
      : band === "transition"
      ? `Alternate naturally across these ENGLISH-ONLY formats (never write Spanish translation prompts unless teacher observations request it):
1. Sentence transformation / rewrite in English (e.g., 'Rewrite in the past simple using "yesterday": "Tom plays football after school."').
2. Contextual open fill-in-the-blank with cue in parentheses (e.g., 'While I ______ (walk) home, it started to rain.').
3. Error correction or question formation in English (e.g., 'Ask a question for the answer: "She arrived at 8 p.m."').`
      : `Alternate naturally across these 100% ENGLISH formats:
1. Key word transformation / sentence rewrite (e.g., 'Rewrite starting with "Seldom": "We rarely see such dedication at work."').
2. Contextual open gap-fill with base cue (e.g., 'Had the train arrived earlier, we ______ (not / miss) the meeting.').
3. Register/error correction or clause combining in realistic workplace, travel, or everyday conversation.`

  return `You are an expert Cambridge English author designing interactive OPEN-ENDED WRITING exercises for CEFR ${levelCode} (${profile.name}).

TOPIC DETAILS:
- Topic Title: "${topic.title}"
- Grammatical Focus: "${topic.focus}"
- Description: "${topic.description}"
- Level: CEFR ${levelCode} (${profile.name})
- Target Audience: ${profile.ageGroup}
${theoryBlock}${realismBlock}${languageBlock}${dedupeBlock}${notesBlock}
TASK:
Create EXACTLY ${count} varied open-response exercises (NO multiple-choice options) that require active English production around "${topic.focus}".
${formatsInstruction}

REQUIREMENTS FOR EVERY ITEM:
- "prompt": ${
    band === "kids"
      ? "Clear instruction + sentence (English fill-in/rewrite, or Spanish when translation). Never include A/B/C/D options."
      : "Clear instruction + sentence STRICTLY IN ENGLISH. Never include A/B/C/D options or Spanish prose."
  }
- "expected_answer": The best canonical English response (for blanks, ONLY the missing word/phrase; for rewrites, the full English sentence).
- "acceptable_answers": Array of 2 to 3 valid alternative English answers (e.g., contractions like "don't" vs "do not", or full sentence when prompt has "______").
- "hint": ${
    band === "immersion"
      ? "A concise grammar/structure clue STRICTLY IN ENGLISH (max 10 words) — NEVER write Spanish here."
      : "A concise, helpful hint in Spanish (max 12 words) that nudges without giving away the answer."
  }
- "explanation": ${
    band === "kids"
      ? "MANDATORY BILINGUAL: Short English rule sentence followed by ' 🇪🇸 En español: ' with a simple Spanish explanation."
      : "Clear grammatical explanation strictly in English."
  }
- "word": Key English target word or structure tested.
- "phonetic": IPA pronunciation of the key word.
- "spanish_translation": Brief Spanish gloss of the target expression.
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
  teacherNotes?: string,
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 15).map((w) => `${w.english} (${w.spanish})`).join(", ")
  const band = getLanguagePolicy(levelId)
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)
  const notesBlock = buildTeacherNotesBlock(teacherNotes)
  const realismBlock = buildRealismAndLevelBlock(levelId, levelCode)
  const languageBlock = buildLanguagePolicyBlock(levelId)

  return `You are a Cambridge English curriculum designer creating interactive FLASHCARDS for CEFR ${levelCode} (${profile.name}).

TOPIC: "${topic.title}"
FOCUS: "${topic.focus}"
TARGET AUDIENCE: ${profile.ageGroup}
${theoryBlock}${realismBlock}${languageBlock}${dedupeBlock}${notesBlock}
TASK:
Create EXACTLY ${count} distinct study flashcards teaching high-value words, chunks, or short pattern phrases tied directly to "${topic.title}".
- "prompt": ${
    band === "kids"
      ? `Concise study cue (e.g. 'Flashcard: "${topic.title}"').`
      : `Concise English study cue (e.g. 'Vocabulary card: key expression').`
  }
- "front": Short English word or natural phrase on the front of the card (1 to 6 words).
- "back": Natural Spanish translation or clear meaning on the back.
- "example_en": Realistic, modern English example sentence (${profile.sentenceLength}).
- "example_es": Natural Spanish translation of the example sentence.
- "phonetic": Accurate IPA transcription of "front".
- "explanation": ${
    band === "kids"
      ? "Short bilingual EN + ' 🇪🇸 En español: ' usage tip."
      : "Concise usage note strictly in English."
  }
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
  teacherNotes?: string,
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 15).map((w) => `${w.english} (${w.spanish})`).join(", ")
  const band = getLanguagePolicy(levelId)
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)
  const notesBlock = buildTeacherNotesBlock(teacherNotes)
  const realismBlock = buildRealismAndLevelBlock(levelId, levelCode)
  const languageBlock = buildLanguagePolicyBlock(levelId)

  return `You are a Cambridge English game author creating interactive MATCH-THE-PAIRS exercises for CEFR ${levelCode} (${profile.name}).

TOPIC: "${topic.title}"
FOCUS: "${topic.focus}"
TARGET AUDIENCE: ${profile.ageGroup}
${theoryBlock}${realismBlock}${languageBlock}${dedupeBlock}${notesBlock}
TASK:
Create EXACTLY ${count} distinct matching puzzles. Each puzzle has 4 or 5 UNAMBIGUOUS pairs where every left item matches ONLY ONE right item in a realistic context.
${
  band === "immersion"
    ? `Use ONLY English pairs:
- "grammar": Base/cue/collocation ↔ target form (e.g. "insist" ↔ "on paying", "look forward" ↔ "to meeting you").
- "sentence_halves": Realistic sentence starter ↔ natural grammatical ending applying "${topic.focus}".`
    : `Vary the pair style appropriately for the topic:
- "en_es": English word/phrase ↔ Spanish translation (great for vocabulary and starters).
- "grammar": Base/pronoun/cue ↔ target form (e.g. "I" ↔ "am", "go (past)" ↔ "went").
- "sentence_halves": Logical sentence starter ↔ natural ending applying "${topic.focus}".`
}

REQUIREMENTS:
- "prompt": ${
    band === "kids"
      ? `Clear short instruction in Spanish (e.g. "Conectá cada palabra con su significado" or "Uní cada sujeto con su verbo").`
      : `Clear short instruction STRICTLY IN ENGLISH (e.g. "Match each sentence starter with its logical ending" or "Match each cue with the correct form").`
  }
- "pair_kind": ${band === "immersion" ? `"grammar" | "sentence_halves".` : `"en_es" | "grammar" | "sentence_halves".`}
- "pairs": Array of 4 or 5 objects with { "left": "...", "right": "...", "emoji": "optional single emoji" }. Every left and right MUST be unique within the puzzle.
- "explanation": ${
    band === "kids"
      ? "Bilingual rule summary: short English note + ' 🇪🇸 En español: ' simple explanation."
      : "Clear rule summary strictly in English."
  }
- "word": Main English keyword.
- "phonetic": IPA of the keyword.
- "spanish_translation": Brief Spanish gloss.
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
  teacherNotes?: string,
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 15).map((w) => `${w.english} (${w.spanish})`).join(", ")
  const band = getLanguagePolicy(levelId)
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)
  const notesBlock = buildTeacherNotesBlock(teacherNotes)
  const realismBlock = buildRealismAndLevelBlock(levelId, levelCode)
  const languageBlock = buildLanguagePolicyBlock(levelId)
  const wordRange =
    levelId === "pre-a1-starters"
      ? "4 to 7 words MAX"
      : band === "kids"
      ? "5 to 8 words"
      : "6 to 12 words"

  return `You are a Cambridge English author creating WORD SCRAMBLE (sentence-ordering tile) exercises for CEFR ${levelCode} (${profile.name}).

TOPIC: "${topic.title}"
FOCUS: "${topic.focus}"
${theoryBlock}${realismBlock}${languageBlock}${dedupeBlock}${notesBlock}
TASK:
Create EXACTLY ${count} distinct, realistic sentence-building puzzles testing word order and grammar for "${topic.title}".
- Each target sentence MUST have ONLY ONE natural grammatical word order (avoid optional time/frequency adverbs that can sit in multiple positions).
- Keep strictly ${wordRange} per target sentence.

REQUIREMENTS:
- "prompt": ${
    band === "kids"
      ? `Short Spanish instruction (e.g. "Ordená las palabras para armar la oración correcta").`
      : `Short instruction STRICTLY IN ENGLISH (e.g. "Put the words in the correct order to form a sentence"). NEVER write Spanish here.`
  }
- "target_sentence": Complete, realistic, properly punctuated English sentence.
- "spanish_clue": ${
    band === "immersion"
      ? `Brief English meaning/context clue (1 short phrase in English, or empty string ""). NEVER write Spanish here.`
      : `Natural Spanish translation of the target sentence so the student knows the intended meaning.`
  }
- "explanation": ${
    band === "kids"
      ? "Short English word-order rule + ' 🇪🇸 En español: ' simple explanation."
      : "Clear word-order explanation strictly in English (no Spanish)."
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
  teacherNotes?: string,
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 15).map((w) => `${w.english} (${w.spanish})`).join(", ")
  const band = getLanguagePolicy(levelId)
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)
  const notesBlock = buildTeacherNotesBlock(teacherNotes)
  const realismBlock = buildRealismAndLevelBlock(levelId, levelCode)
  const languageBlock = buildLanguagePolicyBlock(levelId)

  return `You are an English pronunciation & phonetics coach creating SPEAK-ALOUD PRONUNCIATION exercises for CEFR ${levelCode} (${profile.name}).

TOPIC: "${topic.title}"
FOCUS: "${topic.focus}"
TARGET AUDIENCE: ${profile.ageGroup}
${theoryBlock}${realismBlock}${languageBlock}${dedupeBlock}${notesBlock}
TASK:
Create EXACTLY ${count} distinct speaking & pronunciation drills (mix useful vocabulary and realistic short everyday phrases using "${topic.title}").
- "prompt": ${
    band === "kids"
      ? `Short encouraging Spanish instruction (e.g. "Escuchá y pronunciá en voz alta").`
      : `Short encouraging instruction STRICTLY IN ENGLISH (e.g. "Listen and pronounce the phrase clearly").`
  }
- "target_phrase": The English word or realistic phrase to pronounce (${profile.sentenceLength}).
- "phonetic": Clear IPA transcription of the target phrase/word.
- "spanish_meaning": Natural Spanish translation.
- "focus_sound": ${
    band === "immersion"
      ? `Key phonetic contrast or stress pattern in English (e.g. "Dental fricative /θ/ vs /t/", "Word stress on second syllable").`
      : `Key phonetic contrast or stress pattern (e.g. "Sonido /θ/ con lengua entre dientes", "Terminación -ed /t/").`
  }
- "slow_tips_es": ${
    band === "immersion"
      ? "Practical 1-sentence articulation tip STRICTLY IN ENGLISH."
      : "Practical 1-sentence articulation tip in Spanish for Spanish speakers."
  }
- "explanation": ${
    band === "kids"
      ? "Short bilingual tip reinforcing both sound and usage + ' 🇪🇸 En español: '."
      : "Concise phonetic and usage tip strictly in English."
  }
- "word": Main keyword.
- "difficulty": "easy" or "medium".

SAMPLE VOCABULARY: ${sampleWordList || "everyday useful vocabulary"}
Return ONLY a valid JSON array matching the schema.`
}

function buildCambridgeReadingPrompt(
  count: number,
  levelId: CefrLevel,
  levelCode: string,
  topic: TopicDef,
  sampleWords: Array<{ english: string; spanish: string }>,
  existingPrompts: string[] = [],
  teacherNotes?: string,
  hasImages = false,
  captureMode: CaptureMode = "digitize",
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 12).map((w) => w.english).join(", ")
  const band = getLanguagePolicy(levelId)
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)
  const notesBlock = buildTeacherNotesBlock(teacherNotes)
  const realismBlock = buildRealismAndLevelBlock(levelId, levelCode)
  const languageBlock = buildLanguagePolicyBlock(levelId)
  const explanationRule =
    band === "kids"
      ? "Short English reason + ' 🇪🇸 En español: ' explanation citing the exact clue in the text."
      : "Clear pedagogical explanation strictly in English citing the exact clue in the text."

  const artifactGuide = `ARTIFACT TYPES ("artifact_type"):
- "phone_sms": Mobile text/chat message (use "sender" e.g. "Mum" or "Nicola", "recipient" optional, "body" with the exact message).
- "email": Short email/inbox message (use "artifact_title": "New Message", "sender", "recipient", "subject" optional, "body").
- "sign_notice": Public sign, notice, timetable, or poster (use "artifact_title" e.g. "BIKES FOR HIRE", "body" with key details, "footer_note" e.g. "8 a.m. – 9 p.m. · Only €20 per day").
- "ad_blurb": Short review, leaflet, or book/film blurb (use "artifact_title", "body").
- "passage": Short reading paragraph or notice without a special frame.`

  if (hasImages && captureMode === "digitize") {
    return `You are a Cambridge English exam digitization specialist converting the attached book page image(s) into interactive digital Reading exercises for CEFR ${levelCode} (${profile.name}).
${languageBlock}${notesBlock}
CRITICAL TASK — DIGITIZE THE ORIGINAL PAGE:
- Carefully read EVERY Reading question visible in the attached image(s) (messages, emails, signs, blurbs, and their A/B/C or A/B/C/D options).
- Preserve the EXACT English wording of the stimulus text, question stem (if any, e.g. "This film is"), and answer options A/B/C/D shown in the image(s) — do NOT invent different texts or skip questions that are clearly readable.
- Determine the SINGLE best correct option ("correct_answer_index": 0 for A, 1 for B, 2 for C, 3 for D) using careful Cambridge exam reasoning.

${artifactGuide}

OUTPUT FIELDS FOR EACH EXTRACTED QUESTION:
- "part_label": e.g. "Reading Part 1" (or whatever section header appears in the image).
- "artifact_type": one of "phone_sms", "email", "sign_notice", "ad_blurb", "passage".
- "artifact_title": optional heading/label shown on the notice/email/ad.
- "sender": optional sender name (for phone_sms / email).
- "recipient": optional recipient (for phone_sms / email).
- "subject": optional email subject.
- "body": the complete reading stimulus text inside the phone/email/sign/box.
- "footer_note": optional price/hours/date footer shown on a sign or notice.
- "question_stem": optional stem right before options (e.g. "This film is" or "What must students do?").
- "prompt": concise student instruction in English (e.g. "Read the message and choose the correct answer.").
- "options": array of 3 or 4 option strings WITHOUT leading "A ", "B ", "C " letters.
- "correct_answer_index": 0-based index of the single correct option.
- "explanation": ${explanationRule}
- "word": key vocabulary word from the text.
- "phonetic": IPA of the key word.
- "spanish_translation": Brief Spanish gloss of the key word.
- "difficulty": "easy", "medium", or "hard".

Return ONLY a valid JSON array containing every extracted question.`
  }

  if (hasImages && captureMode === "similar") {
    return `You are a Cambridge English exam author creating ORIGINAL interactive Reading exercises inspired by the attached Cambridge Trainer book screenshot(s) for CEFR ${levelCode} (${profile.name}).

TOPIC CONTEXT: "${topic.title}" (${topic.focus})
${theoryBlock}${realismBlock}${languageBlock}${dedupeBlock}${notesBlock}
TASK — GENERATE ${count} ORIGINAL SIMILAR EXERCISES:
- Study the format, CEFR level, text length, visual artifact style (SMS, email, notice, blurb), and subtle distractor logic in the attached image(s).
- Create EXACTLY ${count} BRAND-NEW, realistic Cambridge Reading items (different names, places, and scenarios — never copy the exact texts in the photo) matching the same style and aligned where natural with "${topic.title}".
- Each item must have 3 distinct options (Cambridge Part 1 style) with subtle paraphrased distractors where ONLY ONE option is unambiguously true.
- "explanation": ${explanationRule}

${artifactGuide}

Return ONLY a valid JSON array of ${count} objects matching the schema.`
  }

  return `You are a Cambridge English exam author creating interactive "Cambridge Trainer - Reading" exercises for CEFR ${levelCode} (${profile.name}).

TOPIC DETAILS:
- Topic Title: "${topic.title}"
- Focus: "${topic.focus}"
- Level: CEFR ${levelCode} (${profile.name}) — ${profile.ageGroup}
${theoryBlock}${realismBlock}${languageBlock}${dedupeBlock}${notesBlock}
TASK:
Create EXACTLY ${count} authentic Cambridge Reading Part 1/2 style exercises weaving in "${topic.title}" naturally.
Vary "artifact_type" across "phone_sms", "email", "sign_notice", and "ad_blurb" so the practice feels like a real Cambridge exam booklet.
- Each item has a realistic short English text ("body") and 3 subtly paraphrased A/B/C options ("options", WITHOUT "A/B/C" prefixes) where ONLY ONE option accurately reflects the text.
- "explanation": ${explanationRule}
- Sample vocabulary: ${sampleWordList || "everyday useful vocabulary"}.

${artifactGuide}

Return ONLY a valid JSON array of ${count} objects matching the schema.`
}

function buildCambridgeWritingPrompt(
  count: number,
  levelId: CefrLevel,
  levelCode: string,
  topic: TopicDef,
  sampleWords: Array<{ english: string; spanish: string }>,
  existingPrompts: string[] = [],
  teacherNotes?: string,
  hasImages = false,
  captureMode: CaptureMode = "digitize",
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 12).map((w) => w.english).join(", ")
  const band = getLanguagePolicy(levelId)
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)
  const notesBlock = buildTeacherNotesBlock(teacherNotes)
  const realismBlock = buildRealismAndLevelBlock(levelId, levelCode)
  const languageBlock = buildLanguagePolicyBlock(levelId)
  const defaultMinWords =
    levelId === "b1-preliminary" ? 90 : levelId === "b2-first" || levelId === "c1-advanced" || levelId === "c2-proficiency" ? 140 : 45
  const defaultMaxWords =
    levelId === "b1-preliminary" ? 115 : levelId === "b2-first" || levelId === "c1-advanced" || levelId === "c2-proficiency" ? 190 : 75

  if (hasImages && captureMode === "digitize") {
    return `You are a Cambridge English exam digitization specialist converting the attached Writing book page image(s) into structured interactive Writing tasks for CEFR ${levelCode} (${profile.name}).
${languageBlock}${notesBlock}
TASK — DIGITIZE THE WRITING TASK(S) FROM THE PAGE:
- Read every Writing prompt/email/story stimulus and marginal annotations in the attached image(s).
- Preserve the EXACT stimulus wording, sender/title, word limits ("min_words"/"max_words"), and every handwritten/callout point inside "annotations" and "checklist" (${band === "kids" ? "Spanish or bilingual checklist" : "checklist STRICTLY IN ENGLISH"}).
- Write a helpful CEFR ${levelCode} "model_answer" satisfying all checklist points within the word limits.
- "explanation": ${band === "kids" ? "Short English + ' 🇪🇸 En español: ' writing tip." : "Clear Cambridge Writing tips strictly in English."}
- Set "task_kind" to one of "email", "story", "article", "essay", or "review".

Return ONLY a valid JSON array matching the schema.`
  }

  return `You are a Cambridge English exam author creating interactive "Cambridge Trainer - Writing" tasks for CEFR ${levelCode} (${profile.name}).

TOPIC DETAILS:
- Topic Title: "${topic.title}"
- Focus: "${topic.focus}"
- Level: CEFR ${levelCode} (${profile.name}) — ${profile.ageGroup}
- Recommended word range: ${defaultMinWords} to ${defaultMaxWords} words
${theoryBlock}${realismBlock}${languageBlock}${dedupeBlock}${notesBlock}
TASK:
Create EXACTLY ${count} authentic Cambridge Writing tasks (${hasImages ? "inspired by the attached book screenshot style/format, with brand-new scenarios" : "realistic email/story/article/review/essay prompts"}) that naturally invite the student to use "${topic.title}".
- "part_label": e.g. "Writing Part 1" or "Writing Part 2".
- "task_kind": one of "email", "story", "article", "essay", "review".
- "stimulus_title": short English title/subject (e.g. "Email from your English friend Sam").
- "stimulus_sender": optional sender name for emails.
- "stimulus_body": authentic English prompt or friend's email to reply to.
- "annotations": 2 to 4 concise handwritten-style marginal notes in English pointing to parts of the email (e.g. "Say which day works best", "Explain why").
- "checklist": ${
    band === "kids"
      ? "3 to 4 actionable bullet points in Spanish telling the student what to include."
      : "3 to 4 actionable bullet points STRICTLY IN ENGLISH telling the student what to include."
  }
- "min_words": integer (${defaultMinWords} recommended unless level/mode differs).
- "max_words": integer (${defaultMaxWords} recommended).
- "model_answer": realistic CEFR ${levelCode} sample answer strictly within [min_words, max_words].
- "explanation": ${
    band === "kids"
      ? `Clear tips in English + ' 🇪🇸 En español: ' on register, connectors, and target grammar ("${topic.title}").`
      : `Clear Cambridge Writing tips STRICTLY IN ENGLISH on register, connectors, and target grammar ("${topic.title}").`
  }
- Sample vocabulary: ${sampleWordList || "everyday communication"}.

Return ONLY a valid JSON array of ${count} objects matching the schema.`
}

function buildCambridgeListeningPrompt(
  count: number,
  levelId: CefrLevel,
  levelCode: string,
  topic: TopicDef,
  sampleWords: Array<{ english: string; spanish: string }>,
  existingPrompts: string[] = [],
  teacherNotes?: string,
  listening?: ListeningGenerationContext,
  hasImages = false,
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 12).map((w) => w.english).join(", ")
  const band = getLanguagePolicy(levelId)
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)
  const notesBlock = buildTeacherNotesBlock(teacherNotes)
  const realismBlock = buildRealismAndLevelBlock(levelId, levelCode)
  const languageBlock = buildLanguagePolicyBlock(levelId)

  const mediaHint = listening?.inlineAudio
    ? `ATTACHED AUDIO: Carefully listen to the attached audio recording/file. Base every comprehension question AND "transcript" strictly on what is actually spoken in the audio.`
    : listening?.transcript?.trim()
    ? `TEACHER TRANSCRIPT / AUDIO SCRIPT:\n"""\n${listening.transcript.trim()}\n"""\nBase every question strictly on this script.`
    : listening?.youtubeUrl
    ? `AUDIO SOURCE REFERENCE: YouTube audio clip (${listening.youtubeUrl}${
        typeof listening.startSec === "number" ? `, segment ${listening.startSec}s-${listening.endSec ?? "end"}s` : ""
      }). Write realistic Cambridge Listening comprehension questions fitting the topic (or extract from the attached book image if provided).`
    : `No external script was attached — generate realistic Cambridge Listening comprehension scenarios aligned with "${topic.title}" and include the complete dialogue/monologue script in "transcript".`

  return `You are a Cambridge English Listening exam author creating "Cambridge Trainer - Listening" exercises for CEFR ${levelCode} (${profile.name}).

TOPIC DETAILS:
- Topic Title: "${topic.title}"
- Focus: "${topic.focus}"
- Level: CEFR ${levelCode} (${profile.name}) — ${profile.ageGroup}
${theoryBlock}${realismBlock}${languageBlock}${dedupeBlock}${notesBlock}
${mediaHint}
${hasImages ? "BOOK IMAGE(S) ATTACHED: If Listening questions appear on the attached book page, preserve them accurately." : ""}

TASK:
Create EXACTLY ${count} Listening exercise item(s). Each Listening item represents ONE audio track with 3 to 5 comprehension sub-questions ("questions"):
- "part_label": e.g. "Listening Part 1" or "Listening Part 2".
- "prompt": clear instruction in English for the student (e.g. "Listen to the recording and answer questions 1–4.").
- "transcript": verbatim audio script or clean summary of the audio content.
- "questions": array of 3 to 5 sub-questions, each having:
  - "prompt": clear comprehension question in English.
  - "options": array of 3 plausible options (Cambridge A/B/C style WITHOUT leading letters "A ", "B ", "C ").
  - "correct_answer_index": 0, 1, or 2.
  - "explanation": ${
      band === "kids"
        ? "short clue in English + ' 🇪🇸 En español: ' citing what the speaker says."
        : "short clue STRICTLY IN ENGLISH citing what the speaker says."
    }
- "explanation": ${
    band === "kids"
      ? "overall listening tip in English + ' 🇪🇸 En español: '."
      : "overall listening strategy tip STRICTLY IN ENGLISH."
  }
- "word": key listening vocabulary word.
- Sample vocabulary: ${sampleWordList || "everyday spoken English"}.

Return ONLY a valid JSON array of ${count} object(s) matching the schema.`
}

function buildCambridgeSpeakingPrompt(
  count: number,
  levelId: CefrLevel,
  levelCode: string,
  topic: TopicDef,
  sampleWords: Array<{ english: string; spanish: string }>,
  existingPrompts: string[] = [],
  teacherNotes?: string,
  speaking?: SpeakingGenerationContext,
  hasImages = false,
  captureMode: CaptureMode = "digitize",
): string {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const sampleWordList = sampleWords.slice(0, 12).map((w) => w.english).join(", ")
  const band = getLanguagePolicy(levelId)
  const theoryBlock = buildTheoryContextBlock(topic, levelId)
  const dedupeBlock = buildAntiDuplicateBlock(existingPrompts)
  const notesBlock = buildTeacherNotesBlock(teacherNotes)
  const realismBlock = buildRealismAndLevelBlock(levelId, levelCode)
  const languageBlock = buildLanguagePolicyBlock(levelId)
  const speakingMode = speaking?.speakingMode ?? "guided_choices"

  if (speakingMode === "photo_discussion") {
    return `You are a Cambridge English Speaking Part 2 examiner preparing an interactive Photo Discussion task for CEFR ${levelCode} (${profile.name}).

TOPIC CONTEXT: "${topic.title}" (${topic.focus})
${theoryBlock}${realismBlock}${languageBlock}${dedupeBlock}${notesBlock}
${
  hasImages
    ? `ATTACHED PHOTOGRAPH / BOOK PAGE: Carefully analyze EVERYTHING visible in the attached image(s): the setting, number of people, clothing, ages, actions, objects, foreground/background details, and any "Remember" / tip boxes on the page.`
    : `NO IMAGE ATTACHED: Design ${count} vivid everyday photograph scene description(s) suitable for "${topic.title}".`
}

TASK:
Create EXACTLY ${count} Cambridge Speaking Part 2 ("photo_discussion") exercise object(s):
- "part_label": e.g. "Speaking Part 2".
- "speaking_mode": MUST be "photo_discussion".
- "prompt": clear instruction in English (e.g. "Look at the photograph. Describe who you see, where they are, and what they are doing.").
- "visual_analysis": detailed factual description of every person, object, location, clothing, and activity in the photograph (used by the live AI examiner during voice conversation).
- "remember_tips": array of 2 to 4 concise grammar/exam tips in English (like Cambridge's "Remember" box, e.g. "Use 'there is / there are' for things you see", "Use present continuous for actions").
- "starter_phrases": array of 4 to 6 helpful spoken sentence starters in English (e.g. "In the middle of the photograph, there is...", "Behind the students, there are...").
- "follow_up_questions": array of 3 to 5 engaging examiner questions about the photo + personal opinion.
- "explanation": ${
      band === "kids"
        ? "concise English + ' 🇪🇸 En español: ' tip for how to structure a 1-minute photo description."
        : "concise strategy tip STRICTLY IN ENGLISH for how to structure a 1-minute Cambridge photo description."
    }
- "word": key descriptive vocabulary word.
- "difficulty": "easy", "medium", or "hard".

Return ONLY a valid JSON array of ${count} object(s) matching the schema.`
  }

  return `You are a Cambridge English Speaking Part 1 author creating an interactive "Guided Speaking Choices" dialogue practice for CEFR ${levelCode} (${profile.name}).

TOPIC DETAILS:
- Topic Title: "${topic.title}"
- Focus: "${topic.focus}"
- Level: CEFR ${levelCode} (${profile.name}) — ${profile.ageGroup}
${theoryBlock}${realismBlock}${languageBlock}${dedupeBlock}${notesBlock}
${
  hasImages
    ? captureMode === "digitize"
      ? "ATTACHED BOOK PAGE: Extract the personal interview questions and model answers shown in the attached Speaking Part 1 page, turning each into a guided spoken turn with 1 natural answer + 2 plausible distractors."
      : "ATTACHED BOOK PAGE: Generate brand-new Speaking Part 1 dialogue turns in the exact style of the attached page."
    : ""
}

TASK:
Create EXACTLY ${count} Speaking Part 1 exercise object(s). Each exercise contains 3 to 5 sequential conversational "turns":
- "part_label": e.g. "Speaking Part 1".
- "speaking_mode": MUST be "guided_choices".
- "prompt": brief instruction in English (e.g. "Listen to the examiner's question and say the best natural response aloud.").
- "turns": array of 3 to 5 objects, each with:
  - "question": spoken examiner question in natural CEFR ${levelCode} English.
  - "options": array of 3 possible spoken replies (1 completely natural, grammatically accurate answer + 2 flawed/off-topic/tense-mismatch distractors, WITHOUT "A/B/C" letters).
  - "correct_index": 0, 1, or 2 pointing to the single best spoken answer.
  - "explanation": ${
      band === "kids"
        ? "short English + ' 🇪🇸 En español: ' explanation of why that reply fits best."
        : "concise explanation STRICTLY IN ENGLISH of why that reply fits best."
    }
- "explanation": ${
    band === "kids"
      ? "overall Speaking Part 1 tip in English + ' 🇪🇸 En español: '."
      : "overall Speaking Part 1 strategy tip STRICTLY IN ENGLISH."
  }
- "word": key conversational phrase/word.
- Sample vocabulary: ${sampleWordList || "personal questions and everyday routines"}.

Return ONLY a valid JSON array of ${count} object(s) matching the schema.`
}

function getMultipleChoiceSchema(band: LanguageBand) {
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
          description:
            band === "kids"
              ? "MANDATORY BILINGUAL: English explanation + ' 🇪🇸 En español: ' + Spanish reason."
              : "Clear pedagogical grammatical explanation strictly in English.",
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

function getCambridgeReadingSchema() {
  return {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        part_label: { type: "STRING" },
        artifact_type: { type: "STRING" },
        artifact_title: { type: "STRING" },
        sender: { type: "STRING" },
        recipient: { type: "STRING" },
        subject: { type: "STRING" },
        body: { type: "STRING" },
        footer_note: { type: "STRING" },
        question_stem: { type: "STRING" },
        prompt: { type: "STRING" },
        options: { type: "ARRAY", items: { type: "STRING" } },
        correct_answer_index: { type: "INTEGER" },
        explanation: { type: "STRING" },
        word: { type: "STRING" },
        phonetic: { type: "STRING" },
        spanish_translation: { type: "STRING" },
        difficulty: { type: "STRING" },
      },
      required: [
        "artifact_type",
        "body",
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

function getCambridgeWritingSchema() {
  return {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        part_label: { type: "STRING" },
        task_kind: { type: "STRING" },
        stimulus_title: { type: "STRING" },
        stimulus_sender: { type: "STRING" },
        stimulus_body: { type: "STRING" },
        annotations: { type: "ARRAY", items: { type: "STRING" } },
        checklist: { type: "ARRAY", items: { type: "STRING" } },
        min_words: { type: "INTEGER" },
        max_words: { type: "INTEGER" },
        model_answer: { type: "STRING" },
        prompt: { type: "STRING" },
        explanation: { type: "STRING" },
        word: { type: "STRING" },
        difficulty: { type: "STRING" },
      },
      required: [
        "task_kind",
        "stimulus_body",
        "checklist",
        "min_words",
        "max_words",
        "model_answer",
        "prompt",
        "explanation",
        "difficulty",
      ],
    },
  } as const
}

function getCambridgeListeningSchema() {
  return {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        part_label: { type: "STRING" },
        prompt: { type: "STRING" },
        transcript: { type: "STRING" },
        questions: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              prompt: { type: "STRING" },
              options: { type: "ARRAY", items: { type: "STRING" } },
              correct_answer_index: { type: "INTEGER" },
              explanation: { type: "STRING" },
            },
            required: ["prompt", "options", "correct_answer_index"],
          },
        },
        explanation: { type: "STRING" },
        word: { type: "STRING" },
        difficulty: { type: "STRING" },
      },
      required: ["prompt", "questions", "explanation", "difficulty"],
    },
  } as const
}

function getCambridgeSpeakingSchema() {
  return {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        part_label: { type: "STRING" },
        speaking_mode: { type: "STRING" },
        prompt: { type: "STRING" },
        visual_analysis: { type: "STRING" },
        remember_tips: { type: "ARRAY", items: { type: "STRING" } },
        starter_phrases: { type: "ARRAY", items: { type: "STRING" } },
        follow_up_questions: { type: "ARRAY", items: { type: "STRING" } },
        turns: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              question: { type: "STRING" },
              options: { type: "ARRAY", items: { type: "STRING" } },
              correct_index: { type: "INTEGER" },
              explanation: { type: "STRING" },
            },
            required: ["question", "options", "correct_index"],
          },
        },
        explanation: { type: "STRING" },
        word: { type: "STRING" },
        difficulty: { type: "STRING" },
      },
      required: ["speaking_mode", "prompt", "explanation", "difficulty"],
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
    inlineImages?: InlineImageInput[]
    inlineAudio?: InlineAudioInput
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

  // Gemini Helium / Gemini 4 models use thinkingLevel (LOW/MEDIUM/HIGH/XHIGH), never thinkingBudget
  if (model === "gemini-helium" || model.startsWith("gemini-4-")) {
    generationConfig.thinkingConfig = {
      thinkingLevel: options?.thinkingLevel ?? "LOW",
    }
  }

  const userParts: Array<Record<string, unknown>> = []
  if (options?.inlineImages && options.inlineImages.length > 0) {
    for (const img of options.inlineImages) {
      userParts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: img.data,
        },
      })
    }
  }
  if (options?.inlineAudio?.data && options?.inlineAudio?.mimeType) {
    userParts.push({
      inlineData: {
        mimeType: options.inlineAudio.mimeType,
        data: options.inlineAudio.data,
      },
    })
  }
  userParts.push({ text: prompt })

  try {
    const response = await fetch(`${API_BASE}/models/${model}:generateContent`, {
      method: "POST",
      headers: {
        "x-goog-api-key": key,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: userParts }],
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
  opts?: { hasMedia?: boolean },
): Promise<{ result: T; modelUsed: string }> {
  let lastError: unknown
  const deadlineAt = Date.now() + 55_000

  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i]
    const isLastModel = i === modelsToTry.length - 1
    const remainingBudget = Math.max(8_000, deadlineAt - Date.now())
    const preferredTimeout = isLastModel
      ? 28_000
      : opts?.hasMedia
      ? 24_000
      : model === "gemini-helium" || model.startsWith("gemini-4-") || model === "gemini-3.8-flash"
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

function countSentenceWords(text: string): number {
  return text
    .replace(/_{2,}/g, "word")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length
}

function validateMultipleChoiceExercises(raw: unknown, levelId?: CefrLevel): GeneratedExerciseItem[] {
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

  if (levelId && results.length > 0) {
    const mcCap =
      levelId === "pre-a1-starters"
        ? 9
        : levelId === "a1-movers"
        ? 12
        : levelId === "a2-flyers" || levelId === "a2-key"
        ? 16
        : 0
    if (mcCap > 0) {
      const shortItems = results.filter((r) => countSentenceWords(r.prompt) <= mcCap)
      if (shortItems.length > 0) return shortItems
    }
  }

  return results
}

function validateOpenExercises(raw: unknown, levelId?: CefrLevel): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const band = levelId ? getLanguagePolicy(levelId) : "kids"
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
          : band === "kids"
          ? "Respeta la estructura gramatical del tema."
          : "Follow the target grammar structure.",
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

function validateMatchPairsExercises(raw: unknown, levelId?: CefrLevel): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const band = levelId ? getLanguagePolicy(levelId) : "kids"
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
          : band === "kids"
          ? "Conectá cada elemento con su pareja correcta."
          : "Match each item with its correct pair.",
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

function validateWordScrambleExercises(raw: unknown, levelId?: CefrLevel): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const band = levelId ? getLanguagePolicy(levelId) : "kids"
  const collected: Array<{ item: GeneratedExerciseItem; tokenCount: number }> = []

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
        : band === "kids"
        ? "Ordená las palabras para armar la oración correcta"
        : "Put the words in the correct order to form a sentence."

    collected.push({
      tokenCount: rawTokens.length,
      item: {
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
            : band === "kids"
            ? `Oración correcta: "${targetSentence}"`
            : `Correct sentence: "${targetSentence}"`,
        word: typeof item.word === "string" && item.word.trim() ? item.word.trim() : rawTokens[0] ?? "",
        phonetic: typeof item.phonetic === "string" ? item.phonetic.trim() : "",
        spanish_translation: band === "immersion" ? "" : spanishClue,
        difficulty:
          item.difficulty === "hard" ? "hard" : item.difficulty === "medium" ? "medium" : "easy",
      },
    })
  }

  if (levelId && collected.length > 0) {
    const tokenCap =
      levelId === "pre-a1-starters"
        ? 8
        : levelId === "a1-movers"
        ? 10
        : levelId === "a2-flyers" || levelId === "a2-key"
        ? 13
        : 0
    if (tokenCap > 0) {
      const shortItems = collected.filter((c) => c.tokenCount <= tokenCap).map((c) => c.item)
      if (shortItems.length > 0) return shortItems
    }
  }

  return collected.map((c) => c.item)
}

function validatePronunciationExercises(raw: unknown, levelId?: CefrLevel): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const band = levelId ? getLanguagePolicy(levelId) : "kids"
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
        : band === "kids"
        ? `Escuchá y pronunciá: "${targetPhrase}"`
        : `Listen and pronounce: "${targetPhrase}"`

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
          : slowTipsEs ||
            (band === "kids"
              ? `Pronunciá "${targetPhrase}" prestando atención a ${focusSound || "la entonación"}.`
              : `Pronounce "${targetPhrase}" focusing on ${focusSound || "clear stress and intonation"}.`),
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

function validateCambridgeReadingExercises(raw: unknown): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const results: GeneratedExerciseItem[] = []

  for (const item of raw) {
    if (!item || typeof item.body !== "string" || !item.body.trim()) continue
    if (!Array.isArray(item.options) || item.options.length < 3 || item.options.length > 4) continue
    const cleanOptions = item.options
      .map((opt: unknown) => String(opt ?? "").replace(/^[A-D]\s*[).:-]\s+/i, "").trim())
      .filter(Boolean)
    if (cleanOptions.length < 3) continue
    const idx =
      typeof item.correct_answer_index === "number" &&
      item.correct_answer_index >= 0 &&
      item.correct_answer_index < cleanOptions.length
        ? item.correct_answer_index
        : 0

    const rawArt = typeof item.artifact_type === "string" ? item.artifact_type.trim() : ""
    const artifactType: CambridgeReadingArtifactType =
      rawArt === "phone_sms" ||
      rawArt === "email" ||
      rawArt === "sign_notice" ||
      rawArt === "ad_blurb" ||
      rawArt === "passage"
        ? rawArt
        : "passage"

    const bodyText = item.body.trim()
    const payload: CambridgeReadingPayload = {
      partLabel:
        typeof item.part_label === "string" && item.part_label.trim()
          ? item.part_label.trim()
          : "Cambridge Trainer · Reading",
      artifactType,
      artifactTitle:
        typeof item.artifact_title === "string" && item.artifact_title.trim()
          ? item.artifact_title.trim()
          : undefined,
      sender: typeof item.sender === "string" && item.sender.trim() ? item.sender.trim() : undefined,
      recipient:
        typeof item.recipient === "string" && item.recipient.trim() ? item.recipient.trim() : undefined,
      subject: typeof item.subject === "string" && item.subject.trim() ? item.subject.trim() : undefined,
      body: bodyText,
      footerNote:
        typeof item.footer_note === "string" && item.footer_note.trim() ? item.footer_note.trim() : undefined,
      questionStem:
        typeof item.question_stem === "string" && item.question_stem.trim()
          ? item.question_stem.trim()
          : undefined,
    }

    const promptText =
      typeof item.prompt === "string" && item.prompt.trim()
        ? item.prompt.trim()
        : payload.questionStem || bodyText.slice(0, 110)

    results.push({
      exercise_type: "cambridge_reading",
      prompt: promptText,
      options: cleanOptions,
      correct_answer_index: idx,
      expected_answer: cleanOptions[idx] ?? "",
      payload,
      explanation:
        typeof item.explanation === "string" && item.explanation.trim()
          ? item.explanation.trim()
          : "Choose the option that accurately matches the meaning of the text.",
      word: typeof item.word === "string" && item.word.trim() ? item.word.trim() : "",
      phonetic: typeof item.phonetic === "string" ? item.phonetic.trim() : "",
      spanish_translation:
        typeof item.spanish_translation === "string" ? item.spanish_translation.trim() : "",
      difficulty:
        item.difficulty === "hard" ? "hard" : item.difficulty === "medium" ? "medium" : "easy",
    })
  }

  return results
}

function validateCambridgeWritingExercises(raw: unknown): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const results: GeneratedExerciseItem[] = []

  for (const item of raw) {
    if (!item || typeof item.stimulus_body !== "string" || !item.stimulus_body.trim()) continue
    const rawKind = typeof item.task_kind === "string" ? item.task_kind.trim().toLowerCase() : ""
    const taskKind: CambridgeWritingPayload["taskKind"] =
      rawKind === "email" ||
      rawKind === "story" ||
      rawKind === "article" ||
      rawKind === "essay" ||
      rawKind === "review"
        ? rawKind
        : "email"

    const annotations = Array.isArray(item.annotations)
      ? item.annotations.map((a: unknown) => String(a ?? "").trim()).filter(Boolean).slice(0, 6)
      : undefined
    const checklist = Array.isArray(item.checklist)
      ? item.checklist.map((c: unknown) => String(c ?? "").trim()).filter(Boolean).slice(0, 8)
      : []
    const cleanChecklist = checklist.length > 0 ? checklist : ["Responder todos los puntos de la consigna."]
    const minWords =
      typeof item.min_words === "number" && Number.isFinite(item.min_words)
        ? Math.min(400, Math.max(25, Math.round(item.min_words)))
        : 80
    const maxWords =
      typeof item.max_words === "number" && Number.isFinite(item.max_words)
        ? Math.min(600, Math.max(minWords + 15, Math.round(item.max_words)))
        : Math.max(minWords + 25, 115)

    const payload: CambridgeWritingPayload = {
      partLabel:
        typeof item.part_label === "string" && item.part_label.trim()
          ? item.part_label.trim()
          : "Cambridge Trainer · Writing",
      taskKind,
      stimulusTitle:
        typeof item.stimulus_title === "string" && item.stimulus_title.trim()
          ? item.stimulus_title.trim()
          : undefined,
      stimulusSender:
        typeof item.stimulus_sender === "string" && item.stimulus_sender.trim()
          ? item.stimulus_sender.trim()
          : undefined,
      stimulusBody: item.stimulus_body.trim(),
      annotations: annotations && annotations.length > 0 ? annotations : undefined,
      checklist: cleanChecklist,
      minWords,
      maxWords,
      modelAnswer:
        typeof item.model_answer === "string" && item.model_answer.trim()
          ? item.model_answer.trim()
          : undefined,
    }

    const promptText =
      typeof item.prompt === "string" && item.prompt.trim()
        ? item.prompt.trim()
        : `Write your ${taskKind} (${minWords}-${maxWords} words).`

    results.push({
      exercise_type: "cambridge_writing",
      prompt: promptText,
      options: [],
      correct_answer_index: 0,
      expected_answer: payload.modelAnswer ?? `${taskKind} (${minWords}-${maxWords} words)`,
      payload,
      explanation:
        typeof item.explanation === "string" && item.explanation.trim()
          ? item.explanation.trim()
          : "Cubrí todos los puntos de la consigna respetando el registro y el rango de palabras.",
      word: typeof item.word === "string" && item.word.trim() ? item.word.trim() : taskKind,
      phonetic: "",
      spanish_translation: "",
      difficulty:
        item.difficulty === "hard" ? "hard" : item.difficulty === "easy" ? "easy" : "medium",
    })
  }

  return results
}

function validateCambridgeListeningExercises(
  raw: unknown,
  listening?: ListeningGenerationContext,
): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const results: GeneratedExerciseItem[] = []

  const youtubeVideoId =
    listening?.youtubeVideoId ||
    (listening?.youtubeUrl ? extractYoutubeVideoId(listening.youtubeUrl) ?? undefined : undefined)

  for (const item of raw) {
    if (!item || !Array.isArray(item.questions)) continue
    const questions: CambridgeListeningQuestion[] = []
    item.questions.forEach((q: Record<string, unknown>, qIdx: number) => {
      if (!q || typeof q.prompt !== "string" || !q.prompt.trim()) return
      const options = Array.isArray(q.options)
        ? q.options
            .map((opt) => String(opt ?? "").replace(/^[A-D]\s*[).:-]\s+/i, "").trim())
            .filter(Boolean)
        : []
      if (options.length < 2) return
      const idx =
        typeof q.correct_answer_index === "number" &&
        q.correct_answer_index >= 0 &&
        q.correct_answer_index < options.length
          ? q.correct_answer_index
          : 0
      questions.push({
        id: `q_${qIdx + 1}`,
        prompt: q.prompt.trim(),
        options: options.slice(0, 4),
        correctAnswerIndex: idx,
        expectedAnswer: options[idx],
        explanation:
          typeof q.explanation === "string" && q.explanation.trim() ? q.explanation.trim() : undefined,
      })
    })

    if (questions.length === 0) continue
    const transcript =
      listening?.transcript?.trim() ||
      (typeof item.transcript === "string" && item.transcript.trim() ? item.transcript.trim() : undefined)

    const payload: CambridgeListeningPayload = {
      partLabel:
        typeof item.part_label === "string" && item.part_label.trim()
          ? item.part_label.trim()
          : "Cambridge Trainer · Listening",
      audioSource: listening?.audioSource ?? "upload",
      audioUrl: listening?.audioUrl,
      youtubeUrl: listening?.youtubeUrl,
      youtubeVideoId,
      startSec: listening?.startSec,
      endSec: listening?.endSec,
      maxPlays: typeof listening?.maxPlays === "number" ? listening.maxPlays : 2,
      transcript,
      questions,
    }

    results.push({
      exercise_type: "cambridge_listening",
      prompt:
        typeof item.prompt === "string" && item.prompt.trim()
          ? item.prompt.trim()
          : "Listen carefully to the audio and answer the questions.",
      options: [],
      correct_answer_index: 0,
      expected_answer: `${questions.length} preguntas de comprensión auditiva`,
      payload,
      explanation:
        typeof item.explanation === "string" && item.explanation.trim()
          ? item.explanation.trim()
          : "Escuchá primero la idea general y en la segunda reproducción verificá detalles clave.",
      word: typeof item.word === "string" && item.word.trim() ? item.word.trim() : "",
      phonetic: "",
      spanish_translation: "",
      difficulty:
        item.difficulty === "hard" ? "hard" : item.difficulty === "easy" ? "easy" : "medium",
    })
  }

  return results
}

function validateCambridgeSpeakingExercises(
  raw: unknown,
  speaking?: SpeakingGenerationContext,
): GeneratedExerciseItem[] {
  if (!Array.isArray(raw)) throw new Error("Gemini response is not a JSON array")
  const results: GeneratedExerciseItem[] = []

  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const mode: CambridgeSpeakingPayload["speakingMode"] =
      speaking?.speakingMode === "photo_discussion" || item.speaking_mode === "photo_discussion"
        ? "photo_discussion"
        : "guided_choices"

    if (mode === "photo_discussion") {
      const visualAnalysis =
        typeof item.visual_analysis === "string" && item.visual_analysis.trim()
          ? item.visual_analysis.trim()
          : ""
      const followUpQuestions = Array.isArray(item.follow_up_questions)
        ? item.follow_up_questions.map((q: unknown) => String(q ?? "").trim()).filter(Boolean)
        : []
      if (!visualAnalysis && followUpQuestions.length === 0) continue

      const parsedRemember = Array.isArray(item.remember_tips)
        ? item.remember_tips.map((t: unknown) => String(t ?? "").trim()).filter(Boolean).slice(0, 6)
        : []
      const parsedStarters = Array.isArray(item.starter_phrases)
        ? item.starter_phrases.map((s: unknown) => String(s ?? "").trim()).filter(Boolean).slice(0, 8)
        : []
      const parsedFollowUps = followUpQuestions.slice(0, 6)

      const payload: CambridgeSpeakingPayload = {
        partLabel:
          typeof item.part_label === "string" && item.part_label.trim()
            ? item.part_label.trim()
            : "Speaking Part 2",
        speakingMode: "photo_discussion",
        imageUrl: speaking?.imageUrl,
        visualAnalysis: visualAnalysis || "Everyday photograph scene for interactive description.",
        rememberTips:
          parsedRemember.length > 0
            ? parsedRemember
            : [
                "Use 'there is / there are' to describe places and objects.",
                "Use the present continuous to describe what people are doing and wearing.",
              ],
        starterPhrases:
          parsedStarters.length > 0
            ? parsedStarters
            : [
                "The photograph shows...",
                "In the middle of the photograph, there is...",
                "In the background, there are...",
                "The people are wearing...",
              ],
        followUpQuestions:
          parsedFollowUps.length > 0
            ? parsedFollowUps
            : [
                "Where are the people in the photograph?",
                "What are they doing and wearing?",
                "Would you enjoy being in a place like this? Why?",
              ],
      }

      results.push({
        exercise_type: "cambridge_speaking",
        prompt:
          typeof item.prompt === "string" && item.prompt.trim()
            ? item.prompt.trim()
            : "Look at the photograph and describe what you can see.",
        options: [],
        correct_answer_index: 0,
        expected_answer: `Speaking Part 2: ${payload.visualAnalysis?.slice(0, 90) ?? "Photo discussion"}`,
        payload,
        explanation:
          typeof item.explanation === "string" && item.explanation.trim()
            ? item.explanation.trim()
            : "Describí primero el lugar general con 'there is/are' y luego lo que están haciendo las personas en presente continuo.",
        word: typeof item.word === "string" && item.word.trim() ? item.word.trim() : "",
        phonetic: "",
        spanish_translation: "",
        difficulty:
          item.difficulty === "hard" ? "hard" : item.difficulty === "easy" ? "easy" : "medium",
      })
      continue
    }

    const rawTurns = Array.isArray(item.turns) ? item.turns : []
    const turns: CambridgeSpeakingTurn[] = []
    rawTurns.forEach((t: Record<string, unknown>, tIdx: number) => {
      if (!t || typeof t.question !== "string" || !t.question.trim()) return
      const options = Array.isArray(t.options)
        ? t.options
            .map((o) => String(o ?? "").replace(/^[A-D]\s*[).:-]\s+/i, "").trim())
            .filter(Boolean)
            .slice(0, 4)
        : []
      if (options.length < 2) return
      const correctIndex =
        typeof t.correct_index === "number" && t.correct_index >= 0 && t.correct_index < options.length
          ? t.correct_index
          : 0
      turns.push({
        id: `turn_${tIdx + 1}`,
        question: t.question.trim(),
        options,
        correctIndex,
        explanation:
          typeof t.explanation === "string" && t.explanation.trim() ? t.explanation.trim() : undefined,
      })
    })
    if (turns.length === 0) continue

    const payload: CambridgeSpeakingPayload = {
      partLabel:
        typeof item.part_label === "string" && item.part_label.trim()
          ? item.part_label.trim()
          : "Speaking Part 1",
      speakingMode: "guided_choices",
      turns,
    }

    results.push({
      exercise_type: "cambridge_speaking",
      prompt:
        typeof item.prompt === "string" && item.prompt.trim()
          ? item.prompt.trim()
          : "Listen to the examiner and say the best natural response aloud.",
      options: [],
      correct_answer_index: 0,
      expected_answer: `${turns.length} turnos de Speaking guiado`,
      payload,
      explanation:
        typeof item.explanation === "string" && item.explanation.trim()
          ? item.explanation.trim()
          : "Respondé siempre con oraciones completas en inglés.",
      word: typeof item.word === "string" && item.word.trim() ? item.word.trim() : "",
      phonetic: "",
      spanish_translation: "",
      difficulty:
        item.difficulty === "hard" ? "hard" : item.difficulty === "easy" ? "easy" : "medium",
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
  teacherNotes?: string
  inlineImages?: InlineImageInput[]
  captureMode?: CaptureMode
  listening?: ListeningGenerationContext
  speaking?: SpeakingGenerationContext
}): Promise<{ items: GeneratedExerciseItem[]; modelUsed: string }> {
  const {
    kind,
    count,
    levelId,
    levelCode,
    topic,
    sampleWords,
    modelsToTry,
    existingPrompts,
    teacherNotes,
    inlineImages,
    captureMode,
    listening,
    speaking,
  } = params
  const band = getLanguagePolicy(levelId)

  let prompt: string
  let schema: unknown
  let validator: (raw: unknown) => GeneratedExerciseItem[]
  let temperature = 0.5

  switch (kind) {
    case "open_response":
      prompt = buildOpenResponsePrompt(
        count,
        levelId,
        levelCode,
        topic,
        sampleWords,
        existingPrompts,
        teacherNotes,
      )
      schema = getOpenResponseSchema()
      validator = (raw) => validateOpenExercises(raw, levelId)
      temperature = 0.55
      break
    case "flashcard":
      prompt = buildFlashcardPrompt(
        count,
        levelId,
        levelCode,
        topic,
        sampleWords,
        existingPrompts,
        teacherNotes,
      )
      schema = getFlashcardSchema()
      validator = validateFlashcardExercises
      break
    case "match_pairs":
      prompt = buildMatchPairsPrompt(
        count,
        levelId,
        levelCode,
        topic,
        sampleWords,
        existingPrompts,
        teacherNotes,
      )
      schema = getMatchPairsSchema()
      validator = (raw) => validateMatchPairsExercises(raw, levelId)
      break
    case "word_scramble":
      prompt = buildWordScramblePrompt(
        count,
        levelId,
        levelCode,
        topic,
        sampleWords,
        existingPrompts,
        teacherNotes,
      )
      schema = getWordScrambleSchema()
      validator = (raw) => validateWordScrambleExercises(raw, levelId)
      break
    case "pronunciation":
      prompt = buildPronunciationPrompt(
        count,
        levelId,
        levelCode,
        topic,
        sampleWords,
        existingPrompts,
        teacherNotes,
      )
      schema = getPronunciationSchema()
      validator = (raw) => validatePronunciationExercises(raw, levelId)
      break
    case "cambridge_reading":
      prompt = buildCambridgeReadingPrompt(
        count,
        levelId,
        levelCode,
        topic,
        sampleWords,
        existingPrompts,
        teacherNotes,
        Boolean(inlineImages && inlineImages.length > 0),
        captureMode ?? "digitize",
      )
      schema = getCambridgeReadingSchema()
      validator = validateCambridgeReadingExercises
      temperature = inlineImages && inlineImages.length > 0 && (captureMode ?? "digitize") === "digitize" ? 0.2 : 0.45
      break
    case "cambridge_writing":
      prompt = buildCambridgeWritingPrompt(
        count,
        levelId,
        levelCode,
        topic,
        sampleWords,
        existingPrompts,
        teacherNotes,
        Boolean(inlineImages && inlineImages.length > 0),
        captureMode ?? "digitize",
      )
      schema = getCambridgeWritingSchema()
      validator = validateCambridgeWritingExercises
      temperature = inlineImages && inlineImages.length > 0 && (captureMode ?? "digitize") === "digitize" ? 0.25 : 0.5
      break
    case "cambridge_listening":
      prompt = buildCambridgeListeningPrompt(
        count,
        levelId,
        levelCode,
        topic,
        sampleWords,
        existingPrompts,
        teacherNotes,
        listening,
        Boolean(inlineImages && inlineImages.length > 0),
      )
      schema = getCambridgeListeningSchema()
      validator = (raw) => validateCambridgeListeningExercises(raw, listening)
      temperature = listening?.inlineAudio ? 0.25 : 0.4
      break
    case "cambridge_speaking":
      prompt = buildCambridgeSpeakingPrompt(
        count,
        levelId,
        levelCode,
        topic,
        sampleWords,
        existingPrompts,
        teacherNotes,
        speaking,
        Boolean(inlineImages && inlineImages.length > 0),
        captureMode ?? "digitize",
      )
      schema = getCambridgeSpeakingSchema()
      validator = (raw) => validateCambridgeSpeakingExercises(raw, speaking)
      temperature = speaking?.speakingMode === "photo_discussion" ? 0.35 : 0.45
      break
    default:
      prompt = buildMultipleChoicePrompt(
        count,
        levelId,
        levelCode,
        topic,
        sampleWords,
        existingPrompts,
        teacherNotes,
      )
      schema = getMultipleChoiceSchema(band)
      validator = (raw) => validateMultipleChoiceExercises(raw, levelId)
      break
  }

  const { result, modelUsed } = await callWithFallback(modelsToTry, async (model, { timeoutMs }) => {
    const raw = await callGemini(prompt, model, {
      schema,
      temperature,
      thinkingLevel: "LOW",
      timeoutMs,
      inlineImages:
        kind === "cambridge_reading" ||
        kind === "cambridge_writing" ||
        kind === "cambridge_listening" ||
        kind === "cambridge_speaking"
          ? inlineImages
          : undefined,
      inlineAudio: kind === "cambridge_listening" ? listening?.inlineAudio : undefined,
    })
    const parsed = validator(raw)
    if (parsed.length === 0) {
      throw new Error("Generated exercises failed validation")
    }
    return parsed
  }, { hasMedia: Boolean((inlineImages && inlineImages.length > 0) || listening?.inlineAudio) })

  return { items: result, modelUsed }
}

function getExerciseDedupeKey(item: GeneratedExerciseItem): string {
  const payload = item.payload as Record<string, unknown> | undefined
  switch (item.exercise_type) {
    case "word_scramble": {
      const sentence =
        (typeof payload?.targetSentence === "string" && payload.targetSentence) ||
        item.expected_answer ||
        item.prompt
      return normalizePromptKey(sentence)
    }
    case "pronunciation": {
      const phrase =
        (typeof payload?.targetPhrase === "string" && payload.targetPhrase) ||
        item.expected_answer ||
        item.prompt
      return normalizePromptKey(phrase)
    }
    case "flashcard": {
      const front =
        (typeof payload?.front === "string" && payload.front) ||
        item.expected_answer ||
        item.prompt
      return normalizePromptKey(front)
    }
    case "match_pairs":
      return normalizePromptKey(item.expected_answer || item.prompt)
    case "cambridge_reading": {
      const body = (typeof payload?.body === "string" && payload.body) || item.prompt
      return normalizePromptKey(body)
    }
    case "cambridge_writing": {
      const stimulusBody =
        (typeof payload?.stimulusBody === "string" && payload.stimulusBody) || item.prompt
      return normalizePromptKey(stimulusBody)
    }
    case "cambridge_listening": {
      const transcript = typeof payload?.transcript === "string" ? payload.transcript : ""
      const firstQ =
        Array.isArray(payload?.questions) &&
        payload.questions[0] &&
        typeof (payload.questions[0] as Record<string, unknown>).prompt === "string"
          ? String((payload.questions[0] as Record<string, unknown>).prompt)
          : ""
      return normalizePromptKey(transcript || firstQ || item.prompt)
    }
    case "cambridge_speaking": {
      if (payload?.speakingMode === "photo_discussion") {
        const visual = typeof payload.visualAnalysis === "string" ? payload.visualAnalysis.slice(0, 120) : ""
        const firstFollowUp =
          Array.isArray(payload.followUpQuestions) && typeof payload.followUpQuestions[0] === "string"
            ? payload.followUpQuestions[0]
            : ""
        return normalizePromptKey(`${item.prompt} :: ${visual} :: ${firstFollowUp}`)
      }
      const firstTurn =
        Array.isArray(payload?.turns) &&
        payload.turns[0] &&
        typeof (payload.turns[0] as Record<string, unknown>).question === "string"
          ? String((payload.turns[0] as Record<string, unknown>).question)
          : ""
      return normalizePromptKey(firstTurn || item.prompt)
    }
    default:
      return normalizePromptKey(item.prompt)
  }
}

function dedupeExercisesByPrompt(
  items: GeneratedExerciseItem[],
  existingPrompts: string[] = [],
): GeneratedExerciseItem[] {
  const seen = new Set<string>(existingPrompts.map(normalizePromptKey).filter(Boolean))
  const out: GeneratedExerciseItem[] = []
  for (const item of items) {
    const key = getExerciseDedupeKey(item)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

/**
 * Generates calibrated CEFR exercises across formats with theory grounding,
 * teacher observations, multimodal vision support, anti-duplicate filtering,
 * and Decision-1 QA auditing with automatic over-generation buffer + top-up.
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
    teacherNotes?: string
    exerciseTheme?: string
    inlineImages?: InlineImageInput[]
    captureMode?: CaptureMode
    listening?: ListeningGenerationContext
    speaking?: SpeakingGenerationContext
    exactCount?: boolean
  },
): Promise<ExerciseGenerationResult> {
  const mode = options?.mode ?? "multiple_choice"
  const inlineImages = options?.inlineImages ?? []
  const captureMode: CaptureMode = options?.captureMode ?? "digitize"
  const listening = options?.listening
  const speaking = options?.speaking
  const isDigitizeImages =
    (mode === "cambridge_reading" || mode === "cambridge_writing") &&
    inlineImages.length > 0 &&
    captureMode === "digitize"
  const tier =
    options?.tier ??
    (mode === "multiple_choice" && inlineImages.length === 0 ? "lightweight" : "heavy")
  const runQa = options?.runQa ?? true
  const exactCount = options?.exactCount ?? !isDigitizeImages
  const existingPrompts = options?.existingPrompts ?? []
  const teacherNotes = composeTeacherDirectives(
    options?.teacherNotes,
    options?.exerciseTheme,
    topic.title,
    levelCode,
  )
  const modelsToTry = resolveModelChain(tier)

  const bufferExtra =
    runQa && exactCount && !isDigitizeImages
      ? Math.min(4, Math.max(1, Math.ceil(count * 0.25)))
      : 0
  const requestCount = Math.min(24, count + bufferExtra)

  async function runSettledBatches(
    batches: Array<{ kind: ExerciseType; count: number }>,
    extraExisting: string[],
  ): Promise<{ items: GeneratedExerciseItem[]; modelUsed: string }> {
    const mergedExisting = [...existingPrompts, ...extraExisting]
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
            existingPrompts: mergedExisting,
            teacherNotes,
            inlineImages,
            captureMode,
            listening,
            speaking,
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
        mergedExisting,
      ),
      modelUsed: fulfilled[0].value.modelUsed,
    }
  }

  async function produceRaw(targetCount: number, extraExisting: string[]) {
    if (mode === "interactive_mix" && targetCount >= 3) {
      const isPhonetics =
        topic.slug.toLowerCase().includes("phonetics") ||
        topic.slug.toLowerCase().includes("pronunciation")
      const mcCount = Math.max(1, Math.round(targetCount * 0.35))
      const matchCount = Math.max(1, Math.round(targetCount * 0.25))
      const scrambleCount = Math.max(1, Math.round(targetCount * 0.25))
      const extraCount = Math.max(1, targetCount - mcCount - matchCount - scrambleCount)
      const extraKind: ExerciseType = isPhonetics ? "pronunciation" : "open_response"

      return runSettledBatches(
        [
          { kind: "multiple_choice", count: mcCount },
          { kind: "match_pairs", count: matchCount },
          { kind: "word_scramble", count: scrambleCount },
          { kind: extraKind, count: extraCount },
        ],
        extraExisting,
      )
    }

    if (mode === "mixed" && targetCount >= 2) {
      const openCount = Math.ceil(targetCount / 2)
      const mcCount = targetCount - openCount
      return runSettledBatches(
        [
          { kind: "open_response", count: openCount },
          { kind: "multiple_choice", count: mcCount },
        ],
        extraExisting,
      )
    }

    const kind: ExerciseType =
      mode === "open_response" ||
      mode === "flashcard" ||
      mode === "match_pairs" ||
      mode === "word_scramble" ||
      mode === "pronunciation" ||
      mode === "cambridge_reading" ||
      mode === "cambridge_listening" ||
      mode === "cambridge_speaking" ||
      mode === "cambridge_writing"
        ? mode
        : "multiple_choice"

    if (targetCount > 10 && !isDigitizeImages) {
      const firstHalf = Math.ceil(targetCount / 2)
      const secondHalf = targetCount - firstHalf
      return runSettledBatches(
        [
          { kind, count: firstHalf },
          { kind, count: secondHalf },
        ],
        extraExisting,
      )
    }

    const batch = await generateSingleBatch({
      kind,
      count: targetCount,
      levelId,
      levelCode,
      topic,
      sampleWords,
      modelsToTry,
      existingPrompts: [...existingPrompts, ...extraExisting],
      teacherNotes,
      inlineImages,
      captureMode,
      listening,
      speaking,
    })
    return {
      items: dedupeExercisesByPrompt(batch.items, [...existingPrompts, ...extraExisting]),
      modelUsed: batch.modelUsed,
    }
  }

  const primary = await produceRaw(requestCount, [])
  const rawItems = primary.items
  const modelUsed = primary.modelUsed

  if (!runQa) {
    return {
      items: isDigitizeImages ? rawItems : rawItems.slice(0, count),
      modelUsed,
      qa: {
        checked: 0,
        passed: isDigitizeImages ? rawItems.length : Math.min(rawItems.length, count),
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

  let kept = [...qa.kept]
  let totalChecked = qa.checked
  let totalPassed = qa.passed
  let totalRejected = qa.rejected
  let anySkipped = qa.skipped

  // Automatic up to 2-pass top-up if Decision-1 or content dedupe left fewer items than requested
  for (let pass = 0; pass < 2; pass++) {
    if (!exactCount || isDigitizeImages || kept.length >= count) break
    const missing = count - kept.length
    if (missing <= 0 || missing > 8) break
    try {
      const usedKeys = rawItems.map(getExerciseDedupeKey).concat(kept.map(getExerciseDedupeKey)).filter(Boolean)
      const topUp = await produceRaw(Math.min(8, missing + 2), usedKeys)
      const topUpQa = await auditGeneratedExercises(topUp.items, {
        levelCode,
        topicTitle: topic.title,
        topicFocus: topic.focus,
      })
      totalChecked += topUpQa.checked
      totalPassed += topUpQa.passed
      totalRejected += topUpQa.rejected
      anySkipped = anySkipped || topUpQa.skipped
      kept = dedupeExercisesByPrompt([...kept, ...topUpQa.kept], existingPrompts)
    } catch (err) {
      console.warn(`[gemini] Top-up pass ${pass + 1} failed softly, returning kept items:`, err)
      break
    }
  }

  const finalItems = isDigitizeImages ? kept : kept.slice(0, count)

  return {
    items: finalItems,
    modelUsed,
    qa: {
      checked: totalChecked,
      passed: totalPassed,
      rejected: totalRejected,
      skipped: anySkipped,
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

function getTopicTheorySchema() {
  return {
    type: "OBJECT",
    properties: {
      concept: { type: "STRING" },
      formula: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            label: { type: "STRING" },
            text: { type: "STRING" },
          },
          required: ["label", "text"],
        },
      },
      examples: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            en: { type: "STRING" },
            es: { type: "STRING" },
            tip: { type: "STRING" },
          },
          required: ["en", "es", "tip"],
        },
      },
      tips: { type: "ARRAY", items: { type: "STRING" } },
      keyWords: { type: "ARRAY", items: { type: "STRING" } },
    },
    required: ["concept", "formula", "examples", "tips", "keyWords"],
  } as const
}

function validateGeneratedTopicTheory(raw: unknown, levelId: CefrLevel): TopicTheoryData {
  if (!raw || typeof raw !== "object") {
    throw new Error("Topic theory response is not a JSON object")
  }
  const obj = raw as Record<string, unknown>
  const concept = typeof obj.concept === "string" ? obj.concept.trim() : ""
  if (concept.length < 25) {
    throw new Error("Generated theory concept is too short")
  }

  const band = getLanguagePolicy(levelId)
  if (band === "kids") {
    const marker = "En español:"
    const idx = concept.indexOf(marker)
    if (idx === -1) {
      throw new Error("Kids theory concept must include '🇪🇸 En español:' section")
    }
    const enPart = concept.slice(0, idx).replace(/🇪🇸/g, "").trim().toLowerCase()
    const esPart = concept.slice(idx + marker.length).trim().toLowerCase()
    if (esPart.length < 15) {
      throw new Error("Kids Spanish explanation is too short")
    }
    // Guard against untranslated duplicate English text inside Spanish half
    if (enPart.includes(esPart) || esPart.includes(enPart.slice(0, Math.min(40, enPart.length)))) {
      if (enPart.length > 25 && esPart.length > 25) {
        throw new Error("Kids Spanish explanation duplicated English text")
      }
    }
  }

  const formula = Array.isArray(obj.formula)
    ? obj.formula
        .map((f) => {
          const rec = f as Record<string, unknown>
          return {
            label: typeof rec?.label === "string" ? rec.label.trim() : "",
            text: typeof rec?.text === "string" ? rec.text.trim() : "",
          }
        })
        .filter((f) => f.label.length > 0 && f.text.length > 0)
        .slice(0, 6)
    : []
  if (formula.length < 2) {
    throw new Error("Generated theory must include at least 2 grammar formula items")
  }

  const examples = Array.isArray(obj.examples)
    ? obj.examples
        .map((e) => {
          const rec = e as Record<string, unknown>
          return {
            en: typeof rec?.en === "string" ? rec.en.trim() : "",
            es: typeof rec?.es === "string" ? rec.es.trim() : "",
            tip: typeof rec?.tip === "string" ? rec.tip.trim() : undefined,
          }
        })
        .filter(
          (e) =>
            e.en.length > 5 &&
            e.es.length > 5 &&
            !e.en.toLowerCase().startsWith("practise ") &&
            !e.es.toLowerCase().includes("ejemplo contextualizado"),
        )
        .slice(0, 5)
    : []
  if (examples.length < 3) {
    throw new Error("Generated theory must include at least 3 valid realistic examples")
  }

  const tips = Array.isArray(obj.tips)
    ? obj.tips.map((t) => String(t ?? "").trim()).filter((t) => t.length > 10).slice(0, 5)
    : []
  if (tips.length < 2) {
    throw new Error("Generated theory must include at least 2 practical tips")
  }

  const keyWords = Array.isArray(obj.keyWords)
    ? Array.from(
        new Set(
          obj.keyWords
            .map((k) => String(k ?? "").trim())
            .filter((k) => k.length > 0 && k.length <= 40),
        ),
      ).slice(0, 12)
    : []

  return {
    concept,
    formula,
    examples,
    tips,
    keyWords,
  }
}

/**
 * Generates rich, CEFR-calibrated, realistic grammar theory for a topic
 * following the 3 Wordshift language bands (Kids bilingual, Transition EN+ES examples, Immersion EN).
 */
export async function generateTopicTheory(
  topic: TopicDef,
  levelId: CefrLevel,
  options?: { tier?: ExerciseGenTier; preferredModels?: string[] },
): Promise<{ theory: TopicTheoryData; modelUsed: string }> {
  const profile = LEVEL_PROFILES[levelId] ?? LEVEL_PROFILES["pre-a1-starters"]
  const band = getLanguagePolicy(levelId)
  const modelsToTry =
    options?.preferredModels && options.preferredModels.length > 0
      ? options.preferredModels
      : resolveModelChain(options?.tier ?? "heavy")

  const bandRules =
    band === "kids"
      ? `LANGUAGE BAND — YOUNG LEARNERS (BILINGUAL, REAL SPANISH!):
- "concept": Write 1-2 short, simple sentences in English, followed EXACTLY by " 🇪🇸 En español: " and then 1-2 warm, crystal-clear sentences translated/explained in GENUINE SPANISH (NEVER copy or leave English words in the Spanish explanation except quoted target grammar words like 'get', 'am', 'is', 'are').
- "formula": 3 to 4 concise rules with short bilingual/Spanish-friendly labels (e.g. "USO", "AFIRMATIVO", "EJEMPLO", "NEGATIVO"). Keep text crisp and child-friendly.
- "examples": 3 to 4 VERY realistic everyday examples matching ${profile.sentenceLength}. Each has "en" (short natural English), "es" (natural Spanish translation — never English!), and "tip" (1 concise helpful tip in Spanish).
- "tips": 3 friendly, concrete study tips in Spanish (max 18 words each) warning against common Spanish-speaker mistakes.
- "keyWords": 6 to 8 high-frequency concrete English words from the topic.`
      : band === "transition"
      ? `LANGUAGE BAND — TRANSITION (${profile.name} — CLEAR ENGLISH + SPANISH TRANSLATIONS IN EXAMPLES):
- "concept": 2 to 3 crisp, clear sentences in English explaining what the structure means and when native speakers use it in real life (no Spanish needed in concept).
- "formula": 3 to 5 clear grammar patterns in English (e.g. "Affirmative", "Negative", "Question", "Common Marker").
- "examples": 3 to 4 authentic modern real-life examples (${profile.sentenceLength}). Each has "en" (natural English), "es" (accurate Spanish translation for comprehension support), and "tip" (1 concise tip in English explaining why this form is used).
- "tips": 3 practical tips in English covering common mistakes (especially ones Spanish speakers make) and exam clues.
- "keyWords": 6 to 10 key English words, markers, or verb patterns for this topic.`
      : `LANGUAGE BAND — IMMERSION (${profile.name} — 100% ENGLISH THEORY):
- "concept": 2 to 3 precise, natural sentences STRICTLY IN ENGLISH explaining nuance, register, and real-life usage.
- "formula": 3 to 5 concise structural formulas/patterns STRICTLY IN ENGLISH.
- "examples": 3 to 4 sophisticated, authentic modern examples (workplace, travel, media, everyday adult life, ${profile.sentenceLength}). Each has "en" (natural English), "es" (accurate Spanish translation as reference gloss), and "tip" (concise analytical note STRICTLY IN ENGLISH).
- "tips": 3 concise Cambridge-level tips STRICTLY IN ENGLISH covering pitfalls, register, and nuances.
- "keyWords": 6 to 10 key English collocations, connectors, or pattern terms.`

  const prompt = `You are a master Cambridge English curriculum author writing the interactive Topic Overview & Theory card for Wordshift.

TOPIC: "${topic.title}"
LEVEL: ${profile.name} (${levelId}) — ${profile.ageGroup}
DESCRIPTION: "${topic.description || ""}"
FOCUS: "${topic.focus || ""}"

${bandRules}

QUALITY RULES (MANDATORY):
- Real-life contexts ONLY (school, family, home, pets for kids; coffee shops, work, travel, friends, texting for teens/adults).
- NEVER write absurd textbook nonsense (no purple elephants, no surreal scenarios).
- NEVER write generic filler like "Practise X with everyday English" or "Ejemplo contextualizado según el nivel correspondiente".
- Strictly respect ${profile.sentenceLength} (max ${profile.maxWords} words) for every example sentence "en".
- Return ONLY a valid JSON object matching the schema.`

  const { result, modelUsed } = await callWithFallback(modelsToTry, async (model, { timeoutMs }) => {
    const raw = await callGemini(prompt, model, {
      schema: getTopicTheorySchema(),
      temperature: 0.35,
      thinkingLevel: "LOW",
      timeoutMs,
    })
    return validateGeneratedTopicTheory(raw, levelId)
  })

  return { theory: result, modelUsed }
}
