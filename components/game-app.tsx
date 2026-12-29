"use client"

import { useEffect, useState } from "react"
import confetti from "canvas-confetti"
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookA,
  BookOpen,
  Check,
  HelpCircle,
  Home,
  Keyboard,
  Layers,
  ListChecks,
  Loader2,
  Lock,
  LogOut,
  Menu,
  MessageSquareMore,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserRound,
  Volume2,
  X,
} from "lucide-react"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { authClient } from "@/lib/auth/client"
import type { DecisionEvaluation } from "@/lib/gemini-decisions"
import { cefrLevels, hasTopics, levelLabel, levelToSlug, questionsForLevel, resolveLevelSlug, type CefrLevel, type LevelBand, type Question } from "@/lib/question-bank"
import { resolveTopicSlug, topicCatalog, topicsForLevel, type TopicDef } from "@/lib/topics"
import {
  accuracy,
  clearActiveSession,
  initialProgress,
  loadActiveSession,
  loadProgress,
  recordGame,
  resetProgress,
  saveActiveSession,
  type Progress,
} from "@/lib/progress"
import { TopicTheory } from "@/components/topic-theory"
import { LiveVoicePractice } from "@/components/live-voice-practice"
import { FlashcardDeck } from "@/components/flashcard-deck"
import {
  MatchPairsExercise,
  PronunciationExercise,
  WordScrambleExercise,
} from "@/components/interactive-exercise-card"
import type { LivePracticeMode } from "@/lib/live-missions"
import { AudioWordBadge } from "@/components/audio-word-badge"
import { DictionaryDialog } from "@/components/dictionary-dialog"
import { StudentExamsPanel } from "@/components/student-exams-panel"
import { ExerciseMediaCard } from "@/components/exercise-media-card"
import { CambridgeReadingCard } from "@/components/cambridge-reading-card"
import { CambridgeListeningCard } from "@/components/cambridge-listening-card"
import { CambridgeWritingCard } from "@/components/cambridge-writing-card"
import { CambridgeSpeakingCard } from "@/components/cambridge-speaking-card"
import type {
  CambridgeListeningPayload,
  CambridgeReadingPayload,
  CambridgeSpeakingPayload,
  CambridgeWritingPayload,
} from "@/lib/exercise-payloads"
import type { PhotoDiscussionContext } from "@/lib/live-missions"

type View = "home" | "level" | "theory" | "quiz" | "results" | "live" | "flashcards"
type AnswerRecord = {
  question: Question
  selected: number
  correct: boolean
  typedAnswer?: string
  evaluation?: DecisionEvaluation
}
type SessionUser = {
  id: string
  email: string
  name: string | null
  role: "teacher" | "student"
  status?: "active" | "paused"
  tags?: string[]
}

const ROUND_KEY = "wordshift-active-round-id"
const TOPIC_KEY = "wordshift-active-topic-slug"

function shuffle<T>(items: T[]) {
  const next = [...items]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  return next
}

function prepare(question: Question): Question {
  const type = question.exerciseType
  if (
    type === "match_pairs" ||
    type === "word_scramble" ||
    type === "pronunciation" ||
    type === "flashcard" ||
    type === "cambridge_listening" ||
    type === "cambridge_writing" ||
    type === "cambridge_speaking"
  ) {
    return {
      ...question,
      exerciseType: type,
      options: [],
      answer: 0,
    }
  }
  if (type === "open_response" || question.options.length === 0) {
    return {
      ...question,
      exerciseType: "open_response",
      options: [],
      answer: 0,
    }
  }
  const options = shuffle(question.options.map((text, index) => ({ text, correct: index === question.answer })))
  const answer = options.findIndex((item) => item.correct)
  return {
    ...question,
    exerciseType: type === "cambridge_reading" ? "cambridge_reading" : "multiple_choice",
    options: options.map((item) => item.text),
    answer,
    expectedAnswer: question.expectedAnswer || options[answer]?.text,
  }
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 border-l border-border pl-4">
      <strong className="font-mono text-2xl font-medium tracking-tight">{value}</strong>
      <span className="text-xs uppercase tracking-widest text-muted-foreground">{label}</span>
    </div>
  )
}

const bands: Array<{ id: LevelBand; label: string }> = [
  { id: "Young learners", label: "Young learners" },
  { id: "Basic", label: "Basic" },
  { id: "Independent", label: "Independent" },
  { id: "Proficient", label: "Proficient" },
]

export function GameApp({
  initialLevel,
  initialTopicSlug,
  initialView = "home",
}: {
  initialLevel?: CefrLevel
  initialTopicSlug?: string
  initialView?: View
}) {
  const [view, setView] = useState<View>(initialView)
  const [level, setLevel] = useState<CefrLevel>(initialLevel ?? "pre-a1-starters")
  const [menuOpen, setMenuOpen] = useState(false)
  const [session, setSession] = useState<Question[]>([])
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [answers, setAnswers] = useState<AnswerRecord[]>([])
  const [progress, setProgress] = useState<Progress>(initialProgress)
  const [statsOpen, setStatsOpen] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [user, setUser] = useState<SessionUser | null>(null)
  const [userLoaded, setUserLoaded] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [profileNameDraft, setProfileNameDraft] = useState("")
  const [savingProfile, setSavingProfile] = useState(false)
  const [linkingGoogle, setLinkingGoogle] = useState(false)
  const [profileFeedback, setProfileFeedback] = useState<{ text: string; error?: boolean } | null>(null)
  const [roundId, setRoundId] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [sessionError, setSessionError] = useState<string | null>(null)
  const [selectedPracticeTag, setSelectedPracticeTag] = useState<string | undefined>(undefined)
  const [currentTopic, setCurrentTopic] = useState<TopicDef | null>(null)
  const [levelTopics, setLevelTopics] = useState<TopicDef[]>([])
  const [topicSearch, setTopicSearch] = useState("")
  const [loadingTopics, setLoadingTopics] = useState(false)

  // Dictionary dialog state
  const [dictOpen, setDictOpen] = useState(false)
  const [dictQuery, setDictQuery] = useState("")

  // Open-ended / Decision-1 practice state
  const [inputMode, setInputMode] = useState<"options" | "write">("options")
  const [typedAnswer, setTypedAnswer] = useState("")
  const [evaluating, setEvaluating] = useState(false)
  const [evalError, setEvalError] = useState<string | null>(null)
  const [currentEvaluation, setCurrentEvaluation] = useState<DecisionEvaluation | null>(null)
  const [showHint, setShowHint] = useState(false)
  const [aiExplanation, setAiExplanation] = useState<string | null>(null)
  const [loadingAiExplanation, setLoadingAiExplanation] = useState(false)
  const [questionStartedAt, setQuestionStartedAt] = useState<number>(() => Date.now())
  const [interactiveResult, setInteractiveResult] = useState<{
    isCorrect: boolean
    selectedAnswer: string
    correctAnswer: string
  } | null>(null)
  const [liveInitialMode, setLiveInitialMode] = useState<LivePracticeMode>("conversation")
  const [liveTargetPhrases, setLiveTargetPhrases] = useState<string[] | undefined>(undefined)
  const [livePhotoContext, setLivePhotoContext] = useState<PhotoDiscussionContext | null>(null)
  const [liveReturnView, setLiveReturnView] = useState<View>("theory")

  useEffect(() => {
    setProgress(loadProgress())

    // Handle Ctrl+K shortcut for dictionary
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setDictOpen((prev) => !prev)
      }
    }
    window.addEventListener("keydown", handleKeyDown)

    // If direct topic or level was specified via URL props:
    if (initialTopicSlug && initialLevel) {
      const matched = resolveTopicSlug(initialTopicSlug, initialLevel)
      if (matched) {
        setCurrentTopic(matched)
        if (initialView === "quiz") {
          void start(initialLevel, matched, false)
        } else {
          setView("theory")
        }
      } else {
        setView("level")
      }
      void fetchLevelTopics(initialLevel)
    } else if (initialLevel) {
      void fetchLevelTopics(initialLevel)
      setView("level")
    } else {
      const saved = loadActiveSession()
      if (saved) {
        setLevel(saved.level)
        setSession(saved.questions)
        setIndex(saved.index)
        setAnswers(saved.answers)
        const restoredAnswer = saved.answers[saved.index]
        if (restoredAnswer?.evaluation) {
          setSelected(null)
          setCurrentEvaluation(restoredAnswer.evaluation)
          setTypedAnswer(restoredAnswer.typedAnswer ?? "")
          setInputMode("write")
        } else {
          setSelected(saved.selected === -1 ? null : saved.selected)
        }
        const matching = topicCatalog.find((t) => t.slug === saved.topicId && t.level === saved.level)
        if (matching) setCurrentTopic(matching)
        setView("quiz")
      }
    }

    try {
      const storedRound = window.sessionStorage.getItem(ROUND_KEY)
      if (storedRound) setRoundId(storedRound)
    } catch {
      /* ignore */
    }
    fetch("/api/me")
      .then((response) => (response.ok ? response.json() : { user: null }))
      .then((data: { user: SessionUser | null }) => {
        if (data.user?.id) setUser(data.user)
      })
      .catch(() => {})
      .finally(() => setUserLoaded(true))

    return () => {
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [initialLevel, initialTopicSlug, initialView])

  const isPausedStudent = user?.role === "student" && user.status === "paused"
  const canUseAi = Boolean(user && !isPausedStudent)

  useEffect(() => {
    if (!canUseAi && inputMode === "write") {
      setInputMode("options")
    }
  }, [canUseAi, inputMode])

  const current = session[index]
  const currentType = current?.exerciseType ?? (current && current.options.length === 0 ? "open_response" : "multiple_choice")
  const isInteractiveCustom =
    currentType === "match_pairs" ||
    currentType === "word_scramble" ||
    currentType === "pronunciation" ||
    currentType === "cambridge_listening" ||
    currentType === "cambridge_writing" ||
    currentType === "cambridge_speaking"
  const isCambridgeReading = currentType === "cambridge_reading"
  const isNativeOpen = current ? currentType === "open_response" : false
  const useWriteInput =
    !isInteractiveCustom &&
    !isCambridgeReading &&
    (isNativeOpen || (canUseAi && inputMode === "write"))
  const isAnswered = selected !== null || currentEvaluation !== null || interactiveResult !== null
  const expectedModelAnswer = current ? current.expectedAnswer || current.options[current.answer] || "" : ""
  const score = answers.filter((answer) => answer.correct).length
  const levelInfo = cefrLevels.find((item) => item.id === level) || cefrLevels[0]
  const totalBest = Math.max(...Object.values(progress.bestScores))
  const mastered = Object.values(progress.bestScores).filter((value) => value >= 8).length

  async function fetchLevelTopics(targetLevel: CefrLevel) {
    setLoadingTopics(true)
    try {
      const res = await fetch(`/api/topics?level=${targetLevel}`)
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data.topics) && data.topics.length > 0) {
          setLevelTopics(data.topics)
          setCurrentTopic((curr) => {
            if (!curr) return null
            const updated = data.topics.find((t: TopicDef) => t.slug === curr.slug)
            return updated || curr
          })
          return
        }
      }
    } catch (e) {
      console.warn("Failed to fetch topics from API, using catalog:", e)
    } finally {
      setLoadingTopics(false)
    }
    setLevelTopics(topicsForLevel(targetLevel))
  }

  function openLevel(next: CefrLevel, updateUrl = true) {
    setLevel(next)
    setTopicSearch("")
    setSessionError(null)
    void fetchLevelTopics(next)
    setView("level")
    setMenuOpen(false)
    if (updateUrl && typeof window !== "undefined") {
      window.history.pushState(null, "", `/${levelToSlug(next)}`)
    }
  }

  function openTopicTheory(topic: TopicDef, updateUrl = true) {
    setCurrentTopic(topic)
    setSessionError(null)
    setView("theory")
    if (updateUrl && typeof window !== "undefined") {
      window.history.pushState(null, "", `/${levelToSlug(level)}/${topic.slug}`)
    }
  }

  useEffect(() => {
    if (!profileOpen || savingProfile || linkingGoogle) return
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setProfileOpen(false)
    }
    window.addEventListener("keydown", handleEsc)
    return () => window.removeEventListener("keydown", handleEsc)
  }, [profileOpen, savingProfile, linkingGoogle])

  function openProfileModal() {
    if (!user) return
    setProfileNameDraft(user.name ?? "")
    setProfileFeedback(null)
    setProfileOpen(true)
  }

  async function saveProfileName(event: React.FormEvent) {
    event.preventDefault()
    if (!user || savingProfile) return
    const cleanedName = profileNameDraft.replace(/\s+/g, " ").trim().slice(0, 80)
    if (cleanedName.length < 2) {
      setProfileFeedback({ text: "Ingresá tu nombre completo (mínimo 2 caracteres).", error: true })
      return
    }
    setSavingProfile(true)
    setProfileFeedback(null)
    try {
      const res = await fetch("/api/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: cleanedName }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        user?: SessionUser
      }
      if (!res.ok || !data.user) {
        setProfileFeedback({ text: data.error ?? "No se pudo guardar el nombre.", error: true })
        return
      }
      setUser(data.user)
      setProfileFeedback({ text: "✓ Nombre actualizado." })
    } catch {
      setProfileFeedback({ text: "Error de red al actualizar tu nombre.", error: true })
    } finally {
      setSavingProfile(false)
    }
  }

  async function linkGoogleAccount() {
    if (linkingGoogle) return
    setLinkingGoogle(true)
    setProfileFeedback(null)
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : ""
      const callbackURL = origin ? `${origin}/` : "/"
      const result = await authClient.linkSocial({
        provider: "google",
        callbackURL,
      })
      if (result?.error) {
        setProfileFeedback({
          text: result.error.message ?? "No se pudo vincular tu cuenta de Google.",
          error: true,
        })
        setLinkingGoogle(false)
      }
    } catch {
      setProfileFeedback({
        text: "La vinculación con Google no está disponible ahora.",
        error: true,
      })
      setLinkingGoogle(false)
    }
  }

  function openProgress() {
    setMenuOpen(false)
    setStatsOpen(true)
  }

  function resetQuestionState() {
    setSelected(null)
    setTypedAnswer("")
    setEvaluating(false)
    setEvalError(null)
    setCurrentEvaluation(null)
    setInteractiveResult(null)
    setShowHint(false)
    setAiExplanation(null)
    setLoadingAiExplanation(false)
    setQuestionStartedAt(Date.now())
  }

  function completeInteractiveExercise(result: {
    isCorrect: boolean
    selectedAnswer: string
    correctAnswer: string
    alreadyRecorded?: boolean
  }) {
    if (!current || isAnswered) return
    const elapsedMs = Math.max(0, Date.now() - questionStartedAt)
    setInteractiveResult({
      isCorrect: result.isCorrect,
      selectedAnswer: result.selectedAnswer,
      correctAnswer: result.correctAnswer,
    })
    const nextAnswers: AnswerRecord[] = [
      ...answers,
      {
        question: current,
        selected: -1,
        correct: result.isCorrect,
        typedAnswer: result.selectedAnswer,
      },
    ]
    setAnswers(nextAnswers)
    saveActiveSession({
      level,
      topicId: currentTopic?.slug ?? "general",
      questions: session,
      index,
      selected: -1,
      answers: nextAnswers,
    })
    if (roundId && current.id && !result.alreadyRecorded) {
      void fetch("/api/practice/attempt", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          roundId,
          exerciseId: current.id,
          selectedAnswer: result.selectedAnswer,
          correctAnswer: result.correctAnswer,
          isCorrect: result.isCorrect,
          responseTimeMs: elapsedMs,
        }),
      }).catch(() => {})
    }
  }

  async function start(levelId: CefrLevel, chosenTopic?: TopicDef, updateUrl = true, tag?: string) {
    setStarting(true)
    setSessionError(null)
    const activeTopic = chosenTopic || currentTopic || levelTopics[0] || topicCatalog.find((t) => t.level === levelId) || {
      slug: "general-practice",
      level: levelId,
      title: "General Practice",
      description: "Comprehensive exercises",
      focus: "General grammar",
    }
    setCurrentTopic(activeTopic)
    const effectiveTag = tag !== undefined ? tag : chosenTopic && chosenTopic.slug !== currentTopic?.slug ? undefined : selectedPracticeTag
    setSelectedPracticeTag(effectiveTag)

    if (updateUrl && typeof window !== "undefined") {
      window.history.pushState(null, "", `/${levelToSlug(levelId)}/${activeTopic.slug}`)
    }

    try {
      // 1. Try fetching from server practice session
      const response = await fetch("/api/practice/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          level: levelId,
          topicSlug: activeTopic.slug,
          tag: effectiveTag || undefined,
        }),
      })

      if (response.ok) {
        const data: { roundId?: string; exercises?: Question[] } = await response.json()
        if (data.exercises?.length) {
          const questions = shuffle(data.exercises).map(prepare)
          setLevel(levelId)
          setSession(questions)
          setIndex(0)
          resetQuestionState()
          setAnswers([])
          setRoundId(data.roundId ?? null)
          try {
            if (data.roundId) window.sessionStorage.setItem(ROUND_KEY, data.roundId)
            else window.sessionStorage.removeItem(ROUND_KEY)
            window.sessionStorage.setItem(TOPIC_KEY, activeTopic.slug)
          } catch {
            /* ignore */
          }
          saveActiveSession({
            level: levelId,
            topicId: activeTopic.slug,
            questions,
            index: 0,
            selected: null,
            answers: [],
          })
          setView("quiz")
          return
        }
      }
    } catch (error) {
      console.warn("Practice session API fallback:", error)
    } finally {
      setStarting(false)
    }

    // 2. Fallback to static questions bank only if available for this level
    const questions = shuffle(questionsForLevel(levelId)).slice(0, 10).map(prepare)
    if (questions.length === 0) {
      clearActiveSession()
      setSession([])
      setRoundId(null)
      setSessionError(
        `El tema "${activeTopic.title}" todavía no tiene ejercicios cargados en la base de datos. Generá ejercicios desde el Teacher Panel o probá un tema con ejercicios disponibles.`,
      )
      setView("theory")
      return
    }

    setLevel(levelId)
    setSession(questions)
    setIndex(0)
    resetQuestionState()
    setAnswers([])
    setRoundId(null)
    try {
      window.sessionStorage.removeItem(ROUND_KEY)
      window.sessionStorage.setItem(TOPIC_KEY, activeTopic.slug)
    } catch {
      /* ignore */
    }
    saveActiveSession({
      level: levelId,
      topicId: activeTopic.slug,
      questions,
      index: 0,
      selected: null,
      answers: [],
    })
    setView("quiz")
  }

  function choose(option: number) {
    if (selected !== null || currentEvaluation !== null || !current) return
    const correct = option === current.answer
    const nextAnswers: AnswerRecord[] = [...answers, { question: current, selected: option, correct }]
    const elapsedMs = Math.max(0, Date.now() - questionStartedAt)
    setSelected(option)
    setAnswers(nextAnswers)
    saveActiveSession({
      level,
      topicId: currentTopic?.slug ?? "general",
      questions: session,
      index,
      selected: option,
      answers: nextAnswers,
    })
    if (roundId && current.id) {
      void fetch("/api/practice/attempt", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          roundId,
          exerciseId: current.id,
          selectedAnswer: current.options[option],
          correctAnswer: current.options[current.answer],
          isCorrect: correct,
          responseTimeMs: elapsedMs,
        }),
      }).catch(() => {})
    }
  }

  async function submitOpenAnswer(event?: React.FormEvent) {
    event?.preventDefault()
    if (!current || evaluating || currentEvaluation !== null || selected !== null) return
    const cleaned = typedAnswer.trim()
    if (!cleaned) return

    const expected = current.expectedAnswer || current.options[current.answer] || ""
    const elapsedMs = Math.max(0, Date.now() - questionStartedAt)
    setEvaluating(true)
    setEvalError(null)

    try {
      const response = await fetch("/api/practice/evaluate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          roundId,
          exerciseId: current.id,
          prompt: current.prompt,
          expectedAnswer: expected,
          acceptableAnswers: current.acceptableAnswers,
          studentAnswer: cleaned,
          level,
          topicSlug: currentTopic?.slug ?? "general",
          responseTimeMs: elapsedMs,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.evaluation) {
        throw new Error(data.error ?? "No pudimos evaluar tu respuesta.")
      }

      const evaluation = data.evaluation as DecisionEvaluation
      setCurrentEvaluation(evaluation)
      const nextAnswers: AnswerRecord[] = [
        ...answers,
        {
          question: current,
          selected: -1,
          correct: evaluation.isCorrect,
          typedAnswer: cleaned,
          evaluation,
        },
      ]
      setAnswers(nextAnswers)
      saveActiveSession({
        level,
        topicId: currentTopic?.slug ?? "general",
        questions: session,
        index,
        selected: -1,
        answers: nextAnswers,
      })
    } catch (error) {
      setEvalError(
        error instanceof Error ? error.message : "Error al evaluar con IA. Reintentá en unos segundos.",
      )
    } finally {
      setEvaluating(false)
    }
  }

  async function requestAiExplanation() {
    if (!current || loadingAiExplanation || aiExplanation) return
    const expected = current.expectedAnswer || current.options[current.answer] || ""
    const studentText =
      typedAnswer.trim() || (selected !== null ? current.options[selected] ?? "" : "")
    if (!expected || !studentText) return

    setLoadingAiExplanation(true)
    setEvalError(null)
    try {
      const response = await fetch("/api/practice/explain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          prompt: current.prompt,
          expectedAnswer: expected,
          studentAnswer: studentText,
          level,
          topicTitle: currentTopic?.title ?? currentTopic?.slug ?? "English Practice",
          topicFocus: currentTopic?.focus,
          errorCategory: currentEvaluation?.errorLabelEs,
          score: currentEvaluation?.score,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.explanation) {
        throw new Error(data.error ?? "No se pudo generar la explicación.")
      }
      setAiExplanation(data.explanation)
    } catch (error) {
      setEvalError(
        error instanceof Error ? error.message : "No se pudo cargar la explicación con IA.",
      )
    } finally {
      setLoadingAiExplanation(false)
    }
  }

  function next() {
    if (index < session.length - 1) {
      const nextIndex = index + 1
      setIndex(nextIndex)
      resetQuestionState()
      saveActiveSession({
        level,
        topicId: currentTopic?.slug ?? "general",
        questions: session,
        index: nextIndex,
        selected: null,
        answers,
      })
      return
    }
    const finalScore = answers.filter((answer) => answer.correct).length
    let trailingStreak = 0
    for (let i = answers.length - 1; i >= 0 && answers[i].correct; i--) trailingStreak++
    setProgress((value) => recordGame(value, level, finalScore, trailingStreak))
    clearActiveSession()
    if (roundId) {
      void fetch("/api/practice/complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ roundId, score: finalScore }),
      }).catch(() => {})
      try {
        window.sessionStorage.removeItem(ROUND_KEY)
      } catch {
        /* ignore */
      }
      setRoundId(null)
    }
    if (finalScore === session.length && session.length > 0) {
      confetti({
        particleCount: 120,
        spread: 75,
        origin: { y: 0.65 },
        colors: ["#1f4d3e", "#d6a84b", "#f7f4ec"],
      })
      window.setTimeout(
        () =>
          confetti({
            particleCount: 70,
            spread: 100,
            origin: { y: 0.45 },
            colors: ["#1f4d3e", "#d6a84b"],
          }),
        250
      )
    }
    resetQuestionState()
    setView("results")
  }

  function goHome() {
    clearActiveSession()
    try {
      window.sessionStorage.removeItem(ROUND_KEY)
      window.sessionStorage.removeItem(TOPIC_KEY)
    } catch {
      /* ignore */
    }
    setRoundId(null)
    setView("home")
    resetQuestionState()
    setAnswers([])
    setMenuOpen(false)
    if (typeof window !== "undefined") {
      window.history.pushState(null, "", "/")
    }
  }

  async function signOut() {
    try {
      await authClient.signOut()
    } catch {
      /* ignore */
    }
    window.location.assign("/")
  }

  const filteredTopics = levelTopics.filter(
    (t) =>
      t.title.toLowerCase().includes(topicSearch.toLowerCase()) ||
      t.description?.toLowerCase().includes(topicSearch.toLowerCase()) ||
      t.focus?.toLowerCase().includes(topicSearch.toLowerCase())
  )

  return (
    <main className="min-h-screen">
      <header className="border-b border-border sticky top-0 z-40 bg-background/95 backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between px-5 md:px-8 gap-4">
          <div className="flex items-center gap-2">
            <button className="icon-button border-0" onClick={() => setMenuOpen(true)} aria-label="Open navigation menu">
              <Menu aria-hidden="true" />
            </button>
            <button className="flex items-center gap-3 text-left" onClick={goHome} aria-label="Go to level selection">
              <span className="flex size-8 items-center justify-center bg-primary text-primary-foreground font-bold">
                <BookOpen size={16} aria-hidden="true" />
              </span>
              <span className="font-semibold tracking-tight">Wordshift</span>
            </button>
          </div>

          {/* Dictionary Search Trigger */}
          <div className="flex-1 max-w-md hidden sm:flex justify-center">
            <button
              onClick={() => setDictOpen(true)}
              className="flex items-center justify-between w-full max-w-xs px-3 py-1.5 rounded-full border border-border bg-secondary/60 hover:bg-secondary text-xs text-muted-foreground transition-all group"
            >
              <div className="flex items-center gap-2">
                <BookA size={14} className="text-primary group-hover:scale-110 transition-transform" />
                <span>Dictionary & Pronunciation</span>
              </div>
              <kbd className="font-mono text-[10px] bg-background px-1.5 py-0.5 rounded border border-border/80 text-muted-foreground">
                Ctrl+K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              className="sm:hidden icon-button size-9"
              onClick={() => setDictOpen(true)}
              title="Dictionary search"
              aria-label="Open dictionary search"
            >
              <BookA size={17} />
            </button>
            <a
              href="/flashcards"
              className="button-secondary min-h-9 px-3 py-1 text-xs font-semibold"
              title="Flashcards visuales por tema (Colores, Animales, Acciones, etc.)"
            >
              <Layers size={14} className="text-primary" aria-hidden="true" />
              <span className="hidden md:inline">Flashcards</span>
            </a>
            <a
              href="/kids"
              className="button-secondary min-h-9 px-3 py-1 text-xs font-semibold border-amber-400/70 bg-amber-50 text-amber-900 hover:bg-amber-100"
              title="Versión infantil visual y lúdica para Starters, Movers y Flyers"
            >
              🌟 Zona Kids
            </a>
            <button className="button-ghost" onClick={openProgress}>
              <BarChart3 size={17} aria-hidden="true" />
              Progress
            </button>
            {user?.role === "teacher" && (
              <a href="/teacher" className="button-ghost border border-primary/30 text-primary font-medium">
                <ShieldCheck size={17} aria-hidden="true" />
                Teacher Panel
              </a>
            )}
            {user ? (
              <>
                <button
                  type="button"
                  onClick={openProfileModal}
                  className="inline-flex items-center gap-1.5 rounded border border-border bg-secondary/70 hover:bg-secondary px-2.5 py-1 text-xs font-medium text-foreground max-w-44 truncate transition-colors"
                  title="Editar nombre o vincular cuenta de Google"
                >
                  <UserRound size={13} className="shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate">{user.name || user.email.split("@")[0]}</span>
                </button>
                {user.role === "student" && (user.tags?.length ?? 0) > 0 && (
                  <span
                    className="inline-flex items-center rounded border border-primary/35 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary max-w-48 truncate"
                    title={`Sala / grupo asignado: ${user.tags!.join(", ")}`}
                  >
                    Sala: {user.tags!.join(" · ")}
                  </span>
                )}
                {isPausedStudent && (
                  <span className="tag border-amber-500/40 bg-amber-50 text-amber-800">Pausado</span>
                )}
                <button className="icon-button size-9" onClick={signOut} aria-label="Sign out">
                  <LogOut size={15} aria-hidden="true" />
                </button>
              </>
            ) : userLoaded ? (
              <a href="/auth/sign-in" className="button-primary ml-1 min-h-9 px-3.5 py-1.5">
                Sign in
              </a>
            ) : null}
          </div>
        </div>
      </header>

      {/* Dictionary Modal Dialog */}
      <DictionaryDialog
        isOpen={dictOpen}
        onClose={() => setDictOpen(false)}
        initialQuery={dictQuery}
      />

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-[min(22rem,88vw)] gap-0 p-0 bg-card text-card-foreground shadow-2xl border-r border-border">
          <SheetHeader className="border-b border-border bg-card px-6 py-6 text-left">
            <SheetTitle className="flex items-center gap-3 text-lg font-serif">
              <span className="flex size-9 items-center justify-center bg-primary text-primary-foreground">
                <BookOpen aria-hidden="true" />
              </span>
              Wordshift
            </SheetTitle>
            <SheetDescription className="text-muted-foreground">Navigate the Cambridge English learning path.</SheetDescription>
          </SheetHeader>
          <nav className="flex flex-1 flex-col overflow-y-auto bg-card px-3 py-4" aria-label="Main navigation">
            <p className="px-3 pb-2 font-mono text-[11px] uppercase tracking-widest text-primary/80 font-semibold">Explore</p>
            <button
              className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left text-sm font-medium text-foreground transition-colors hover:bg-secondary/80 rounded"
              onClick={goHome}
            >
              <Home aria-hidden="true" className="text-muted-foreground" />
              <span>Home</span>
            </button>
            <a
              href="/kids"
              className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left text-sm font-semibold text-amber-900 bg-amber-50 border border-amber-300 transition-colors hover:bg-amber-100 rounded my-1"
            >
              <span aria-hidden="true">🌟</span>
              <span>Wordshift Kids (Pre A1 – A2)</span>
            </a>
            <a
              href="/flashcards"
              className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left text-sm font-medium text-foreground transition-colors hover:bg-secondary/80 rounded"
            >
              <Layers aria-hidden="true" className="text-primary" />
              <span>Flashcards Visuales por Tema</span>
            </a>
            <button
              className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left text-sm font-medium text-foreground transition-colors hover:bg-secondary/80 rounded"
              onClick={() => {
                setMenuOpen(false)
                setDictOpen(true)
              }}
            >
              <BookA aria-hidden="true" className="text-primary" />
              <span>Dictionary & Audio</span>
            </button>
            <div className="my-4 border-t border-border" />
            <p className="px-3 pb-2 font-mono text-[11px] uppercase tracking-widest text-primary/80 font-semibold">Cambridge levels</p>
            {cefrLevels.map((item, position) => {
              const count = topicsForLevel(item.id).length
              const isCurrent = view === "level" && level === item.id
              return (
                <button
                  key={item.id}
                  className={`flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors rounded ${
                    isCurrent
                      ? "bg-secondary font-semibold text-primary border border-primary/20"
                      : "text-foreground hover:bg-secondary/80 font-medium"
                  }`}
                  onClick={() => openLevel(item.id)}
                  aria-current={isCurrent ? "page" : undefined}
                >
                  <span className={`flex size-8 shrink-0 items-center justify-center border font-mono text-[10px] font-semibold ${
                    isCurrent ? "border-primary bg-primary text-primary-foreground" : "border-border bg-secondary text-foreground"
                  }`}>
                    {item.code}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col text-left">
                    <strong className="truncate text-sm font-medium">{item.exam}</strong>
                    <span className="text-xs text-muted-foreground">{count > 0 ? `${count} topics` : `Stage ${position + 1}`}</span>
                  </span>
                  {count > 0 && <span className="size-2 rounded-full bg-primary" aria-label="Topics available" />}
                </button>
              )
            })}
            <div className="my-4 border-t border-border" />
            <p className="px-3 pb-2 font-mono text-[11px] uppercase tracking-widest text-primary/80 font-semibold">Extras</p>
            <button
              className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left text-sm font-medium text-foreground transition-colors hover:bg-secondary/80 rounded"
              onClick={openProgress}
            >
              <BarChart3 aria-hidden="true" className="text-muted-foreground" />
              <span>Progress</span>
            </button>
          </nav>
        </SheetContent>
      </Sheet>

      {view === "home" && (
        <div className="mx-auto flex max-w-6xl flex-col gap-14 px-5 py-12 md:px-8 md:py-20">
          <section className="grid gap-8 md:grid-cols-[1.4fr_1fr] md:items-end">
            <div className="flex flex-col gap-5">
              <p className="eyebrow">English practice by CEFR level & topic</p>
              <h1 className="max-w-3xl text-balance font-serif text-5xl leading-none tracking-tight md:text-7xl">
                Master English.<br />Topic by topic.
              </h1>
              <p className="max-w-xl text-pretty text-base leading-relaxed text-muted-foreground md:text-lg">
                Explore grammar & phonetics topics with clear explanations, native audio pronunciation, and interactive exercises.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-5 border-t border-border pt-5 md:border-l md:border-t-0 md:pl-8 md:pt-0">
              <Stat label="Sessions" value={`${progress.gamesPlayed}`} />
              <Stat label="Accuracy" value={`${accuracy(progress)}%`} />
              <Stat label="Levels" value={`${mastered}/${cefrLevels.length}`} />
            </div>
          </section>

          {user && <StudentExamsPanel />}

          <section className="flex flex-col gap-8" aria-labelledby="levels-title">
            <div className="flex items-end justify-between gap-5">
              <div>
                <p className="eyebrow">Cambridge English pathway</p>
                <h2 id="levels-title" className="mt-2 text-2xl font-semibold tracking-tight">
                  Select a level to explore topics
                </h2>
              </div>
              <span className="font-mono text-sm text-muted-foreground">Pre A1 – C2</span>
            </div>
            {bands.map((band) => (
              <div key={band.id} className="flex flex-col gap-4">
                <p className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">{band.label}</p>
                <div className="grid gap-4 sm:grid-cols-2 lg:gap-5">
                  {cefrLevels
                    .filter((item) => item.band === band.id)
                    .map((item) => {
                      const topicCount = topicsForLevel(item.id).length
                      const bestScore = progress.bestScores[item.id] ?? 0
                      return (
                        <button
                          key={item.id}
                          onClick={() => openLevel(item.id)}
                          className="level-card group text-left cursor-pointer"
                          aria-label={`Open ${item.code} ${item.exam}`}
                        >
                          <div className="flex items-center justify-between gap-4">
                            <span className="font-mono text-3xl font-semibold tracking-tight">{item.code}</span>
                            <span className="tag">
                              {topicCount > 0 ? `${topicCount} topics` : "Coming soon"}
                            </span>
                          </div>
                          <div className="flex flex-col gap-2">
                            <h3 className="text-xl font-semibold tracking-tight">{item.exam}</h3>
                            <p className="text-sm leading-relaxed text-muted-foreground">{item.description}</p>
                          </div>
                          <div className="mt-2 flex items-center justify-between">
                            <span className="text-xs text-muted-foreground font-mono">
                              {bestScore > 0 ? `Best score: ${bestScore}/10` : "No sessions yet"}
                            </span>
                            <span className="level-card-action">
                              Explore topics <ArrowRight aria-hidden="true" />
                            </span>
                          </div>
                        </button>
                      )
                    })}
                </div>
              </div>
            ))}
          </section>

          <footer className="flex flex-col justify-between gap-3 border-t border-border pt-5 text-sm text-muted-foreground md:flex-row">
            <p>Integrated with Oxford/Cambridge Dictionary API & Native Audio</p>
            <p>Progress saved automatically in Neon DB and local device.</p>
          </footer>
        </div>
      )}

      {view === "level" && (
        <div className="mx-auto flex max-w-6xl flex-col gap-10 px-5 py-10 md:px-8 md:py-16">
          <button className="button-back self-start" onClick={goHome}>
            <ArrowLeft aria-hidden="true" />
            All levels
          </button>
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="flex max-w-2xl flex-col gap-4">
              <p className="eyebrow">{levelInfo.band} · Cambridge English</p>
              <h1 className="text-balance font-serif text-5xl leading-none md:text-6xl">
                {levelInfo.code} {levelInfo.exam}
              </h1>
              <p className="leading-relaxed text-muted-foreground">{levelInfo.description}</p>
            </div>
            <div className="flex items-center gap-2 w-full md:w-80">
              <div className="relative w-full">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={topicSearch}
                  onChange={(e) => setTopicSearch(e.target.value)}
                  placeholder="Filter topics..."
                  className="input-field pl-9 w-full"
                />
              </div>
            </div>
          </div>

          <section className="flex flex-col gap-5" aria-labelledby="topic-list-title">
            <div className="flex items-end justify-between gap-5 border-b border-border pb-3">
              <h2 id="topic-list-title" className="text-2xl font-semibold tracking-tight">
                Topics ({filteredTopics.length})
              </h2>
              <span className="font-mono text-sm text-muted-foreground">
                Level {levelInfo.code}
              </span>
            </div>

            {loadingTopics ? (
              <div className="p-8 text-center text-muted-foreground font-mono text-sm">Loading topics…</div>
            ) : filteredTopics.length === 0 ? (
              <div className="border border-dashed border-border bg-card/60 p-12 text-center text-muted-foreground">
                No topics found matching &quot;{topicSearch}&quot;.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {filteredTopics.map((item, idx) => {
                  const isPhonetics = item.slug.includes("phonetics")
                  return (
                    <article
                      key={item.slug}
                      onClick={() => openTopicTheory(item)}
                      className={`group flex flex-col justify-between gap-4 border bg-card p-6 transition-all hover:border-primary hover:shadow-md cursor-pointer rounded-md ${
                        isPhonetics ? "border-primary/50 bg-primary/5" : "border-border"
                      }`}
                    >
                      <div className="flex items-start gap-4">
                        <span className="flex size-10 shrink-0 items-center justify-center border border-border bg-secondary font-mono text-xs font-bold text-muted-foreground group-hover:text-primary group-hover:border-primary transition-colors">
                          {isPhonetics ? <Volume2 size={16} /> : String(idx + 1).padStart(2, "0")}
                        </span>
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center gap-2">
                            <h3 className="text-lg font-semibold tracking-tight text-foreground group-hover:text-primary transition-colors">
                              {item.title}
                            </h3>
                          </div>
                          <p className="text-sm leading-relaxed text-muted-foreground line-clamp-2">
                            {item.description || item.focus}
                          </p>
                        </div>
                      </div>

                      <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-4">
                        <span className="tag text-xs">
                          {typeof item.exerciseCount === "number"
                            ? item.exerciseCount > 0
                              ? `${item.exerciseCount} ejercicios`
                              : "Solo teoría (sin ejercicios aún)"
                            : "Ver teoría y práctica"}
                        </span>
                        <span className="button-primary py-1 px-3 text-xs font-semibold flex items-center gap-1 group-hover:bg-primary/90">
                          Acceder <ArrowRight size={13} />
                        </span>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TOPIC THEORY & EXPLANATION SCREEN */}
      {view === "theory" && currentTopic && (
        <TopicTheory
          level={level}
          topic={currentTopic}
          isTeacher={user?.role === "teacher"}
          canUseAi={canUseAi}
          aiLockedReason={isPausedStudent ? "paused" : "guest"}
          onStartFlashcards={(tag) => {
            setSelectedPracticeTag(tag)
            setSessionError(null)
            setView("flashcards")
          }}
          onStartLivePractice={() => {
            if (canUseAi && currentTopic) {
              setSessionError(null)
              setLiveInitialMode("conversation")
              setLiveTargetPhrases(undefined)
              setView("live")
            }
          }}
          onStartPronunciationPractice={() => {
            if (canUseAi && currentTopic) {
              setSessionError(null)
              setLiveInitialMode("pronunciation")
              setLiveTargetPhrases(undefined)
              setView("live")
            }
          }}
          onTopicUpdated={(updated) => {
            setCurrentTopic(updated)
            if (updated.level && updated.level !== level) {
              setLevel(updated.level)
              void fetchLevelTopics(updated.level)
              if (typeof window !== "undefined") {
                window.history.pushState(null, "", `/${levelToSlug(updated.level)}/${updated.slug}`)
              }
            } else {
              setLevelTopics((prev) => prev.map((t) => (t.slug === updated.slug ? updated : t)))
            }
          }}
          onStartPractice={(tag) => void start(level, currentTopic, true, tag)}
          onBack={() => {
            setSessionError(null)
            setView("level")
            if (typeof window !== "undefined") {
              window.history.pushState(null, "", `/${levelToSlug(level)}`)
            }
          }}
          starting={starting}
          sessionError={sessionError}
        />
      )}

      {view === "flashcards" && currentTopic && (
        <FlashcardDeck
          level={level}
          topicSlug={currentTopic.slug}
          topicTitle={currentTopic.title}
          tag={selectedPracticeTag}
          onBack={() => setView("theory")}
        />
      )}

      {view === "live" && currentTopic && (
        canUseAi && user ? (
          <LiveVoicePractice
            level={level}
            topic={currentTopic}
            userName={user.name}
            initialMode={liveInitialMode}
            targetPhrases={liveTargetPhrases}
            photoContext={livePhotoContext}
            onBack={() => {
              setLivePhotoContext(null)
              setView(liveReturnView)
            }}
            onStartWrittenPractice={() => void start(level, currentTopic)}
          />
        ) : (
          <div className="mx-auto flex max-w-xl flex-col items-center gap-4 px-5 py-16 text-center">
            <Lock size={28} className="text-primary" />
            <h1 className="font-serif text-3xl">
              {isPausedStudent
                ? "Tu cuenta está pausada temporalmente"
                : "Práctica oral exclusiva para usuarios autorizados"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {isPausedStudent
                ? "Tu profesor pausó el acceso a las funciones con IA. Pedile que reactive tu cuenta desde el panel docente."
                : "Iniciá sesión con tu cuenta de alumno invitado o profesor para usar Gemini 4 Live."}
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              {!user && (
                <a href="/auth/sign-in" className="button-primary">
                  Iniciar sesión
                </a>
              )}
              <button type="button" onClick={() => setView("theory")} className="button-secondary">
                <ArrowLeft size={16} /> Volver a la teoría
              </button>
            </div>
          </div>
        )
      )}

      {view === "quiz" && !current && (
        <div className="mx-auto flex max-w-2xl flex-col gap-5 px-5 py-16 text-center items-center">
          <p className="eyebrow">{levelLabel(level)}</p>
          <h1 className="font-serif text-3xl">No hay ejercicios disponibles para este tema</h1>
          <p className="text-sm text-muted-foreground">
            Todavía no se cargaron ejercicios para <strong>{currentTopic?.title || "este tema"}</strong>.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button className="button-secondary" onClick={() => setView("theory")}>
              <ArrowLeft size={16} /> Volver a la teoría
            </button>
            <button className="button-secondary" onClick={() => setView("level")}>
              Ver todos los temas
            </button>
            {user?.role === "teacher" && (
              <a href="/teacher" className="button-primary">
                Generar ejercicios en Teacher Panel
              </a>
            )}
          </div>
        </div>
      )}

      {view === "quiz" && current && (
        <div className="mx-auto flex max-w-5xl flex-col gap-8 px-5 py-8 md:px-8 md:py-12">
          <div className="flex items-center justify-between gap-4">
            <button
              className="button-back"
              onClick={() => {
                if (roundId) {
                  void fetch("/api/practice/complete", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ roundId, score, abandoned: true }),
                  }).catch(() => {})
                }
                try {
                  window.sessionStorage.removeItem(ROUND_KEY)
                } catch {
                  /* ignore */
                }
                setRoundId(null)
                clearActiveSession()
                resetQuestionState()
                setView("theory")
              }}
            >
              <ArrowLeft aria-hidden="true" />
              Exit session
            </button>
            <div className="flex items-center gap-2">
              <span className="tag">{levelLabel(level)}</span>
              <span className="tag font-semibold">{currentTopic?.title || "Practice Topic"}</span>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex justify-between font-mono text-xs uppercase tracking-widest text-muted-foreground">
              <span>Question {index + 1} of {session.length}</span>
              <span>{score} correct</span>
            </div>
            <div className="h-1.5 bg-secondary overflow-hidden">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${((index + 1) / Math.max(session.length, 1)) * 100}%` }}
              />
            </div>
          </div>

          <section className="grid gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:gap-12">
            <div className="flex flex-col gap-5 border-t border-border pt-6">
              {isCambridgeReading && current.payload && "body" in current.payload ? (
                <CambridgeReadingCard
                  payload={current.payload as CambridgeReadingPayload}
                  prompt={current.prompt}
                />
              ) : (
                <>
                  <p className="eyebrow">
                    {currentType === "match_pairs"
                      ? "Conectar conceptos"
                      : currentType === "word_scramble"
                      ? "Armar la oración"
                      : currentType === "pronunciation"
                      ? "Entrenador de pronunciación"
                      : currentType === "cambridge_listening"
                      ? "Cambridge Trainer · Listening"
                      : currentType === "cambridge_writing"
                      ? "Cambridge Trainer · Writing"
                      : currentType === "cambridge_speaking"
                      ? "Cambridge Trainer · Speaking"
                      : isNativeOpen
                      ? "Write your answer"
                      : useWriteInput
                      ? "Modo Escritura · IA"
                      : "Complete the sentence"}
                  </p>
                  <h1 className="text-pretty font-serif text-3xl leading-snug md:text-4xl">
                    {current.prompt}
                  </h1>
                </>
              )}
              {current.media && <ExerciseMediaCard media={current.media} />}
              {useWriteInput && current.hint && (
                <div className="flex flex-col items-start gap-2">
                  <button
                    type="button"
                    onClick={() => setShowHint((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                  >
                    <HelpCircle size={14} aria-hidden="true" />
                    {showHint ? "Ocultar pista" : "Ver pista"}
                  </button>
                  {showHint && (
                    <p className="text-xs leading-relaxed text-muted-foreground border-l-2 border-primary/50 bg-secondary/50 px-3 py-2 rounded-r">
                      {current.hint}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3" role="group" aria-label="Answer area">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <p className="text-sm font-medium text-muted-foreground">
                  {currentType === "match_pairs"
                    ? "Conectá cada elemento con su pareja:"
                    : currentType === "word_scramble"
                    ? "Tocá las fichas en orden para armar la oración:"
                    : currentType === "pronunciation"
                    ? "Escuchá y practicá tu pronunciación en voz alta:"
                    : currentType === "cambridge_listening"
                    ? "Escuchá el audio y respondé las preguntas:"
                    : currentType === "cambridge_writing"
                    ? "Leé la consigna, verificá los puntos y redactá tu respuesta:"
                    : currentType === "cambridge_speaking"
                    ? "Practicá Speaking en voz alta siguiendo la consigna:"
                    : isCambridgeReading
                    ? "Elegí la opción correcta según el texto:"
                    : useWriteInput
                    ? "Escribí tu respuesta en inglés:"
                    : "Select the correct option:"}
                </p>

                {isInteractiveCustom ? (
                  <span className="tag text-[10px] font-mono">
                    {currentType === "match_pairs"
                      ? "Conectar pares · Interactivo"
                      : currentType === "word_scramble"
                      ? "Ordenar oración · Interactivo"
                      : currentType === "cambridge_listening"
                      ? "Listening · Solo audio"
                      : currentType === "cambridge_writing"
                      ? "Writing · Rúbrica Cambridge"
                      : currentType === "cambridge_speaking"
                      ? "Speaking · Voz"
                      : "Pronunciación · Voz"}
                  </span>
                ) : isCambridgeReading ? (
                  <span className="tag text-[10px] font-mono text-primary border-primary/40">
                    Cambridge Reading
                  </span>
                ) : !isNativeOpen ? (
                  <div
                    className="inline-flex items-center rounded border border-border bg-secondary/70 p-0.5 text-xs"
                    role="tablist"
                    aria-label="Answer input mode"
                  >
                    <button
                      type="button"
                      disabled={isAnswered}
                      onClick={() => {
                        setInputMode("options")
                        setEvalError(null)
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm font-medium transition-colors ${
                        !useWriteInput
                          ? "bg-card text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      } disabled:opacity-60`}
                    >
                      <ListChecks size={13} aria-hidden="true" />
                      Opciones
                    </button>
                    <button
                      type="button"
                      disabled={isAnswered || !canUseAi}
                      onClick={() => {
                        if (!canUseAi) return
                        setInputMode("write")
                        setEvalError(null)
                      }}
                      title={
                        isPausedStudent
                          ? "Tu cuenta está pausada temporalmente por tu profesor"
                          : !user
                          ? "Disponible solo para alumnos y profesores autorizados"
                          : "Escribí tu respuesta evaluada por Gemini Decision 2"
                      }
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm font-medium transition-colors ${
                        useWriteInput
                          ? "bg-card text-primary shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      } disabled:opacity-60`}
                    >
                      {canUseAi ? <Keyboard size={13} aria-hidden="true" /> : <Lock size={12} aria-hidden="true" />}
                      Modo Escritura (IA)
                    </button>
                  </div>
                ) : (
                  <span className="tag text-[10px] font-mono">
                    Respuesta abierta · Decision 2
                  </span>
                )}
              </div>

              {isInteractiveCustom ? (
                <>
                  {currentType === "match_pairs" && (
                    <MatchPairsExercise
                      question={current}
                      answered={interactiveResult !== null}
                      onComplete={completeInteractiveExercise}
                    />
                  )}
                  {currentType === "word_scramble" && (
                    <WordScrambleExercise
                      question={current}
                      answered={interactiveResult !== null}
                      onComplete={completeInteractiveExercise}
                    />
                  )}
                  {currentType === "pronunciation" && (
                    <PronunciationExercise
                      question={current}
                      answered={interactiveResult !== null}
                      canUseAi={canUseAi}
                      onOpenLivePronunciation={(phrase) => {
                        setLiveInitialMode("pronunciation")
                        setLiveTargetPhrases([phrase])
                        setView("live")
                      }}
                      onComplete={completeInteractiveExercise}
                    />
                  )}
                  {currentType === "cambridge_listening" &&
                    current.payload &&
                    "questions" in current.payload && (
                      <CambridgeListeningCard
                        key={current.id}
                        payload={current.payload as CambridgeListeningPayload}
                        onComplete={completeInteractiveExercise}
                      />
                    )}
                  {currentType === "cambridge_writing" &&
                    current.payload &&
                    "stimulusBody" in current.payload && (
                      <CambridgeWritingCard
                        key={current.id}
                        payload={current.payload as CambridgeWritingPayload}
                        exerciseId={current.id}
                        roundId={roundId}
                        level={level}
                        topicSlug={currentTopic?.slug ?? "general"}
                        canUseAi={canUseAi}
                        onComplete={completeInteractiveExercise}
                      />
                    )}
                  {currentType === "cambridge_speaking" &&
                    current.payload &&
                    "speakingMode" in current.payload && (
                      <CambridgeSpeakingCard
                        key={current.id}
                        payload={current.payload as CambridgeSpeakingPayload}
                        canUseAi={canUseAi}
                        onLaunchPhotoLive={(photoCtx) => {
                          setLiveInitialMode("photo_discussion")
                          setLivePhotoContext(photoCtx)
                          setLiveReturnView("quiz")
                          setView("live")
                        }}
                        onComplete={completeInteractiveExercise}
                      />
                    )}

                  {interactiveResult && (
                    <div className="mt-4 flex flex-col gap-4 border-l-2 border-primary bg-secondary/80 p-5 rounded-r">
                      <div>
                        <p className={`font-semibold ${interactiveResult.isCorrect ? "text-primary" : "text-destructive"}`}>
                          {interactiveResult.isCorrect ? "✓ ¡Excelente!" : "✗ Revisá la respuesta correcta"}
                        </p>
                        {!interactiveResult.isCorrect && (
                          <p className="mt-1 text-xs text-foreground">
                            <strong>Correcto:</strong> {interactiveResult.correctAnswer}
                          </p>
                        )}
                        <p className="mt-1 text-sm leading-relaxed text-foreground whitespace-pre-line">
                          {current.explanation}
                        </p>
                      </div>
                      <button className="button-primary self-start mt-1" onClick={next}>
                        {index === session.length - 1 ? "See results" : "Next question"}
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </>
              ) : !useWriteInput ? (
                <>
                  {current.options.map((option, optionIndex) => {
                    const state =
                      selected === null
                        ? "idle"
                        : optionIndex === current.answer
                        ? "correct"
                        : optionIndex === selected
                        ? "wrong"
                        : "muted"
                    return (
                      <button
                        key={`${optionIndex}-${option}`}
                        onClick={() => choose(optionIndex)}
                        disabled={selected !== null}
                        className={`answer answer-${state} group`}
                        aria-label={`Option ${String.fromCharCode(65 + optionIndex)}: ${option}`}
                      >
                        <span className="answer-key" aria-hidden="true">
                          {String.fromCharCode(65 + optionIndex)}
                        </span>
                        <span className="flex-1 text-left">{option}</span>
                        {state === "idle" && <ArrowRight className="shrink-0 text-muted-foreground" size={18} aria-hidden="true" />}
                        {state === "correct" && <Check className="shrink-0 text-primary" size={18} aria-hidden="true" />}
                        {state === "wrong" && <X className="shrink-0 text-destructive" size={18} aria-hidden="true" />}
                      </button>
                    )
                  })}

                  {selected !== null && (
                    <div className="mt-4 flex flex-col gap-4 border-l-2 border-primary bg-secondary/80 p-5 rounded-r">
                      <div>
                        <p className={`font-semibold ${selected === current.answer ? "text-primary" : "text-destructive"}`}>
                          {selected === current.answer ? "✓ Correct!" : "✗ Not quite."}
                        </p>
                        <p className="mt-1 text-sm leading-relaxed text-foreground whitespace-pre-line">
                          {current.explanation}
                        </p>
                        {selected !== current.answer && !aiExplanation && (
                          canUseAi ? (
                            <button
                              type="button"
                              onClick={requestAiExplanation}
                              disabled={loadingAiExplanation}
                              className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline disabled:opacity-60"
                            >
                              {loadingAiExplanation ? (
                                <>
                                  <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                                  Generando explicación personalizada…
                                </>
                              ) : (
                                <>
                                  <MessageSquareMore size={13} aria-hidden="true" />
                                  Explicame mi error con IA
                                </>
                              )}
                            </button>
                          ) : isPausedStudent ? (
                            <span className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                              <Lock size={12} aria-hidden="true" />
                              Explicaciones con IA pausadas por tu profesor
                            </span>
                          ) : (
                            <a
                              href="/auth/sign-in"
                              className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-primary"
                            >
                              <Lock size={12} aria-hidden="true" />
                              Iniciá sesión para explicaciones con IA
                            </a>
                          )
                        )}
                        {aiExplanation && (
                          <div className="mt-3 rounded border border-primary/25 bg-card p-3 text-xs leading-relaxed text-foreground">
                            <p className="font-semibold text-primary mb-1 flex items-center gap-1.5">
                              <Sparkles size={12} aria-hidden="true" /> Tutor IA
                            </p>
                            <p>{aiExplanation}</p>
                          </div>
                        )}
                        {current.word && (
                          <div className="mt-3 pt-3 border-t border-border/60 flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">Pronunciation:</span>
                            <AudioWordBadge word={current.word} />
                          </div>
                        )}
                      </div>
                      <button className="button-primary self-start mt-1" onClick={next}>
                        {index === session.length - 1 ? "See results" : "Next question"}
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </>
              ) : !canUseAi ? (
                <div className="flex flex-col gap-4 rounded border border-border bg-card p-5">
                  <div className="flex items-start gap-3">
                    <Lock size={18} className="shrink-0 text-primary mt-0.5" aria-hidden="true" />
                    <div className="flex flex-col gap-1">
                      <p className="text-sm font-semibold text-foreground">
                        {isPausedStudent
                          ? "Cuenta pausada temporalmente"
                          : "Ejercicio abierto con evaluación por IA"}
                      </p>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {isPausedStudent
                          ? "Tu profesor pausó tu acceso a ejercicios evaluados con IA. Pedile que lo reactive para responder este formato."
                          : "La corrección automática con Gemini Decision 2 está habilitada únicamente para alumnos y profesores autorizados."}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {!user && (
                      <a href="/auth/sign-in" className="button-primary">
                        Iniciar sesión
                      </a>
                    )}
                    <button type="button" onClick={next} className="button-secondary">
                      Saltar pregunta <ArrowRight size={15} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <form onSubmit={submitOpenAnswer} className="flex flex-col gap-3">
                    {current.prompt.includes("______") && (
                      <p className="text-xs text-muted-foreground">
                        Podés escribir solo la parte que falta o la oración completa en inglés.
                      </p>
                    )}
                    <textarea
                      rows={2}
                      value={typedAnswer}
                      onChange={(e) => setTypedAnswer(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault()
                          void submitOpenAnswer()
                        }
                      }}
                      disabled={isAnswered || evaluating}
                      maxLength={500}
                      placeholder="Type your English answer here..."
                      className="input-field min-h-20 resize-none p-3.5 text-base font-medium leading-relaxed"
                      aria-label="Your English answer"
                    />
                    {!currentEvaluation && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[11px] font-mono text-muted-foreground">
                          Enter para enviar · Shift+Enter salto de línea
                        </span>
                        <button
                          type="submit"
                          disabled={!typedAnswer.trim() || evaluating}
                          className="button-primary"
                        >
                          {evaluating ? (
                            <>
                              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                              Evaluando…
                            </>
                          ) : (
                            <>
                              <Send size={15} aria-hidden="true" />
                              Evaluar con IA
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </form>

                  {evalError && (
                    <div
                      role="alert"
                      className="border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
                    >
                      {evalError}
                    </div>
                  )}

                  {currentEvaluation && (
                    <div
                      aria-live="polite"
                      className={`mt-2 flex flex-col gap-4 border-l-2 bg-secondary/80 p-5 rounded-r ${
                        currentEvaluation.verdict === "correct"
                          ? "border-primary"
                          : currentEvaluation.verdict === "almost"
                          ? "border-amber-600"
                          : "border-destructive"
                      }`}
                    >
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p
                            className={`font-semibold ${
                              currentEvaluation.verdict === "correct"
                                ? "text-primary"
                                : currentEvaluation.verdict === "almost"
                                ? "text-amber-700"
                                : "text-destructive"
                            }`}
                          >
                            {currentEvaluation.verdict === "correct"
                              ? "✓ ¡Correcto!"
                              : currentEvaluation.verdict === "almost"
                              ? "≈ ¡Casi perfecto!"
                              : "✗ Revisá este detalle"}
                          </p>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="tag text-[10px] font-mono">
                              Puntaje: {currentEvaluation.score.toFixed(1)} / 3.0
                            </span>
                            {currentEvaluation.errorCategory !== "none" && (
                              <span className="tag text-[10px] font-mono">
                                {currentEvaluation.errorLabelEs}
                              </span>
                            )}
                          </div>
                        </div>

                        <p className="text-[11px] font-mono text-muted-foreground">
                          {currentEvaluation.source === "exact"
                            ? "Coincidencia exacta · 0 ms"
                            : `Decision 2 · Confianza ${Math.round(currentEvaluation.confidence * 100)}% · ${currentEvaluation.latencyMs} ms · 0 tokens salida`}
                        </p>
                      </div>

                      {(currentEvaluation.source !== "exact" || !currentEvaluation.isCorrect) && (
                        <div className="grid gap-2 rounded border border-border bg-card p-3 text-xs">
                          <div>
                            <span className="font-semibold text-muted-foreground">Tu respuesta: </span>
                            <span className="font-medium text-foreground">{typedAnswer}</span>
                          </div>
                          <div>
                            <span className="font-semibold text-primary">Respuesta modelo: </span>
                            <span className="font-medium text-foreground">{expectedModelAnswer}</span>
                          </div>
                          {current.acceptableAnswers && current.acceptableAnswers.length > 0 && (
                            <div className="text-[11px] text-muted-foreground">
                              También válido: {current.acceptableAnswers.slice(0, 2).join(" / ")}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex flex-col gap-1.5 text-sm leading-relaxed text-foreground">
                        <p className="font-medium">{currentEvaluation.errorTipEs}</p>
                        <p className="text-xs text-muted-foreground whitespace-pre-line">
                          {current.explanation}
                        </p>
                      </div>

                      {canUseAi && currentEvaluation.needsAiExplanation && !aiExplanation && (
                        <button
                          type="button"
                          onClick={requestAiExplanation}
                          disabled={loadingAiExplanation}
                          className="inline-flex items-center gap-1.5 self-start text-xs font-semibold text-primary hover:underline disabled:opacity-60"
                        >
                          {loadingAiExplanation ? (
                            <>
                              <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                              Generando explicación personalizada…
                            </>
                          ) : (
                            <>
                              <MessageSquareMore size={13} aria-hidden="true" />
                              Explicame mi error con IA
                            </>
                          )}
                        </button>
                      )}

                      {aiExplanation && (
                        <div className="rounded border border-primary/25 bg-card p-3 text-xs leading-relaxed text-foreground">
                          <p className="font-semibold text-primary mb-1 flex items-center gap-1.5">
                            <Sparkles size={12} aria-hidden="true" /> Explicación del tutor IA
                          </p>
                          <p>{aiExplanation}</p>
                        </div>
                      )}

                      {current.word && (
                        <div className="pt-2 border-t border-border/60 flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">Pronunciation:</span>
                          <AudioWordBadge word={current.word} />
                        </div>
                      )}

                      <button className="button-primary self-start mt-1" onClick={next}>
                        {index === session.length - 1 ? "See results" : "Next question"}
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      )}

      {view === "results" && (
        <div className="mx-auto flex max-w-5xl flex-col gap-10 px-5 py-10 md:px-8 md:py-16">
          <div className="grid gap-8 border-b border-border pb-10 md:grid-cols-[1fr_auto] md:items-end">
            <div className="flex flex-col gap-4">
              <p className="eyebrow">Session complete · {levelLabel(level)}</p>
              <h1 className="font-serif text-5xl leading-none md:text-7xl">
                {score}
                <span className="text-muted-foreground">/{session.length}</span>
              </h1>
              <p className="text-lg text-muted-foreground">
                {score >= session.length * 0.9
                  ? "Outstanding control of this topic!"
                  : score >= session.length * 0.7
                  ? "Strong result. Review the details below."
                  : "Keep practising—reviewing mistakes is key to improvement."}
              </p>
            </div>
            <Trophy className="text-primary" size={48} strokeWidth={1.25} aria-hidden="true" />
          </div>

          <div className="grid gap-5 sm:grid-cols-3">
            <Stat label="Score" value={`${score}/${session.length}`} />
            <Stat label="Accuracy" value={`${session.length > 0 ? Math.round((score / session.length) * 100) : 0}%`} />
            <Stat label="Level Personal Best" value={`${progress.bestScores[level] ?? score}/10`} />
          </div>

          {answers.some((item) => !item.correct) && (
            <section className="flex flex-col gap-4">
              <h2 className="text-xl font-semibold">Mistakes & Explanations</h2>
              {answers
                .filter((item) => !item.correct)
                .map((item, i) => {
                  const userAnswerText =
                    item.typedAnswer ?? item.question.options[item.selected] ?? "—"
                  const correctAnswerText =
                    item.question.expectedAnswer ?? item.question.options[item.question.answer] ?? "—"
                  return (
                    <div key={item.question.id || i} className="grid gap-2 border-t border-border py-4 md:grid-cols-[2rem_1fr_1fr]">
                      <span className="font-mono text-xs text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
                      <p className="font-serif text-lg">{item.question.prompt}</p>
                      <div className="text-sm leading-relaxed text-muted-foreground">
                        {item.evaluation && (
                          <div className="mb-1.5 flex flex-wrap gap-1.5">
                            <span className="tag text-[10px] font-mono">
                              {item.evaluation.errorLabelEs}
                            </span>
                            <span className="tag text-[10px] font-mono">
                              {item.evaluation.score.toFixed(1)}/3
                            </span>
                          </div>
                        )}
                        <p className="text-destructive">
                          <strong>Your answer:</strong> {userAnswerText}
                        </p>
                        <p className="text-foreground mt-1">
                          <strong>Correct:</strong> {correctAnswerText}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1 whitespace-pre-line">{item.question.explanation}</p>
                        {item.question.word && (
                          <div className="mt-2">
                            <AudioWordBadge word={item.question.word} />
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
            </section>
          )}

          <div className="flex flex-wrap gap-3">
            <button
              className="button-primary"
              onClick={() => start(level, currentTopic ?? undefined, true, selectedPracticeTag)}
            >
              <RotateCcw aria-hidden="true" />
              Try this topic again
            </button>
            <button className="button-secondary" onClick={() => setView("theory")}>
              Review {currentTopic?.title} Theory
            </button>
            <button className="button-secondary" onClick={() => setView("level")}>
              Back to {levelLabel(level)} topics
            </button>
            <button className="button-secondary" onClick={goHome}>
              All levels
            </button>
          </div>
        </div>
      )}

      {statsOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => event.target === event.currentTarget && setStatsOpen(false)}
        >
          <section className="modal-panel" role="dialog" aria-modal="true" aria-labelledby="progress-title">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="eyebrow">Your learning record</p>
                <h2 id="progress-title" className="mt-2 text-3xl font-semibold tracking-tight">
                  Progress
                </h2>
              </div>
              <button className="icon-button" onClick={() => setStatsOpen(false)} aria-label="Close progress">
                <X aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-6 border-y border-border py-6">
              <Stat label="Completed sessions" value={`${progress.gamesPlayed}`} />
              <Stat label="All-time accuracy" value={`${accuracy(progress)}%`} />
              <Stat label="Best streak" value={`${progress.bestStreak}`} />
              <Stat label="Best score" value={`${totalBest}/10`} />
            </div>

            <div className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold uppercase tracking-wider">Level bests</h3>
              {cefrLevels.map((item) => (
                <div className="flex items-center gap-3" key={item.id}>
                  <span className="w-28 font-mono text-xs truncate">
                    {item.code} {item.exam}
                  </span>
                  <div className="h-2 flex-1 bg-secondary">
                    <div className="h-full bg-primary" style={{ width: `${(progress.bestScores[item.id] ?? 0) * 10}%` }} />
                  </div>
                  <span className="w-10 text-right font-mono text-sm">{progress.bestScores[item.id] ?? 0}/10</span>
                </div>
              ))}
            </div>

            <div className="mt-auto flex flex-col gap-3 border-t border-border pt-6">
              {confirmReset ? (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-muted-foreground">This permanently clears all saved progress on this device.</p>
                  <div className="flex gap-3">
                    <button
                      className="button-danger"
                      onClick={() => {
                        resetProgress()
                        setProgress(initialProgress)
                        setConfirmReset(false)
                        setStatsOpen(false)
                        goHome()
                      }}
                    >
                      Delete everything
                    </button>
                    <button className="button-secondary" onClick={() => setConfirmReset(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button className="button-ghost self-start" onClick={() => setConfirmReset(true)}>
                  Reset progress
                </button>
              )}
            </div>
          </section>
        </div>
      )}

      {profileOpen && user && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/45 backdrop-blur-[2px] p-4"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingProfile && !linkingGoogle) {
              setProfileOpen(false)
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-dialog-title"
            className="w-full max-w-md rounded-lg border border-border bg-card p-6 text-card-foreground shadow-2xl flex flex-col gap-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="bg-primary/10 border border-primary/25 text-primary p-2.5 rounded-md shrink-0">
                  <UserRound size={18} />
                </span>
                <div className="flex flex-col gap-0.5 min-w-0">
                  <h2
                    id="profile-dialog-title"
                    className="font-serif text-xl font-semibold text-foreground leading-tight"
                  >
                    Mi perfil
                  </h2>
                  <p className="text-xs text-muted-foreground truncate">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!savingProfile && !linkingGoogle) setProfileOpen(false)
                }}
                disabled={savingProfile || linkingGoogle}
                className="icon-button size-8 shrink-0"
                aria-label="Cerrar perfil"
              >
                <X size={16} />
              </button>
            </div>

            {user.role === "student" && (user.tags?.length ?? 0) > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-primary">
                <span className="font-semibold">Sala asignada:</span>
                <span>{user.tags!.join(" · ")}</span>
              </div>
            )}

            <form onSubmit={saveProfileName} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">Nombre completo</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={profileNameDraft}
                  onChange={(e) => setProfileNameDraft(e.target.value)}
                  placeholder="Ej: Lara Christie"
                  className="input-field text-sm"
                  disabled={savingProfile || linkingGoogle}
                />
              </label>

              {profileFeedback && (
                <p
                  role={profileFeedback.error ? "alert" : "status"}
                  className={`rounded border-l-2 bg-secondary px-3 py-2 text-xs ${
                    profileFeedback.error
                      ? "border-destructive text-destructive"
                      : "border-primary text-primary"
                  }`}
                >
                  {profileFeedback.text}
                </p>
              )}

              <button
                type="submit"
                disabled={savingProfile || linkingGoogle}
                className="button-primary min-h-10 py-2 text-sm w-full"
              >
                {savingProfile ? "Guardando…" : "Guardar nombre"}
              </button>
            </form>

            <div className="flex flex-col gap-2.5 border-t border-border pt-4">
              <p className="text-xs text-muted-foreground leading-relaxed">
                ¿Querés entrar tanto con correo/contraseña como con Google? Vinculá tu cuenta de Google con el mismo correo.
              </p>
              <button
                type="button"
                onClick={() => void linkGoogleAccount()}
                disabled={savingProfile || linkingGoogle}
                className="button-secondary min-h-10 py-2 text-sm w-full"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z" />
                  <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A11 11 0 0 0 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52Z" />
                </svg>
                {linkingGoogle ? "Redirigiendo a Google…" : "Vincular cuenta de Google"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
