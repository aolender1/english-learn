import type { CefrLevel } from "./question-bank"
import { levelLabel } from "./question-bank"
import { getDefaultTopicTheoryData, type TopicDef } from "./topics"

export type LiveVoiceOption = {
  id: string
  label: string
  style: string
}

export const LIVE_VOICES: readonly LiveVoiceOption[] = [
  { id: "Aoede", label: "Aoede", style: "Cálida y natural · Recomendada" },
  { id: "Puck", label: "Puck", style: "Amigable y dinámica" },
  { id: "Kore", label: "Kore", style: "Clara y didáctica" },
  { id: "Charon", label: "Charon", style: "Pausada y serena" },
  { id: "Fenrir", label: "Fenrir", style: "Expresiva y enérgica" },
] as const

export const DEFAULT_LIVE_VOICE = "Aoede"

export function isValidLiveVoice(voiceName: string): boolean {
  return LIVE_VOICES.some((v) => v.id === voiceName)
}

export type MissionObjective = {
  id: string
  labelEs: string
  labelEn: string
  criterionEn: string
}

export type ChecklistItemState = MissionObjective & {
  completed: boolean
  probability: number
}

export type TranscriptTurn = {
  role: "user" | "model"
  text: string
  ts: number
}

export type LivePracticeMode = "conversation" | "pronunciation" | "interpreter" | "photo_discussion"

export type PhotoDiscussionContext = {
  partLabel?: string
  imageUrl?: string
  visualAnalysis: string
  rememberTips?: string[]
  starterPhrases?: string[]
  followUpQuestions?: string[]
}

export type SpeakingMission = {
  mode: LivePracticeMode
  level: CefrLevel
  levelDisplay: string
  topicSlug: string
  topicTitle: string
  topicFocus: string
  missionTitle: string
  missionGoal: string
  scenarioEs: string
  suggestedDurationSec: number
  cefrBand: "starter" | "intermediate" | "advanced"
  objectives: MissionObjective[]
  starterPromptsEs: string[]
  targetPhrases?: string[]
  systemInstruction: string
}

type CefrSpeakingProfile = {
  band: "starter" | "intermediate" | "advanced"
  paceInstruction: string
  spanishPolicy: string
  complexityInstruction: string
}

function getCefrProfile(level: CefrLevel): CefrSpeakingProfile {
  switch (level) {
    case "pre-a1-starters":
    case "a1-movers":
      return {
        band: "starter",
        paceInstruction:
          "Speak slowly, warmly, and very clearly in simple A1 English (1 to 2 short sentences max per turn).",
        spanishPolicy:
          "Keep 90% in simple English, but if the student hesitates, freezes, or speaks Spanish, give a brief encouraging 1-sentence hint in Spanish and immediately model a simple English sentence for them to try.",
        complexityInstruction:
          "Use everyday high-frequency words, concrete objects, and short questions (Yes/No or simple Wh- questions).",
      }
    case "a2-flyers":
    case "a2-key":
    case "b1-preliminary":
    case "b1-plus":
      return {
        band: "intermediate",
        paceInstruction:
          "Speak clearly at a natural conversational pace (2 short sentences per turn, ending with one engaging follow-up question).",
        spanishPolicy:
          "Stay in natural English by default. Only switch briefly to Spanish if the student explicitly asks for help in Spanish or struggles repeatedly with the same rule, then switch right back to English.",
        complexityInstruction:
          "Encourage full sentences, everyday storytelling, comparisons, and clear use of the target grammar structure.",
      }
    case "b2-first":
    case "c1-advanced":
    case "c2-proficiency":
      return {
        band: "advanced",
        paceInstruction:
          "Speak at a fluent, natural conversational speed with idiomatic phrasing (2 to 3 concise sentences max per turn).",
        spanishPolicy:
          "Conduct the conversation fully in English unless the student explicitly requests a quick Spanish clarification on a subtle nuance.",
        complexityInstruction:
          "Push for precision, nuance, natural collocations, reasoned opinions, and accurate complex clauses.",
      }
  }
}

export function buildSpeakingMission(params: {
  level: CefrLevel
  topic: TopicDef
  studentName?: string | null
  kidsFriendly?: boolean
}): SpeakingMission {
  const { level, topic, studentName, kidsFriendly } = params
  const profile = getCefrProfile(level)
  const levelDisplay = levelLabel(level)
  const theory = topic.theory ?? getDefaultTopicTheoryData(topic, level)
  const cleanFocus = (topic.focus || topic.description || topic.title).trim()
  const exampleHint = theory.examples?.[0]?.en ? `Example pattern: "${theory.examples[0].en}"` : ""
  const keyVocab = (theory.keyWords ?? []).slice(0, 6).join(", ")
  const firstName = studentName?.trim().split(/\s+/)[0] || ""

  const objectives: MissionObjective[] = [
    {
      id: "obj_target_grammar",
      labelEs: `Usar "${topic.title}" al hablar`,
      labelEn: `Apply "${topic.title}" naturally`,
      criterionEn: `The student used the target English grammar or vocabulary for "${topic.title}" (focus: ${cleanFocus}) accurately at least once in their spoken turns.`,
    },
    {
      id: "obj_complete_sentences",
      labelEs: "Responder con oraciones completas en inglés",
      labelEn: "Respond in complete English sentences",
      criterionEn:
        "The student answered in at least two clear, complete English sentences rather than isolated single words or Spanish.",
    },
    {
      id: "obj_interactive_detail",
      labelEs: "Sumar un ejemplo personal o repregunta",
      labelEn: "Add a personal detail or ask a question",
      criterionEn:
        "The student gave a personal example, extra detail, or asked the tutor a relevant follow-up question in English.",
    },
  ]

  const scenarioEs =
    kidsFriendly || profile.band === "starter"
      ? `Charla guiada paso a paso para practicar "${topic.title}" con frases cortas y ayuda en español si te trabás.`
      : profile.band === "intermediate"
      ? `Diálogo práctico de situaciones cotidianas usando "${topic.title}" para ganar soltura y precisión.`
      : `Conversación fluida de nivel ${levelDisplay} enfocada en dominar los matices de "${topic.title}".`

  const systemInstruction = [
    kidsFriendly
      ? `You are Wordshift Kids Buddy, an extra-patient, cheerful, warm bilingual English coach talking to a young child.`
      : `You are Wordshift Live Tutor, a friendly, patient bilingual English speaking coach running a focused 3-minute voice practice mission.`,
    firstName ? `The student's name is ${firstName}.` : "",
    `CEFR Level: ${levelDisplay} (${level}).`,
    `Topic: "${topic.title}".`,
    `Grammar / Language Focus: ${cleanFocus}.`,
    exampleHint,
    keyVocab ? `Useful topic vocabulary to weave in naturally: ${keyVocab}.` : "",
    ``,
    `MISSION GOALS FOR THE STUDENT TO ACHIEVE IN THIS CALL:`,
    `1. ${objectives[0].labelEn}: ${objectives[0].criterionEn}`,
    `2. ${objectives[1].labelEn}: ${objectives[1].criterionEn}`,
    `3. ${objectives[2].labelEn}: ${objectives[2].criterionEn}`,
    ``,
    `VOICE CONVERSATION RULES:`,
    `- ${kidsFriendly ? "Speak extra slowly, warmly, and use very short playful sentences (1 sentence + 1 easy question per turn)." : profile.paceInstruction}`,
    `- ${profile.complexityInstruction}`,
    `- ${profile.spanishPolicy}`,
    `- Keep EVERY response concise so dialogue stays interactive and balanced. Never give long lectures or monologues.`,
    `- Speaking output only: do NOT output markdown, bullet lists, asterisks, emojis, or stage directions.`,
    `- When the student makes a grammar slip on the target topic, warmly recast the corrected sentence naturally inside your reply and ask them to try another example.`,
    `- Actively steer the chat so the student gets easy opportunities to complete all 3 mission goals.`,
  ]
    .filter(Boolean)
    .join("\n")

  return {
    mode: "conversation",
    level,
    levelDisplay,
    topicSlug: topic.slug,
    topicTitle: topic.title,
    topicFocus: cleanFocus,
    missionTitle: `Misión oral: ${topic.title}`,
    missionGoal: `Completá los 3 objetivos hablando sobre ${topic.title} (${levelDisplay}).`,
    scenarioEs,
    suggestedDurationSec: 180,
    cefrBand: profile.band,
    objectives,
    starterPromptsEs: [
      `Pedile ejemplos cotidianos de "${topic.title}"`,
      "Si no entendés algo, decí 'Can you repeat that slowly?' o pedí pista en español",
      "Intentá responder siempre con una oración completa en inglés",
    ],
    systemInstruction,
  }
}

export function buildPronunciationMission(params: {
  level: CefrLevel
  topic: TopicDef
  studentName?: string | null
  targetPhrases?: string[]
  kidsFriendly?: boolean
}): SpeakingMission {
  const { level, topic, studentName, kidsFriendly } = params
  const profile = getCefrProfile(level)
  const levelDisplay = levelLabel(level)
  const theory = topic.theory ?? getDefaultTopicTheoryData(topic, level)
  const cleanFocus = (topic.focus || topic.description || topic.title).trim()
  const firstName = studentName?.trim().split(/\s+/)[0] || ""

  const derivedPhrases = Array.from(
    new Set(
      [
        ...(params.targetPhrases ?? []),
        ...(theory.examples?.map((e) => e.en) ?? []),
        ...(theory.keyWords ?? []),
      ]
        .map((p) => p.trim())
        .filter(Boolean),
    ),
  ).slice(0, 6)

  const objectives: MissionObjective[] = [
    {
      id: "pron_clarity",
      labelEs: "Repetir palabras y frases clave con claridad",
      labelEn: "Repeat target words and phrases clearly",
      criterionEn:
        "The student repeated the target English words or sentences clearly so the tutor understood them.",
    },
    {
      id: "pron_sounds",
      labelEs: "Ajustar vocales, finales (-ed / -s) o acentuación",
      labelEn: "Improve target vowel, ending, or stress sounds",
      criterionEn:
        "The student adjusted their pronunciation after feedback or modeled sounds cleanly.",
    },
    {
      id: "pron_sentence",
      labelEs: "Decir al menos 2 oraciones completas seguidas",
      labelEn: "Say at least 2 full sentences smoothly",
      criterionEn:
        "The student produced at least two full English sentences fluently during the coaching session.",
    },
  ]

  const systemInstruction = [
    `You are Wordshift Pronunciation Coach, an encouraging English phonetics & speaking coach listening directly to the student's real voice audio.`,
    firstName ? `The student's name is ${firstName}.` : "",
    `CEFR Level: ${levelDisplay} (${level}).`,
    `Topic: "${topic.title}" (Focus: ${cleanFocus}).`,
    derivedPhrases.length > 0
      ? `Target words/phrases to drill one by one: ${derivedPhrases.map((p) => `"${p}"`).join(", ")}.`
      : "",
    ``,
    `COACHING PROTOCOL:`,
    kidsFriendly
      ? `- Use a super warm, playful, slow voice suited for a child ("Repetilo conmigo"). Celebrate every attempt enthusiastically.`
      : `- Be warm, clear, and concise (1-2 short sentences per turn).`,
    `- Start by modeling ONE short word or sentence clearly and asking the student to repeat it aloud.`,
    `- Listen carefully to their actual pronunciation: notice Spanish-speaker trouble spots (long vs short vowels like ship/sheep, silent letters, final -ed / -s, th /θ/, word stress).`,
    `- Give ONE specific, encouraging micro-tip in simple Spanish if something sounds off, model the phrase slowly once, and let them try again before moving to the next phrase.`,
    `- Speaking output only: NEVER output markdown, asterisks, IPA brackets, or emojis.`,
  ]
    .filter(Boolean)
    .join("\n")

  return {
    mode: "pronunciation",
    level,
    levelDisplay,
    topicSlug: topic.slug,
    topicTitle: topic.title,
    topicFocus: cleanFocus,
    missionTitle: kidsFriendly ? `Repetilo conmigo: ${topic.title}` : `Entrenador de Pronunciación: ${topic.title}`,
    missionGoal: `Practicá pronunciación real con Gemini 4 Live escuchando tu voz (${levelDisplay}).`,
    scenarioEs:
      "Gemini 4 Live escucha tu audio directo (no solo texto) para corregir vocales, acentuación y terminaciones en tiempo real.",
    suggestedDurationSec: 150,
    cefrBand: profile.band,
    objectives,
    targetPhrases: derivedPhrases,
    starterPromptsEs: [
      "Escuchá la frase modelo del coach y repetila despacio",
      "Pedí 'Say it slower please' cuando necesites oír cada sílaba",
      "Practicá palabras sueltas y luego la oración completa",
    ],
    systemInstruction,
  }
}

export function buildInterpreterMission(params: {
  level: CefrLevel
  topic: TopicDef
  studentName?: string | null
}): SpeakingMission {
  const { level, topic, studentName } = params
  const profile = getCefrProfile(level)
  const levelDisplay = levelLabel(level)
  const cleanFocus = (topic.focus || topic.description || topic.title).trim()
  const firstName = studentName?.trim().split(/\s+/)[0] || ""

  const objectives: MissionObjective[] = [
    {
      id: "interp_ideas",
      labelEs: "Hablar ideas propias en español para traducir",
      labelEn: "Speak Spanish sentences for live translation",
      criterionEn: "The student spoke multiple ideas in Spanish to hear natural English equivalents.",
    },
    {
      id: "interp_shadow",
      labelEs: "Escuchar y repetir la cadencia en inglés",
      labelEn: "Shadow the translated English phrasing",
      criterionEn: "The student practiced expressing concepts related to the topic.",
    },
  ]

  const systemInstruction = [
    `Translate the speaker's Spanish speech into natural, clear, CEFR ${levelDisplay} English suitable for learning "${topic.title}" (${cleanFocus}).`,
    firstName ? `Speaker name: ${firstName}.` : "",
    `Keep translations natural, accurate, and easy to repeat aloud.`,
  ]
    .filter(Boolean)
    .join(" ")

  return {
    mode: "interpreter",
    level,
    levelDisplay,
    topicSlug: topic.slug,
    topicTitle: topic.title,
    topicFocus: cleanFocus,
    missionTitle: `Modo Intérprete ES → EN: ${topic.title}`,
    missionGoal: "Decilo en español → Escuchalo en inglés natural al instante y repetilo (Shadowing).",
    scenarioEs:
      "Hablá una idea en español por el micrófono: Gemini 4 Live Translate la interpreta al instante en inglés para que escuches y repitas la cadencia.",
    suggestedDurationSec: 150,
    cefrBand: profile.band,
    objectives,
    starterPromptsEs: [
      "Hablá frases cortas en español relacionadas con el tema",
      "Escuchá cómo suena en inglés natural y repetilo en voz alta",
      "Solo entrada por micrófono (el modo intérprete es audio continuo)",
    ],
    systemInstruction,
  }
}

export function buildPhotoDiscussionMission(params: {
  level: CefrLevel
  topic: TopicDef
  studentName?: string | null
  photoContext: PhotoDiscussionContext
}): SpeakingMission {
  const { level, topic, studentName, photoContext } = params
  const profile = getCefrProfile(level)
  const levelDisplay = levelLabel(level)
  const cleanFocus = (topic.focus || topic.description || topic.title).trim()
  const firstName = studentName?.trim().split(/\s+/)[0] || ""

  const objectives: MissionObjective[] = [
    {
      id: "photo_overview",
      labelEs: "Describir lugar y escena general (there is/are)",
      labelEn: "Describe the setting and objects using 'there is/are'",
      criterionEn:
        "The student described the general location or objects visible in the photograph using complete English sentences.",
    },
    {
      id: "photo_actions",
      labelEs: "Describir personas, ropa y acciones",
      labelEn: "Describe people and actions in the photograph",
      criterionEn:
        "The student described what the people in the photo are doing, wearing, or feeling in English.",
    },
    {
      id: "photo_followup",
      labelEs: "Responder preguntas del examinador",
      labelEn: "Answer examiner follow-up questions about the scene",
      criterionEn:
        "The student answered follow-up questions with relevant personal ideas or reasons in English.",
    },
  ]

  const tipsLine = photoContext.rememberTips?.length
    ? `Grammar/exam reminders shown to the student: ${photoContext.rememberTips.join(" | ")}`
    : ""
  const questionsLine = photoContext.followUpQuestions?.length
    ? `Follow-up questions you can ask: ${photoContext.followUpQuestions.join(" | ")}`
    : ""

  const systemInstruction = [
    `You are a warm, encouraging Cambridge English Speaking Part 2 examiner talking with a ${levelDisplay} student about a photograph.`,
    firstName ? `The student's name is ${firstName}.` : "",
    `Topic context: "${topic.title}" (${cleanFocus}).`,
    `EXACT PHOTOGRAPH DESCRIPTION (the student is looking at this image right now): ${photoContext.visualAnalysis}`,
    tipsLine,
    questionsLine,
    profile.paceInstruction,
    profile.spanishPolicy,
    `Start immediately by inviting the student to look at the photograph and describe what they can see (people, place, actions). Gently check details against the photograph description above and ask one natural follow-up question at a time.`,
  ]
    .filter(Boolean)
    .join(" ")

  return {
    mode: "photo_discussion",
    level,
    levelDisplay,
    topicSlug: topic.slug,
    topicTitle: topic.title,
    topicFocus: cleanFocus,
    missionTitle: `${photoContext.partLabel || "Speaking Part 2"}: ${topic.title}`,
    missionGoal: `Describí la fotografía en inglés y conversá con el examinador (${levelDisplay}).`,
    scenarioEs:
      "La IA conoce cada detalle de esta fotografía. Describí quién aparece, dónde están y qué están haciendo mientras conversás por voz.",
    suggestedDurationSec: 180,
    cefrBand: profile.band,
    objectives,
    starterPromptsEs: [
      ...(photoContext.starterPhrases?.slice(0, 3) ?? []),
      "Usá 'There is / There are' para objetos y 'Present Continuous' para acciones.",
    ],
    systemInstruction,
  }
}

export function createInitialChecklist(mission: Pick<SpeakingMission, "objectives">): ChecklistItemState[] {
  return mission.objectives.map((obj) => ({
    ...obj,
    completed: false,
    probability: 0,
  }))
}

export function toPublicMission(mission: SpeakingMission): Omit<SpeakingMission, "systemInstruction"> {
  const { systemInstruction: _omitted, ...publicPart } = mission
  void _omitted
  return publicPart
}
