"use client"

import { useCallback, useEffect, useState } from "react"
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  Edit2,
  Filter,
  ImageIcon,
  Layers,
  Lightbulb,
  ListOrdered,
  Mail,
  Mic,
  MoveRight,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  UserRound,
  Users,
  Volume2,
  X,
} from "lucide-react"
import { cefrLevels, levelLabel, type CefrLevel, type QuestionMedia } from "@/lib/question-bank"
import {
  EXERCISE_TYPE_LABELS,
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
  type FlashcardPayload,
  type MatchPairItem,
  type MatchPairsPayload,
  type PronunciationPayload,
  type WordScramblePayload,
} from "@/lib/exercise-payloads"
import type { CaptureMode, ExerciseGenMode } from "@/lib/gemini"
import {
  EXERCISE_TRACKS,
  defaultTagsForLevel,
  getTrackMeta,
  type ExerciseTrackId,
} from "@/lib/exercise-tags"
import { AudioWordBadge } from "@/components/audio-word-badge"
import { TeacherMediaPicker } from "@/components/teacher-media-picker"
import {
  TeacherAudioSourcePicker,
  type ListeningAudioDraft,
} from "@/components/teacher-audio-source-picker"
import { TeacherExamBuilder } from "@/components/teacher-exam-builder"
import { TopicDiagramField } from "@/components/topic-diagram-field"
import { getDefaultTopicTheoryData, type TopicTheoryData } from "@/lib/topics"

type ConfirmDialogState = {
  title: string
  description: string
  highlight?: string
  consequences?: string[]
  confirmLabel: string
  onConfirm: () => Promise<void>
}

type Tab = "tracking" | "topics" | "exercises" | "exams" | "invitations"

type Invitation = {
  id: string
  email: string
  status: string
  createdAt: string
  acceptedAt: string | null
}

type Student = {
  userId: string
  email: string
  name: string | null
  status?: "active" | "paused"
  tags?: string[]
  joined: string
  sessions: number
  totalAnswers: number
  correctAnswers: number
  lastActivity: string | null
  lastLevel?: string | null
  examsSubmitted?: number
  avgExamPercent?: number | null
  examViolations?: number
}

type StudentDetail = {
  student: Student
  totalSessions: number
  totalAnswers: number
  correctAnswers: number
  accuracy: number
  rounds: Array<{
    id: string
    level: string
    topicSlug: string
    topicTitle: string
    status: string
    score: number | null
    total: number
    startedAt: string
    completedAt: string | null
  }>
  mistakes: Array<{
    id: string
    roundId: string
    prompt: string
    exerciseType?: string
    word?: string
    explanation?: string
    topicSlug?: string
    topicTitle?: string
    level?: string
    selectedAnswer: string
    correctAnswer: string
    evaluation?: {
      errorCategory?: string
      errorLabelEs?: string
      score?: number
    } | null
    answeredAt: string
    responseTimeMs?: number
  }>
  topicStats: Array<{
    topicSlug: string
    topicTitle: string
    level: string
    total: number
    correct: number
    accuracy: number
  }>
  speakingSessions?: Array<{
    id: string
    level: string
    topicSlug: string
    topicTitle: string
    missionTitle: string
    voiceName: string
    status: string
    durationSec: number
    turnCount: number
    transcript: Array<{ role: "user" | "model"; text: string; ts: number }>
    checklist: Array<{ id: string; labelEs: string; completed: boolean }>
    evaluation?: {
      missionCompleted?: boolean
      grammarScore?: number
      communicationScore?: number
      vocabularyScore?: number
      overallScore?: number
      errorLabelEs?: string
      errorTipEs?: string
    } | null
    startedAt: string
    completedAt: string | null
  }>
  errorPatterns?: Array<{
    category: string
    labelEs: string
    count: number
  }>
  examSubmissions?: Array<{
    id: string
    examId: string
    code: string
    title: string
    status: string
    earnedPoints: number
    totalPoints: number
    percentage: number
    gradeStatus: string
    violationsCount: number
    proctorEvents: Array<{ type: string; ts: string; detail?: string }>
    teacherFeedback: string | null
    startedAt: string
    submittedAt: string | null
  }>
}

type TopicItem = {
  id: string
  slug: string
  level: CefrLevel
  title: string
  description: string | null
  focus: string | null
  theory?: TopicTheoryData | null
  enabled: boolean
  sortOrder: number
  exerciseCount: number
}

type ExerciseItem = {
  id: string
  topicSlug: string
  level: string
  exerciseType?: ExerciseType
  prompt: string
  options: string[]
  correctAnswerIndex: number
  expectedAnswer?: string | null
  acceptableAnswers?: string[] | null
  hint?: string | null
  payload?: ExercisePayload | null
  mediaAssetId?: string | null
  media?: QuestionMedia | null
  explanation: string
  word: string | null
  phonetic: string | null
  spanishTranslation: string | null
  tags?: string[]
  difficulty: string
  createdBy: string
  createdAt: string
}

type PreviewExerciseItem = {
  localId: string
  selected: boolean
  topicSlug: string
  level: string
  exerciseType: ExerciseType
  prompt: string
  options: string[]
  correctAnswerIndex: number
  expectedAnswer: string | null
  acceptableAnswers: string[] | null
  hint: string | null
  payload: ExercisePayload | null
  mediaAssetId: string | null
  media: QuestionMedia | null
  explanation: string
  word: string
  phonetic: string
  spanishTranslation: string
  tags?: string[]
  difficulty: string
  createdBy: string
}

function formatDate(value: string | null) {
  if (!value) return "—"
  return new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
}

type BookCaptureImage = {
  id: string
  name: string
  mimeType: string
  dataBase64: string
  previewUrl: string
}

async function compressImageFileToInline(file: File): Promise<BookCaptureImage> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ""))
    reader.onerror = () => reject(new Error("No se pudo leer la imagen."))
    reader.readAsDataURL(file)
  })

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error("Archivo de imagen inválido."))
    el.src = dataUrl
  })

  const maxWidth = 1600
  const scale = img.width > maxWidth ? maxWidth / img.width : 1
  const targetW = Math.max(1, Math.round(img.width * scale))
  const targetH = Math.max(1, Math.round(img.height * scale))

  const canvas = document.createElement("canvas")
  canvas.width = targetW
  canvas.height = targetH
  const ctx = canvas.getContext("2d")
  if (!ctx) {
    const base64 = dataUrl.split(",")[1] ?? ""
    return {
      id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name || "captura.jpg",
      mimeType: file.type || "image/jpeg",
      dataBase64: base64,
      previewUrl: dataUrl,
    }
  }
  ctx.drawImage(img, 0, 0, targetW, targetH)
  const compressedDataUrl = canvas.toDataURL("image/jpeg", 0.85)
  const base64 = compressedDataUrl.split(",")[1] ?? ""
  return {
    id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: file.name || "captura.jpg",
    mimeType: "image/jpeg",
    dataBase64: base64,
    previewUrl: compressedDataUrl,
  }
}

function formatTime(value: string | null) {
  if (!value) return ""
  return new Date(value).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
}

function statusTag(status: string) {
  if (status === "pending") return <span className="tag">Pending</span>
  if (status === "accepted")
    return (
      <span className="tag" style={{ color: "var(--primary)", borderColor: "var(--primary)" }}>
        Accepted
      </span>
    )
  return (
    <span className="tag" style={{ color: "var(--destructive)", borderColor: "var(--destructive)" }}>
      Revoked
    </span>
  )
}

export function TeacherDashboard({ teacherEmail }: { teacherEmail: string }) {
  const [activeTab, setActiveTab] = useState<Tab>("tracking")

  // Tracking tab state
  const [students, setStudents] = useState<Student[]>([])
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null)
  const [studentDetail, setStudentDetail] = useState<StudentDetail | null>(null)
  const [loadingStudentDetail, setLoadingStudentDetail] = useState(false)
  const [expandedSpeakingId, setExpandedSpeakingId] = useState<string | null>(null)
  const [studentSearch, setStudentSearch] = useState("")
  const [studentStatusFilter, setStudentStatusFilter] = useState<"all" | "active" | "paused">("all")
  const [studentRiskFilter, setStudentRiskFilter] = useState<
    "all" | "low_accuracy" | "inactive_7d" | "proctor_alerts"
  >("all")
  const [studentTagFilter, setStudentTagFilter] = useState<string>("all")
  const [tagModalStudent, setTagModalStudent] = useState<Pick<
    Student,
    "userId" | "email" | "name" | "tags"
  > | null>(null)
  const [tagDraftList, setTagDraftList] = useState<string[]>([])
  const [tagInputValue, setTagInputValue] = useState("")
  const [savingTags, setSavingTags] = useState(false)
  const [studentSort, setStudentSort] = useState<
    "recent" | "accuracy_desc" | "accuracy_asc" | "sessions_desc" | "name_asc"
  >("recent")
  const [detailLevelFilter, setDetailLevelFilter] = useState<string>("all")
  const [detailTypeFilter, setDetailTypeFilter] = useState<string>("all")
  const [detailDateRange, setDetailDateRange] = useState<"all" | "7d" | "30d">("all")
  const [expandedExamSubId, setExpandedExamSubId] = useState<string | null>(null)
  
  // Topics tab state
  const [topics, setTopics] = useState<TopicItem[]>([])
  const [topicLevelFilter, setTopicLevelFilter] = useState<CefrLevel | "all">("all")
  const [topicSearch, setTopicSearch] = useState("")
  const [editingTopic, setEditingTopic] = useState<TopicItem | null>(null)
  const [creatingTopic, setCreatingTopic] = useState(false)
  const [movingTopic, setMovingTopic] = useState<TopicItem | null>(null)
  const [moveTargetLevel, setMoveTargetLevel] = useState<CefrLevel>("a1-movers")
  const [topicFormTab, setTopicFormTab] = useState<"general" | "theory">("general")
  const [generatingTheory, setGeneratingTheory] = useState(false)
  const [topicForm, setTopicForm] = useState({
    title: "",
    slug: "",
    level: "pre-a1-starters" as CefrLevel,
    description: "",
    focus: "",
    concept: "",
    imageUrl: "",
    imageCaption: "",
    formula: [] as Array<{ label: string; text: string }>,
    examples: [] as Array<{ en: string; es: string; tip?: string }>,
    tips: [] as string[],
    keyWords: "",
  })

  // Theory Form Helpers
  function addTopicFormula() {
    setTopicForm((prev) => ({
      ...prev,
      formula: [...prev.formula, { label: "RULE", text: "" }],
    }))
  }
  function updateTopicFormula(index: number, field: "label" | "text", val: string) {
    setTopicForm((prev) => {
      const updated = [...prev.formula]
      updated[index] = { ...updated[index], [field]: val }
      return { ...prev, formula: updated }
    })
  }
  function removeTopicFormula(index: number) {
    setTopicForm((prev) => ({
      ...prev,
      formula: prev.formula.filter((_, i) => i !== index),
    }))
  }

  function addTopicExample() {
    setTopicForm((prev) => ({
      ...prev,
      examples: [...prev.examples, { en: "", es: "", tip: "" }],
    }))
  }
  function updateTopicExample(index: number, field: "en" | "es" | "tip", val: string) {
    setTopicForm((prev) => {
      const updated = [...prev.examples]
      updated[index] = { ...updated[index], [field]: val }
      return { ...prev, examples: updated }
    })
  }
  function removeTopicExample(index: number) {
    setTopicForm((prev) => ({
      ...prev,
      examples: prev.examples.filter((_, i) => i !== index),
    }))
  }

  function addTopicTip() {
    setTopicForm((prev) => ({
      ...prev,
      tips: [...prev.tips, ""],
    }))
  }
  function updateTopicTip(index: number, val: string) {
    setTopicForm((prev) => {
      const updated = [...prev.tips]
      updated[index] = val
      return { ...prev, tips: updated }
    })
  }
  function removeTopicTip(index: number) {
    setTopicForm((prev) => ({
      ...prev,
      tips: prev.tips.filter((_, i) => i !== index),
    }))
  }

  function openCreateTopic() {
    const defaultLvl: CefrLevel = "pre-a1-starters"
    setEditingTopic(null)
    setTopicFormTab("general")
    setTopicForm({
      title: "",
      slug: "",
      level: defaultLvl,
      description: "",
      focus: "",
      concept: "",
      imageUrl: "",
      imageCaption: "",
      formula: [{ label: "AFIRMATIVO / AFFIRMATIVE", text: "" }],
      examples: [{ en: "", es: "", tip: "" }],
      tips: [""],
      keyWords: "",
    })
    setCreatingTopic(true)
  }

  function openEditTopic(t: TopicItem) {
    const topicDef: import("@/lib/topics").TopicDef = {
      slug: t.slug,
      level: t.level,
      title: t.title,
      description: t.description ?? "",
      focus: t.focus ?? "",
      theory: t.theory,
      enabled: t.enabled,
    }
    const currentTheory = t.theory || getDefaultTopicTheoryData(topicDef, t.level)
    setEditingTopic(t)
    setTopicFormTab("general")
    setTopicForm({
      title: t.title,
      slug: t.slug,
      level: t.level,
      description: t.description ?? "",
      focus: t.focus ?? "",
      concept: currentTheory.concept || "",
      imageUrl: currentTheory.imageUrl || "",
      imageCaption: currentTheory.imageCaption || "",
      formula: currentTheory.formula ? [...currentTheory.formula] : [{ label: "AFIRMATIVO", text: "" }],
      examples: currentTheory.examples ? [...currentTheory.examples] : [{ en: "", es: "", tip: "" }],
      tips: currentTheory.tips ? [...currentTheory.tips] : [""],
      keyWords: (currentTheory.keyWords || []).join(", "),
    })
  }

  // Exercises tab state
  const [exerciseLevel, setExerciseLevel] = useState<CefrLevel>("pre-a1-starters")
  const [selectedTopicSlug, setSelectedTopicSlug] = useState<string>("")
  const [exercisesList, setExercisesList] = useState<ExerciseItem[]>([])
  const [loadingExercises, setLoadingExercises] = useState(false)
  const [creatingExercise, setCreatingExercise] = useState(false)
  const [editingExercise, setEditingExercise] = useState<ExerciseItem | null>(null)
  const [generatingAi, setGeneratingAi] = useState(false)
  const [curatingMedia, setCuratingMedia] = useState(false)
  const [mediaPickerExercise, setMediaPickerExercise] = useState<ExerciseItem | null>(null)
  const [aiCount, setAiCount] = useState(5)
  const [aiMode, setAiMode] = useState<ExerciseGenMode>("interactive_mix")
  const [aiTier, setAiTier] = useState<"heavy" | "lightweight">("heavy")
  const [teacherNotes, setTeacherNotes] = useState("")
  const [exerciseTheme, setExerciseTheme] = useState("")
  const [genTrackTag, setGenTrackTag] = useState<ExerciseTrackId>("kids")
  const [manualTrackTag, setManualTrackTag] = useState<ExerciseTrackId>("kids")
  const [bankTagFilter, setBankTagFilter] = useState<string>("all")

  useEffect(() => {
    const def = defaultTagsForLevel(exerciseLevel)[0]
    setGenTrackTag(def)
  }, [exerciseLevel])
  const quickExerciseThemes = [
    "Animales",
    "Comida",
    "Familia",
    "Escuela",
    "Casa",
    "Deportes",
    "Ropa",
    "Viajes",
  ] as const

  function toggleQuickExerciseTheme(label: string) {
    setExerciseTheme((prev) => {
      const parts = prev
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean)
      const targetLower = label.toLowerCase()
      const exists = parts.some((p) => p.toLowerCase() === targetLower)
      if (exists) {
        return parts.filter((p) => p.toLowerCase() !== targetLower).join(", ")
      }
      return [...parts, label].join(", ").slice(0, 250)
    })
  }
  const [captureMode, setCaptureMode] = useState<CaptureMode>("digitize")
  const [bookImages, setBookImages] = useState<BookCaptureImage[]>([])
  const [draggingBookImages, setDraggingBookImages] = useState(false)
  const [previewBeforeSave, setPreviewBeforeSave] = useState(true)
  const [previewItems, setPreviewItems] = useState<PreviewExerciseItem[]>([])
  const [previewMeta, setPreviewMeta] = useState<{ modelUsed?: string; qaText?: string } | null>(null)
  const [lastRequestedCount, setLastRequestedCount] = useState(5)
  const [regeneratingPreviewId, setRegeneratingPreviewId] = useState<string | null>(null)
  const [fillingMissing, setFillingMissing] = useState(false)
  const [savingPreview, setSavingPreview] = useState(false)
  const [listeningDraft, setListeningDraft] = useState<ListeningAudioDraft>({
    audioSource: "recording",
    audioUrl: "",
    youtubeUrl: "",
    youtubeVideoId: "",
    maxPlays: 2,
    transcript: "",
  })
  const [speakingModeDraft, setSpeakingModeDraft] = useState<"guided_choices" | "photo_discussion">(
    "guided_choices",
  )
  const [speakingPhotoUrl, setSpeakingPhotoUrl] = useState("")
  const [uploadingSpeakingPhoto, setUploadingSpeakingPhoto] = useState(false)
  const [exerciseForm, setExerciseForm] = useState({
    exerciseType: "multiple_choice" as ExerciseType,
    prompt: "",
    option0: "",
    option1: "",
    option2: "",
    option3: "",
    correctAnswerIndex: 0,
    expectedAnswer: "",
    acceptableAnswersText: "",
    hint: "",
    explanation: "",
    word: "",
    phonetic: "",
    spanishTranslation: "",
    difficulty: "medium",
    // Flashcard fields
    fcFront: "",
    fcBack: "",
    fcExampleEn: "",
    fcExampleEs: "",
    // Match Pairs fields
    mpPairKind: "en_es" as "en_es" | "grammar" | "sentence_halves",
    mpPairs: [
      { id: "pair_1", left: "", right: "", emoji: "" },
      { id: "pair_2", left: "", right: "", emoji: "" },
      { id: "pair_3", left: "", right: "", emoji: "" },
      { id: "pair_4", left: "", right: "", emoji: "" },
    ] as MatchPairItem[],
    // Word Scramble fields
    wsTargetSentence: "",
    wsSpanishClue: "",
    // Pronunciation fields
    prTargetPhrase: "",
    prFocusSound: "",
    prSlowTipsEs: "",
    // Cambridge Reading fields
    crPartLabel: "Reading Part 1",
    crArtifactType: "phone_sms" as CambridgeReadingArtifactType,
    crArtifactTitle: "",
    crSender: "",
    crRecipient: "",
    crSubject: "",
    crBody: "",
    crFooterNote: "",
    crQuestionStem: "",
    // Cambridge Listening fields
    clPartLabel: "Listening Part 1",
    clAudioDraft: {
      audioSource: "upload",
      audioUrl: "",
      youtubeUrl: "",
      youtubeVideoId: "",
      maxPlays: 2,
      transcript: "",
    } as ListeningAudioDraft,
    clQuestions: [
      { id: "q_1", prompt: "", options: ["", "", ""], correctAnswerIndex: 0, explanation: "" },
    ] as CambridgeListeningQuestion[],
    // Cambridge Writing fields
    cwPartLabel: "Writing Part 1",
    cwTaskKind: "email" as CambridgeWritingPayload["taskKind"],
    cwStimulusTitle: "",
    cwStimulusSender: "",
    cwStimulusBody: "",
    cwAnnotationsText: "",
    cwChecklistText: "",
    cwMinWords: 80,
    cwMaxWords: 120,
    cwModelAnswer: "",
    // Cambridge Speaking fields
    csPartLabel: "Speaking Part 1",
    csSpeakingMode: "guided_choices" as "guided_choices" | "photo_discussion",
    csImageUrl: "",
    csVisualAnalysis: "",
    csRememberTipsText: "",
    csStarterPhrasesText: "",
    csFollowUpText: "",
    csTurns: [
      { id: "turn_1", question: "", options: ["", "", ""], correctIndex: 0, explanation: "" },
    ] as CambridgeSpeakingTurn[],
  })

  // Invitations tab state
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [inviteEmail, setInviteEmail] = useState("")

  // Common UI state
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [confirmingAction, setConfirmingAction] = useState(false)

  useEffect(() => {
    if (!confirmDialog || confirmingAction) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setConfirmDialog(null)
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [confirmDialog, confirmingAction])

  useEffect(() => {
    if (!tagModalStudent || savingTags) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTagModalStudent(null)
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [tagModalStudent, savingTags])

  // Fetch initial data
  const refreshStudentsAndInvites = useCallback(async () => {
    try {
      const res = await fetch("/api/teacher/students")
      if (res.ok) {
        const data = await res.json()
        setInvitations(data.invitations ?? [])
        setStudents(data.students ?? [])
      }
    } catch (e) {
      console.error(e)
    }
  }, [])

  const refreshTopics = useCallback(async () => {
    try {
      const res = await fetch("/api/teacher/topics")
      if (res.ok) {
        const data = await res.json()
        setTopics(data.topics ?? [])
      }
    } catch (e) {
      console.error(e)
    }
  }, [])

  useEffect(() => {
    async function init() {
      setLoading(true)
      await Promise.all([refreshStudentsAndInvites(), refreshTopics()])
      setLoading(false)
    }
    void init()
  }, [refreshStudentsAndInvites, refreshTopics])

  // Keep selectedTopicSlug synchronized with the currently selected CEFR level
  useEffect(() => {
    const matching = topics.filter((t) => t.level === exerciseLevel)
    if (matching.length === 0) {
      if (selectedTopicSlug !== "") setSelectedTopicSlug("")
      return
    }
    if (!matching.some((t) => t.slug === selectedTopicSlug)) {
      setSelectedTopicSlug(matching[0].slug)
    }
  }, [exerciseLevel, topics, selectedTopicSlug])

  // Fetch exercises when topic changes
  const fetchExercisesForTopic = useCallback(async (slug: string, lvl: CefrLevel) => {
    if (!slug) return
    setLoadingExercises(true)
    try {
      const res = await fetch(`/api/teacher/exercises?topicSlug=${slug}&level=${lvl}`)
      if (res.ok) {
        const data = await res.json()
        setExercisesList(data.exercises ?? [])
      }
    } catch (e) {
      console.error(e)
    } finally {
      setLoadingExercises(false)
    }
  }, [])

  useEffect(() => {
    if (selectedTopicSlug) {
      void fetchExercisesForTopic(selectedTopicSlug, exerciseLevel)
    } else {
      setExercisesList([])
    }
  }, [selectedTopicSlug, exerciseLevel, fetchExercisesForTopic])

  // Student details fetcher
  async function inspectStudent(studentId: string) {
    setSelectedStudentId(studentId)
    setExpandedSpeakingId(null)
    setLoadingStudentDetail(true)
    try {
      const res = await fetch(`/api/teacher/students/${studentId}`)
      if (res.ok) {
        const data = await res.json()
        setStudentDetail(data)
      }
    } catch (e) {
      console.error(e)
    } finally {
      setLoadingStudentDetail(false)
    }
  }

  // Invitation actions
  async function invite(event: React.FormEvent) {
    event.preventDefault()
    setMessage(null)
    setBusy(true)
    try {
      const response = await fetch("/api/teacher/invite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: inviteEmail }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setMessage({ text: data.error ?? "Could not send the invitation.", error: true })
        return
      }
      setMessage({
        text: data.linkedExisting
          ? `${inviteEmail} ya tenía cuenta y fue vinculado directamente a tu lista.`
          : data.reinvited
          ? `${inviteEmail} was invited again. Share the sign-up link.`
          : `${inviteEmail} was invited successfully.`,
      })
      setInviteEmail("")
      await refreshStudentsAndInvites()
    } finally {
      setBusy(false)
    }
  }

  async function revoke(invitationId: string) {
    setBusy(true)
    try {
      const response = await fetch("/api/teacher/revoke", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ invitationId }),
      })
      if (response.ok) await refreshStudentsAndInvites()
    } finally {
      setBusy(false)
    }
  }

  async function reinvite(email: string) {
    setBusy(true)
    setMessage(null)
    try {
      const response = await fetch("/api/teacher/invite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setMessage({ text: data.error ?? "Could not re-invite student.", error: true })
        return
      }
      setMessage({
        text: data.linkedExisting
          ? `${email} ya tenía cuenta y fue vinculado directamente a tu lista.`
          : `${email} re-invited (status: pending).`,
      })
      await refreshStudentsAndInvites()
    } finally {
      setBusy(false)
    }
  }

  async function toggleStudentStatus(student: Pick<Student, "userId" | "email" | "name" | "status">) {
    const currentStatus = student.status === "paused" ? "paused" : "active"
    const nextStatus = currentStatus === "paused" ? "active" : "paused"
    setBusy(true)
    setMessage(null)
    try {
      const res = await fetch(`/api/teacher/students/${student.userId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setMessage({ text: data.error ?? "Failed to update student status.", error: true })
        return
      }
      setStudents((prev) =>
        prev.map((s) => (s.userId === student.userId ? { ...s, status: nextStatus } : s)),
      )
      setStudentDetail((prev) =>
        prev && prev.student.userId === student.userId
          ? { ...prev, student: { ...prev.student, status: nextStatus } }
          : prev,
      )
      setMessage({
        text:
          nextStatus === "paused"
            ? `${student.name || student.email} was paused (AI features disabled).`
            : `${student.name || student.email} was reactivated.`,
      })
    } finally {
      setBusy(false)
    }
  }

  function deleteStudent(student: Pick<Student, "userId" | "email" | "name">) {
    const label = student.name || student.email
    setConfirmDialog({
      title: "Eliminar alumno de tu lista",
      highlight: student.name ? `${label} (${student.email})` : student.email,
      description: "Esta acción no se puede deshacer y eliminará los siguientes datos:",
      consequences: [
        "Su perfil de alumno en tu panel.",
        "Su historial de práctica vinculado a tu lista.",
        "Su invitación activa quedará revocada.",
      ],
      confirmLabel: "Sí, eliminar alumno",
      onConfirm: async () => {
        setBusy(true)
        setMessage(null)
        try {
          const res = await fetch(`/api/teacher/students/${student.userId}`, {
            method: "DELETE",
          })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) {
            setMessage({ text: data.error ?? "No se pudo eliminar el alumno.", error: true })
            return
          }
          if (selectedStudentId === student.userId) {
            setSelectedStudentId(null)
            setStudentDetail(null)
          }
          setMessage({ text: `Alumno ${student.email} eliminado de tu lista.` })
          await refreshStudentsAndInvites()
        } finally {
          setBusy(false)
        }
      },
    })
  }

  function openTagModal(student: Pick<Student, "userId" | "email" | "name" | "tags">) {
    setTagModalStudent(student)
    setTagDraftList([...(student.tags ?? [])])
    setTagInputValue("")
  }

  function addDraftTag(raw: string) {
    const clean = raw.replace(/\s+/g, " ").trim().slice(0, 40)
    if (!clean) return
    setTagDraftList((prev) => {
      if (prev.length >= 8) return prev
      if (prev.some((t) => t.toLowerCase() === clean.toLowerCase())) return prev
      return [...prev, clean]
    })
  }

  function toggleDraftTag(label: string) {
    const clean = label.replace(/\s+/g, " ").trim().slice(0, 40)
    if (!clean) return
    setTagDraftList((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === clean.toLowerCase())
      if (exists) {
        return prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())
      }
      if (prev.length >= 8) return prev
      return [...prev, clean]
    })
  }

  async function saveStudentTags() {
    if (!tagModalStudent || savingTags) return
    const pendingInput = tagInputValue.replace(/\s+/g, " ").trim().slice(0, 40)
    const finalTags = [...tagDraftList]
    if (
      pendingInput &&
      finalTags.length < 8 &&
      !finalTags.some((t) => t.toLowerCase() === pendingInput.toLowerCase())
    ) {
      finalTags.push(pendingInput)
    }

    setSavingTags(true)
    setMessage(null)
    try {
      const res = await fetch(`/api/teacher/students/${tagModalStudent.userId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tags: finalTags }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        tags?: string[]
      }
      if (!res.ok) {
        setMessage({ text: data.error ?? "No se pudieron guardar los cursos/tags.", error: true })
        return
      }
      const savedTags = Array.isArray(data.tags) ? data.tags : finalTags
      const targetUserId = tagModalStudent.userId
      setStudents((prev) =>
        prev.map((s) => (s.userId === targetUserId ? { ...s, tags: savedTags } : s)),
      )
      setStudentDetail((prev) =>
        prev && prev.student.userId === targetUserId
          ? { ...prev, student: { ...prev.student, tags: savedTags } }
          : prev,
      )
      setMessage({
        text: `Cursos/tags actualizados para ${tagModalStudent.name || tagModalStudent.email}.`,
      })
      setTagModalStudent(null)
      setTagInputValue("")
    } catch {
      setMessage({ text: "Error de red al guardar cursos/tags.", error: true })
    } finally {
      setSavingTags(false)
    }
  }

  // Topic actions
  async function generateTopicTheoryWithAi() {
    if (!topicForm.title.trim()) {
      setMessage({ text: "Primero escribí el título del tema.", error: true })
      return
    }
    setGeneratingTheory(true)
    setMessage(null)
    try {
      const res = await fetch("/api/teacher/topics/generate-theory", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: editingTopic?.id,
          slug: topicForm.slug.trim() || editingTopic?.slug,
          level: topicForm.level,
          title: topicForm.title.trim(),
          description: topicForm.description.trim(),
          focus: topicForm.focus.trim(),
          save: false,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.theory) {
        throw new Error(data.error ?? "No se pudo generar la teoría.")
      }
      const th = data.theory as TopicTheoryData
      setTopicForm((prev) => ({
        ...prev,
        concept: th.concept ?? prev.concept,
        formula: Array.isArray(th.formula) && th.formula.length > 0 ? th.formula : prev.formula,
        examples: Array.isArray(th.examples) && th.examples.length > 0 ? th.examples : prev.examples,
        tips: Array.isArray(th.tips) && th.tips.length > 0 ? th.tips : prev.tips,
        keyWords: Array.isArray(th.keyWords) ? th.keyWords.join(", ") : prev.keyWords,
      }))
      setMessage({
        text: `✓ Teoría generada con ${data.modelUsed ?? "gemini-helium"}${
          data.qa?.passed ? " (QA Decision-2 aprobado)" : " (revisar antes de guardar)"
        }. Revisala y hacé clic en Guardar.`,
      })
    } catch (err) {
      setMessage({
        text: err instanceof Error ? err.message : "Error generando teoría con IA.",
        error: true,
      })
    } finally {
      setGeneratingTheory(false)
    }
  }

  async function saveTopic(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMessage(null)

    const cleanedKeywords = topicForm.keyWords
      .split(",")
      .map((w) => w.trim().toLowerCase())
      .filter((w) => w.length > 0)

    const theoryPayload: TopicTheoryData = {
      concept: topicForm.concept.trim(),
      imageUrl: topicForm.imageUrl.trim() || undefined,
      imageCaption: topicForm.imageCaption.trim() || undefined,
      formula: topicForm.formula.filter((f) => f.label.trim() && f.text.trim()),
      examples: topicForm.examples.filter((e) => e.en.trim()),
      tips: topicForm.tips.filter((t) => t.trim()),
      keyWords: cleanedKeywords,
    }

    try {
      if (editingTopic) {
        const res = await fetch("/api/teacher/topics", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            id: editingTopic.id,
            slug: editingTopic.slug,
            level: editingTopic.level,
            title: topicForm.title.trim(),
            description: topicForm.description.trim(),
            focus: topicForm.focus.trim(),
            newLevel: topicForm.level !== editingTopic.level ? topicForm.level : undefined,
            theory: theoryPayload,
          }),
        })
        if (!res.ok) throw new Error("Failed to update topic")
        setMessage({ text: "Tema y su teoría actualizados exitosamente." })
      } else {
        const res = await fetch("/api/teacher/topics", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            title: topicForm.title.trim(),
            slug: topicForm.slug.trim(),
            level: topicForm.level,
            description: topicForm.description.trim(),
            focus: topicForm.focus.trim(),
            theory: theoryPayload,
          }),
        })
        if (!res.ok) throw new Error("Failed to create topic")
        setMessage({ text: "Nuevo tema creado exitosamente con su teoría." })
      }
      setEditingTopic(null)
      setCreatingTopic(false)
      await refreshTopics()
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Error al guardar el tema", error: true })
    } finally {
      setBusy(false)
    }
  }

  function deleteTopic(id: string) {
    const target = topics.find((t) => t.id === id)
    setConfirmDialog({
      title: "Eliminar tema",
      highlight: target ? target.title : undefined,
      description:
        "Esta acción eliminará el tema seleccionado y todos sus ejercicios asociados del banco.",
      confirmLabel: "Sí, eliminar tema",
      onConfirm: async () => {
        setBusy(true)
        try {
          const res = await fetch(`/api/teacher/topics?id=${id}`, { method: "DELETE" })
          if (res.ok) {
            setMessage({ text: "Tema eliminado correctamente." })
            await refreshTopics()
          } else {
            const data = await res.json().catch(() => ({}))
            setMessage({ text: data.error ?? "No se pudo eliminar el tema.", error: true })
          }
        } finally {
          setBusy(false)
        }
      },
    })
  }

  async function submitMoveTopic() {
    if (!movingTopic) return
    setBusy(true)
    try {
      const res = await fetch("/api/teacher/topics", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: movingTopic.id, newLevel: moveTargetLevel }),
      })
      if (res.ok) {
        setMessage({ text: `Topic moved to ${levelLabel(moveTargetLevel)}.` })
        setMovingTopic(null)
        await refreshTopics()
      }
    } finally {
      setBusy(false)
    }
  }

  // Exercise actions
  function resetExerciseForm() {
    setManualTrackTag(defaultTagsForLevel(exerciseLevel)[0])
    setExerciseForm({
      exerciseType: "multiple_choice",
      prompt: "",
      option0: "",
      option1: "",
      option2: "",
      option3: "",
      correctAnswerIndex: 0,
      expectedAnswer: "",
      acceptableAnswersText: "",
      hint: "",
      explanation: "",
      word: "",
      phonetic: "",
      spanishTranslation: "",
      difficulty: "medium",
      fcFront: "",
      fcBack: "",
      fcExampleEn: "",
      fcExampleEs: "",
      mpPairKind: "en_es",
      mpPairs: [
        { id: "pair_1", left: "", right: "", emoji: "" },
        { id: "pair_2", left: "", right: "", emoji: "" },
        { id: "pair_3", left: "", right: "", emoji: "" },
        { id: "pair_4", left: "", right: "", emoji: "" },
      ],
      wsTargetSentence: "",
      wsSpanishClue: "",
      prTargetPhrase: "",
      prFocusSound: "",
      prSlowTipsEs: "",
      crPartLabel: "Reading Part 1",
      crArtifactType: "phone_sms",
      crArtifactTitle: "",
      crSender: "",
      crRecipient: "",
      crSubject: "",
      crBody: "",
      crFooterNote: "",
      crQuestionStem: "",
      clPartLabel: "Listening Part 1",
      clAudioDraft: {
        audioSource: "upload",
        audioUrl: "",
        youtubeUrl: "",
        youtubeVideoId: "",
        maxPlays: 2,
        transcript: "",
      },
      clQuestions: [
        { id: "q_1", prompt: "", options: ["", "", ""], correctAnswerIndex: 0, explanation: "" },
      ],
      cwPartLabel: "Writing Part 1",
      cwTaskKind: "email",
      cwStimulusTitle: "",
      cwStimulusSender: "",
      cwStimulusBody: "",
      cwAnnotationsText: "",
      cwChecklistText: "",
      cwMinWords: 80,
      cwMaxWords: 120,
      cwModelAnswer: "",
      csPartLabel: "Speaking Part 1",
      csSpeakingMode: "guided_choices",
      csImageUrl: "",
      csVisualAnalysis: "",
      csRememberTipsText: "",
      csStarterPhrasesText: "",
      csFollowUpText: "",
      csTurns: [
        { id: "turn_1", question: "", options: ["", "", ""], correctIndex: 0, explanation: "" },
      ],
    })
  }

  async function saveExercise(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMessage(null)

    const type = exerciseForm.exerciseType
    let bodyPayload: Record<string, unknown>

    if (type === "multiple_choice") {
      const options = [
        exerciseForm.option0,
        exerciseForm.option1,
        exerciseForm.option2,
        exerciseForm.option3,
      ].filter((o) => o.trim().length > 0)
      if (options.length < 2) {
        setMessage({ text: "Please provide at least 2 options.", error: true })
        setBusy(false)
        return
      }
      const correctIdx = Math.min(exerciseForm.correctAnswerIndex, options.length - 1)
      bodyPayload = {
        exerciseType: "multiple_choice",
        prompt: exerciseForm.prompt,
        options,
        correctAnswerIndex: correctIdx,
        expectedAnswer: options[correctIdx] ?? "",
        explanation: exerciseForm.explanation,
        word: exerciseForm.word,
        phonetic: exerciseForm.phonetic,
        spanishTranslation: exerciseForm.spanishTranslation,
        difficulty: exerciseForm.difficulty,
      }
    } else if (type === "cambridge_reading") {
      if (!exerciseForm.crBody.trim()) {
        setMessage({ text: "Cambridge Reading requiere el texto del artefacto (SMS, email, cartel o pasaje).", error: true })
        setBusy(false)
        return
      }
      const options = [
        exerciseForm.option0,
        exerciseForm.option1,
        exerciseForm.option2,
        exerciseForm.option3,
      ].filter((o) => o.trim().length > 0)
      if (options.length < 2) {
        setMessage({ text: "Por favor ingresá al menos 2 opciones (lo ideal en Part 1 son 3: A, B y C).", error: true })
        setBusy(false)
        return
      }
      const correctIdx = Math.min(exerciseForm.correctAnswerIndex, options.length - 1)
      const crPayload: CambridgeReadingPayload = {
        partLabel: exerciseForm.crPartLabel.trim() || "Reading Part 1",
        artifactType: exerciseForm.crArtifactType,
        artifactTitle: exerciseForm.crArtifactTitle.trim() || undefined,
        sender: exerciseForm.crSender.trim() || undefined,
        recipient: exerciseForm.crRecipient.trim() || undefined,
        subject: exerciseForm.crSubject.trim() || undefined,
        body: exerciseForm.crBody.trim(),
        footerNote: exerciseForm.crFooterNote.trim() || undefined,
        questionStem: exerciseForm.crQuestionStem.trim() || undefined,
      }
      bodyPayload = {
        exerciseType: "cambridge_reading",
        prompt:
          exerciseForm.prompt.trim() ||
          exerciseForm.crQuestionStem.trim() ||
          "Read the text and choose the correct answer.",
        options,
        correctAnswerIndex: correctIdx,
        expectedAnswer: options[correctIdx] ?? "",
        payload: crPayload,
        explanation: exerciseForm.explanation,
        word: exerciseForm.word,
        phonetic: exerciseForm.phonetic,
        spanishTranslation: exerciseForm.spanishTranslation,
        difficulty: exerciseForm.difficulty,
      }
    } else if (type === "cambridge_listening") {
      const cleanQuestions = exerciseForm.clQuestions
        .map((q, idx) => {
          const opts = (q.options ?? []).map((o) => o.trim()).filter(Boolean)
          if (!q.prompt.trim() || opts.length < 2) return null
          const idxAns = Math.min(q.correctAnswerIndex ?? 0, opts.length - 1)
          return {
            id: q.id || `q_${idx + 1}`,
            prompt: q.prompt.trim(),
            options: opts,
            correctAnswerIndex: idxAns,
            expectedAnswer: opts[idxAns],
            explanation: q.explanation?.trim() || undefined,
          } satisfies CambridgeListeningQuestion
        })
        .filter((q): q is NonNullable<typeof q> => Boolean(q))

      if (cleanQuestions.length === 0) {
        setMessage({ text: "Cambridge Listening requiere al menos 1 pregunta con 2 o 3 opciones.", error: true })
        setBusy(false)
        return
      }
      if (
        !exerciseForm.clAudioDraft.audioUrl.trim() &&
        !exerciseForm.clAudioDraft.youtubeVideoId.trim() &&
        !exerciseForm.clAudioDraft.transcript.trim()
      ) {
        setMessage({
          text: "Subí un audio, grabá un audio, pegá un link de YouTube o ingresá un guion.",
          error: true,
        })
        setBusy(false)
        return
      }
      const clPayload: CambridgeListeningPayload = {
        partLabel: exerciseForm.clPartLabel.trim() || "Listening Part 1",
        audioSource: exerciseForm.clAudioDraft.audioSource,
        audioUrl: exerciseForm.clAudioDraft.audioUrl.trim() || undefined,
        youtubeUrl: exerciseForm.clAudioDraft.youtubeUrl.trim() || undefined,
        youtubeVideoId: exerciseForm.clAudioDraft.youtubeVideoId.trim() || undefined,
        startSec: exerciseForm.clAudioDraft.startSec,
        endSec: exerciseForm.clAudioDraft.endSec,
        maxPlays: exerciseForm.clAudioDraft.maxPlays,
        transcript: exerciseForm.clAudioDraft.transcript.trim() || undefined,
        questions: cleanQuestions,
      }
      bodyPayload = {
        exerciseType: "cambridge_listening",
        prompt:
          exerciseForm.prompt.trim() ||
          `Listen carefully and answer ${cleanQuestions.length} question(s).`,
        options: [],
        correctAnswerIndex: 0,
        expectedAnswer: `${cleanQuestions.length} preguntas de comprensión auditiva`,
        payload: clPayload,
        explanation: exerciseForm.explanation,
        word: exerciseForm.word,
        phonetic: exerciseForm.phonetic,
        spanishTranslation: exerciseForm.spanishTranslation,
        difficulty: exerciseForm.difficulty,
      }
    } else if (type === "cambridge_writing") {
      if (!exerciseForm.cwStimulusBody.trim()) {
        setMessage({ text: "Cambridge Writing requiere la consigna o estímulo del ejercicio.", error: true })
        setBusy(false)
        return
      }
      const annotations = exerciseForm.cwAnnotationsText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      const checklist = exerciseForm.cwChecklistText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      const cwPayload: CambridgeWritingPayload = {
        partLabel: exerciseForm.cwPartLabel.trim() || "Writing Part 1",
        taskKind: exerciseForm.cwTaskKind,
        stimulusTitle: exerciseForm.cwStimulusTitle.trim() || undefined,
        stimulusSender: exerciseForm.cwStimulusSender.trim() || undefined,
        stimulusBody: exerciseForm.cwStimulusBody.trim(),
        annotations: annotations.length > 0 ? annotations : undefined,
        checklist: checklist.length > 0 ? checklist : ["Responder todos los puntos de la consigna."],
        minWords: Math.max(20, Number(exerciseForm.cwMinWords) || 80),
        maxWords: Math.max(30, Number(exerciseForm.cwMaxWords) || 120),
        modelAnswer: exerciseForm.cwModelAnswer.trim() || undefined,
      }
      bodyPayload = {
        exerciseType: "cambridge_writing",
        prompt:
          exerciseForm.prompt.trim() ||
          `Write your ${cwPayload.taskKind} (${cwPayload.minWords}-${cwPayload.maxWords} words).`,
        options: [],
        correctAnswerIndex: 0,
        expectedAnswer:
          cwPayload.modelAnswer || `${cwPayload.taskKind} (${cwPayload.minWords}-${cwPayload.maxWords} words)`,
        payload: cwPayload,
        explanation: exerciseForm.explanation,
        word: exerciseForm.word,
        phonetic: exerciseForm.phonetic,
        spanishTranslation: exerciseForm.spanishTranslation,
        difficulty: exerciseForm.difficulty,
      }
    } else if (type === "cambridge_speaking") {
      if (exerciseForm.csSpeakingMode === "photo_discussion") {
        if (!exerciseForm.csVisualAnalysis.trim() && !exerciseForm.csImageUrl.trim()) {
          setMessage({
            text: "Speaking Part 2 requiere subir la foto o describir el análisis visual.",
            error: true,
          })
          setBusy(false)
          return
        }
        const csPayload: CambridgeSpeakingPayload = {
          partLabel: exerciseForm.csPartLabel.trim() || "Speaking Part 2",
          speakingMode: "photo_discussion",
          imageUrl: exerciseForm.csImageUrl.trim() || undefined,
          visualAnalysis:
            exerciseForm.csVisualAnalysis.trim() ||
            "Photograph for Cambridge Speaking Part 2 interactive description.",
          rememberTips: exerciseForm.csRememberTipsText
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean),
          starterPhrases: exerciseForm.csStarterPhrasesText
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean),
          followUpQuestions: exerciseForm.csFollowUpText
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean),
        }
        bodyPayload = {
          exerciseType: "cambridge_speaking",
          prompt:
            exerciseForm.prompt.trim() ||
            "Look at the photograph and describe what you can see.",
          options: [],
          correctAnswerIndex: 0,
          expectedAnswer: `Speaking Part 2: ${(csPayload.visualAnalysis ?? "").slice(0, 90)}`,
          payload: csPayload,
          explanation: exerciseForm.explanation,
          word: exerciseForm.word,
          phonetic: exerciseForm.phonetic,
          spanishTranslation: exerciseForm.spanishTranslation,
          difficulty: exerciseForm.difficulty,
        }
      } else {
        const cleanTurns = exerciseForm.csTurns
          .map((t, idx) => {
            const opts = t.options.map((o) => o.trim()).filter(Boolean)
            if (!t.question.trim() || opts.length < 2) return null
            const cIdx = Math.min(t.correctIndex, opts.length - 1)
            return {
              id: t.id || `turn_${idx + 1}`,
              question: t.question.trim(),
              options: opts,
              correctIndex: cIdx,
              explanation: t.explanation?.trim() || undefined,
            } satisfies CambridgeSpeakingTurn
          })
          .filter((t): t is NonNullable<typeof t> => Boolean(t))

        if (cleanTurns.length === 0) {
          setMessage({
            text: "Speaking guiado requiere al menos 1 pregunta del examinador con 2 o 3 opciones.",
            error: true,
          })
          setBusy(false)
          return
        }
        const csPayload: CambridgeSpeakingPayload = {
          partLabel: exerciseForm.csPartLabel.trim() || "Speaking Part 1",
          speakingMode: "guided_choices",
          turns: cleanTurns,
        }
        bodyPayload = {
          exerciseType: "cambridge_speaking",
          prompt:
            exerciseForm.prompt.trim() ||
            "Listen to the examiner and say the best natural response aloud.",
          options: [],
          correctAnswerIndex: 0,
          expectedAnswer: `${cleanTurns.length} turnos de Speaking guiado`,
          payload: csPayload,
          explanation: exerciseForm.explanation,
          word: exerciseForm.word,
          phonetic: exerciseForm.phonetic,
          spanishTranslation: exerciseForm.spanishTranslation,
          difficulty: exerciseForm.difficulty,
        }
      }
    } else if (type === "open_response") {
      if (!exerciseForm.expectedAnswer.trim()) {
        setMessage({ text: "Please provide the expected model answer.", error: true })
        setBusy(false)
        return
      }
      const acceptableAnswers = exerciseForm.acceptableAnswersText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
      bodyPayload = {
        exerciseType: "open_response",
        prompt: exerciseForm.prompt,
        options: [],
        correctAnswerIndex: 0,
        expectedAnswer: exerciseForm.expectedAnswer.trim(),
        acceptableAnswers,
        hint: exerciseForm.hint.trim(),
        explanation: exerciseForm.explanation,
        word: exerciseForm.word,
        phonetic: exerciseForm.phonetic,
        spanishTranslation: exerciseForm.spanishTranslation,
        difficulty: exerciseForm.difficulty,
      }
    } else if (type === "flashcard") {
      if (!exerciseForm.fcFront.trim() || !exerciseForm.fcBack.trim()) {
        setMessage({ text: "Flashcard requires both Front (English) and Back (Spanish).", error: true })
        setBusy(false)
        return
      }
      const fcPayload: FlashcardPayload = {
        front: exerciseForm.fcFront.trim(),
        back: exerciseForm.fcBack.trim(),
        exampleEn: exerciseForm.fcExampleEn.trim() || undefined,
        exampleEs: exerciseForm.fcExampleEs.trim() || undefined,
        phonetic: exerciseForm.phonetic.trim() || undefined,
      }
      bodyPayload = {
        exerciseType: "flashcard",
        prompt: exerciseForm.prompt.trim() || `Flashcard: ${fcPayload.front}`,
        options: [],
        correctAnswerIndex: 0,
        expectedAnswer: fcPayload.front,
        payload: fcPayload,
        explanation: exerciseForm.explanation,
        word: exerciseForm.word.trim() || fcPayload.front,
        phonetic: exerciseForm.phonetic,
        spanishTranslation: fcPayload.back,
        difficulty: exerciseForm.difficulty,
      }
    } else if (type === "match_pairs") {
      const cleanPairs = exerciseForm.mpPairs
        .map((p, idx) => ({
          id: p.id || `pair_${idx + 1}`,
          left: p.left.trim(),
          right: p.right.trim(),
          emoji: p.emoji?.trim() || undefined,
        }))
        .filter((p) => p.left && p.right)
      if (cleanPairs.length < 2) {
        setMessage({ text: "Match Pairs requires at least 2 complete pairs.", error: true })
        setBusy(false)
        return
      }
      const mpPayload: MatchPairsPayload = {
        pairs: cleanPairs,
        pairKind: exerciseForm.mpPairKind,
      }
      bodyPayload = {
        exerciseType: "match_pairs",
        prompt: exerciseForm.prompt.trim() || "Conectá cada concepto con su pareja correcta",
        options: [],
        correctAnswerIndex: 0,
        expectedAnswer: cleanPairs.map((p) => `${p.left} = ${p.right}`).join(" | "),
        payload: mpPayload,
        explanation: exerciseForm.explanation,
        word: exerciseForm.word.trim() || cleanPairs[0].left,
        phonetic: exerciseForm.phonetic,
        spanishTranslation: exerciseForm.spanishTranslation,
        difficulty: exerciseForm.difficulty,
      }
    } else if (type === "word_scramble") {
      const targetSentence = exerciseForm.wsTargetSentence.trim().replace(/\s+/g, " ")
      const rawTokens = splitSentenceToScrambleTokens(targetSentence)
      if (rawTokens.length < 2) {
        setMessage({ text: "Word Scramble requires a sentence with at least 2 words.", error: true })
        setBusy(false)
        return
      }
      const wsPayload: WordScramblePayload = {
        tokens: shuffleScrambleTokens(rawTokens),
        targetSentence,
        spanishClue: exerciseForm.wsSpanishClue.trim() || undefined,
      }
      bodyPayload = {
        exerciseType: "word_scramble",
        prompt: exerciseForm.prompt.trim() || "Ordená las palabras para armar la oración correcta",
        options: [],
        correctAnswerIndex: 0,
        expectedAnswer: targetSentence,
        hint: wsPayload.spanishClue ?? "",
        payload: wsPayload,
        explanation: exerciseForm.explanation,
        word: exerciseForm.word.trim() || rawTokens[0],
        phonetic: exerciseForm.phonetic,
        spanishTranslation: wsPayload.spanishClue ?? "",
        difficulty: exerciseForm.difficulty,
      }
    } else {
      const targetPhrase = exerciseForm.prTargetPhrase.trim()
      if (!targetPhrase) {
        setMessage({ text: "Pronunciation exercise requires a target phrase or word.", error: true })
        setBusy(false)
        return
      }
      const prPayload: PronunciationPayload = {
        targetPhrase,
        phonetic: exerciseForm.phonetic.trim() || undefined,
        spanishMeaning: exerciseForm.spanishTranslation.trim() || undefined,
        focusSound: exerciseForm.prFocusSound.trim() || undefined,
        slowTipsEs: exerciseForm.prSlowTipsEs.trim() || undefined,
      }
      bodyPayload = {
        exerciseType: "pronunciation",
        prompt: exerciseForm.prompt.trim() || `Escuchá y pronunciá: "${targetPhrase}"`,
        options: [],
        correctAnswerIndex: 0,
        expectedAnswer: targetPhrase,
        hint: prPayload.slowTipsEs ?? "",
        payload: prPayload,
        explanation: exerciseForm.explanation,
        word: exerciseForm.word.trim() || targetPhrase.split(" ")[0] || targetPhrase,
        phonetic: exerciseForm.phonetic,
        spanishTranslation: exerciseForm.spanishTranslation,
        difficulty: exerciseForm.difficulty,
      }
    }

    try {
      if (editingExercise) {
        const res = await fetch("/api/teacher/exercises", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            id: editingExercise.id,
            ...bodyPayload,
            tags: [manualTrackTag],
          }),
        })
        if (!res.ok) throw new Error("Failed to update exercise")
        setMessage({ text: "Exercise updated." })
      } else {
        const res = await fetch("/api/teacher/exercises", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            topicSlug: selectedTopicSlug,
            level: exerciseLevel,
            ...bodyPayload,
            tags: [manualTrackTag],
          }),
        })
        if (!res.ok) throw new Error("Failed to create exercise")
        setMessage({ text: "Exercise added to bank." })
      }
      setCreatingExercise(false)
      setEditingExercise(null)
      await fetchExercisesForTopic(selectedTopicSlug, exerciseLevel)
      await refreshTopics()
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Error saving exercise", error: true })
    } finally {
      setBusy(false)
    }
  }

  function deleteExercise(id: string) {
    const target = exercisesList.find((ex) => ex.id === id)
    setConfirmDialog({
      title: "Eliminar ejercicio",
      highlight: target ? target.prompt.slice(0, 120) : undefined,
      description: "Este ejercicio se quitará permanentemente del banco de preguntas.",
      confirmLabel: "Sí, eliminar ejercicio",
      onConfirm: async () => {
        setBusy(true)
        try {
          const res = await fetch(`/api/teacher/exercises?id=${id}`, { method: "DELETE" })
          if (res.ok) {
            setMessage({ text: "Ejercicio eliminado del banco." })
            await fetchExercisesForTopic(selectedTopicSlug, exerciseLevel)
            await refreshTopics()
          } else {
            const data = await res.json().catch(() => ({}))
            setMessage({ text: data.error ?? "No se pudo eliminar el ejercicio.", error: true })
          }
        } finally {
          setBusy(false)
        }
      },
    })
  }

  async function uploadPersistentPhotoAsset(file: File): Promise<string | null> {
    setUploadingSpeakingPhoto(true)
    try {
      const fd = new FormData()
      fd.append("file", file)
      const res = await fetch("/api/teacher/assets/upload", { method: "POST", body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.asset?.url) {
        throw new Error(data.error ?? "No se pudo subir la imagen.")
      }
      return String(data.asset.url)
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Error al subir imagen.", error: true })
      return null
    } finally {
      setUploadingSpeakingPhoto(false)
    }
  }

  async function handleAddBookFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList).filter((f) => f.type.startsWith("image/"))
    if (incoming.length === 0) {
      setMessage({ text: "Seleccioná archivos de imagen (PNG, JPG o WebP).", error: true })
      return
    }
    const availableSlots = Math.max(0, 4 - bookImages.length)
    if (availableSlots === 0) {
      setMessage({ text: "Máximo 4 capturas por generación.", error: true })
      return
    }
    try {
      const processed = await Promise.all(incoming.slice(0, availableSlots).map(compressImageFileToInline))
      setBookImages((prev) => [...prev, ...processed].slice(0, 4))
      if (aiMode === "cambridge_speaking" && speakingModeDraft === "photo_discussion" && !speakingPhotoUrl && incoming[0]) {
        const uploadedUrl = await uploadPersistentPhotoAsset(incoming[0])
        if (uploadedUrl) setSpeakingPhotoUrl(uploadedUrl)
      }
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Error al procesar imagen.", error: true })
    }
  }

  async function generateWithAi() {
    if (!selectedTopicSlug) return
    setGeneratingAi(true)
    setLastRequestedCount(aiCount)
    setMessage(null)
    try {
      const res = await fetch("/api/teacher/exercises/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          topicSlug: selectedTopicSlug,
          level: exerciseLevel,
          count: aiCount,
          mode: aiMode,
          tier: aiTier,
          runQa: true,
          previewOnly: previewBeforeSave,
          teacherNotes: teacherNotes.trim() || undefined,
          exerciseTheme: exerciseTheme.trim() || undefined,
          tags: [genTrackTag],
          captureMode:
            aiMode === "cambridge_reading" ||
            aiMode === "cambridge_writing" ||
            aiMode === "cambridge_speaking"
              ? captureMode
              : undefined,
          images:
            (aiMode === "cambridge_reading" ||
              aiMode === "cambridge_writing" ||
              aiMode === "cambridge_listening" ||
              aiMode === "cambridge_speaking") &&
            bookImages.length > 0
              ? bookImages.map(({ mimeType, dataBase64 }) => ({ mimeType, dataBase64 }))
              : undefined,
          audioBase64:
            aiMode === "cambridge_listening" ? listeningDraft.audioBase64 : undefined,
          listeningMeta:
            aiMode === "cambridge_listening"
              ? {
                  audioSource: listeningDraft.audioSource,
                  audioUrl: listeningDraft.audioUrl || undefined,
                  youtubeUrl: listeningDraft.youtubeUrl || undefined,
                  startSec: listeningDraft.startSec,
                  endSec: listeningDraft.endSec,
                  maxPlays: listeningDraft.maxPlays,
                  transcript: listeningDraft.transcript.trim() || undefined,
                }
              : undefined,
          speakingMeta:
            aiMode === "cambridge_speaking"
              ? {
                  speakingMode: speakingModeDraft,
                  imageUrl: speakingPhotoUrl || undefined,
                }
              : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "AI Generation failed")
      const qaText =
        data.qa && !data.qa.skipped && data.qa.checked > 0
          ? `QA Decision-2: ${data.qa.passed}/${data.qa.checked} aprobados`
          : ""
      const modelText = data.modelUsed ? `Modelo: ${data.modelUsed}` : ""

      if (previewBeforeSave && Array.isArray(data.items)) {
        setPreviewItems(
          data.items.map((item: Omit<PreviewExerciseItem, "localId" | "selected">, idx: number) => ({
            ...item,
            localId: `preview_${Date.now()}_${idx}`,
            selected: true,
          })),
        )
        setPreviewMeta({ modelUsed: data.modelUsed, qaText })
        setMessage({
          text: `Vista previa lista: ${data.items.length} ejercicios generados${modelText ? ` · ${modelText}` : ""}${qaText ? ` · ${qaText}` : ""}. Revisá y guardá los que quieras.`,
        })
      } else {
        setPreviewItems([])
        setPreviewMeta(null)
        setMessage({
          text: `✓ ${data.count} ejercicios agregados${modelText ? ` · ${modelText}` : ""}${qaText ? ` · ${qaText}` : ""}`,
        })
        await fetchExercisesForTopic(selectedTopicSlug, exerciseLevel)
        await refreshTopics()
      }
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "AI generation failed", error: true })
    } finally {
      setGeneratingAi(false)
    }
  }

  async function regenerateSinglePreviewItem(localId: string) {
    const target = previewItems.find((p) => p.localId === localId)
    if (!target || !selectedTopicSlug) return
    setRegeneratingPreviewId(localId)
    setMessage(null)
    try {
      const res = await fetch("/api/teacher/exercises/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          topicSlug: selectedTopicSlug,
          level: exerciseLevel,
          count: 1,
          mode: target.exerciseType as ExerciseGenMode,
          tier: aiTier,
          runQa: true,
          previewOnly: true,
          teacherNotes: teacherNotes.trim() || undefined,
          exerciseTheme: exerciseTheme.trim() || undefined,
          tags: [genTrackTag],
          captureMode:
            target.exerciseType === "cambridge_reading" ||
            target.exerciseType === "cambridge_writing" ||
            target.exerciseType === "cambridge_speaking"
              ? captureMode
              : undefined,
          images:
            (target.exerciseType === "cambridge_reading" ||
              target.exerciseType === "cambridge_writing" ||
              target.exerciseType === "cambridge_listening" ||
              target.exerciseType === "cambridge_speaking") &&
            bookImages.length > 0
              ? bookImages.map(({ mimeType, dataBase64 }) => ({ mimeType, dataBase64 }))
              : undefined,
          audioBase64:
            target.exerciseType === "cambridge_listening" ? listeningDraft.audioBase64 : undefined,
          listeningMeta:
            target.exerciseType === "cambridge_listening"
              ? {
                  audioSource: listeningDraft.audioSource,
                  audioUrl: listeningDraft.audioUrl || undefined,
                  youtubeUrl: listeningDraft.youtubeUrl || undefined,
                  startSec: listeningDraft.startSec,
                  endSec: listeningDraft.endSec,
                  maxPlays: listeningDraft.maxPlays,
                  transcript: listeningDraft.transcript.trim() || undefined,
                }
              : undefined,
          speakingMeta:
            target.exerciseType === "cambridge_speaking"
              ? {
                  speakingMode: speakingModeDraft,
                  imageUrl: speakingPhotoUrl || undefined,
                }
              : undefined,
          excludePrompts: previewItems.map((p) => p.prompt).filter(Boolean),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "No se pudo regenerar el ejercicio.")
      const replacement = Array.isArray(data.items) ? data.items[0] : null
      if (!replacement) {
        setMessage({ text: "La IA no devolvió un reemplazo válido en este intento.", error: true })
        return
      }
      setPreviewItems((prev) =>
        prev.map((p) =>
          p.localId === localId
            ? {
                ...replacement,
                localId: `preview_${Date.now()}_regen`,
                selected: p.selected,
              }
            : p,
        ),
      )
      setMessage({ text: "✓ Ejercicio regenerado en la vista previa." })
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Error al regenerar.", error: true })
    } finally {
      setRegeneratingPreviewId(null)
    }
  }

  async function fillMissingPreviewItems() {
    if (!selectedTopicSlug) return
    const missing = Math.max(0, lastRequestedCount - previewItems.length)
    if (missing <= 0) return
    setFillingMissing(true)
    setMessage(null)
    try {
      const res = await fetch("/api/teacher/exercises/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          topicSlug: selectedTopicSlug,
          level: exerciseLevel,
          count: missing,
          mode: aiMode,
          tier: aiTier,
          runQa: true,
          previewOnly: true,
          teacherNotes: teacherNotes.trim() || undefined,
          exerciseTheme: exerciseTheme.trim() || undefined,
          tags: [genTrackTag],
          captureMode:
            aiMode === "cambridge_reading" ||
            aiMode === "cambridge_writing" ||
            aiMode === "cambridge_speaking"
              ? captureMode
              : undefined,
          images:
            (aiMode === "cambridge_reading" ||
              aiMode === "cambridge_writing" ||
              aiMode === "cambridge_listening" ||
              aiMode === "cambridge_speaking") &&
            bookImages.length > 0
              ? bookImages.map(({ mimeType, dataBase64 }) => ({ mimeType, dataBase64 }))
              : undefined,
          audioBase64:
            aiMode === "cambridge_listening" ? listeningDraft.audioBase64 : undefined,
          listeningMeta:
            aiMode === "cambridge_listening"
              ? {
                  audioSource: listeningDraft.audioSource,
                  audioUrl: listeningDraft.audioUrl || undefined,
                  youtubeUrl: listeningDraft.youtubeUrl || undefined,
                  startSec: listeningDraft.startSec,
                  endSec: listeningDraft.endSec,
                  maxPlays: listeningDraft.maxPlays,
                  transcript: listeningDraft.transcript.trim() || undefined,
                }
              : undefined,
          speakingMeta:
            aiMode === "cambridge_speaking"
              ? {
                  speakingMode: speakingModeDraft,
                  imageUrl: speakingPhotoUrl || undefined,
                }
              : undefined,
          excludePrompts: previewItems.map((p) => p.prompt).filter(Boolean),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "No se pudieron completar los faltantes.")
      const added = Array.isArray(data.items)
        ? data.items.map((item: Omit<PreviewExerciseItem, "localId" | "selected">, idx: number) => ({
            ...item,
            localId: `preview_${Date.now()}_fill_${idx}`,
            selected: true,
          }))
        : []
      setPreviewItems((prev) => [...prev, ...added])
      setMessage({ text: `✓ Se agregaron ${added.length} ejercicios a la vista previa.` })
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Error al completar faltantes.", error: true })
    } finally {
      setFillingMissing(false)
    }
  }

  async function saveSelectedPreviewItems() {
    const selected = previewItems.filter((item) => item.selected)
    if (selected.length === 0 || !selectedTopicSlug) return
    setSavingPreview(true)
    setMessage(null)
    try {
      const res = await fetch("/api/teacher/exercises", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          topicSlug: selectedTopicSlug,
          level: exerciseLevel,
          items: selected.map(({ localId: _id, selected: _sel, media: _m, ...rest }) => {
            void _id
            void _sel
            void _m
            return {
              ...rest,
              tags: Array.isArray(rest.tags) && rest.tags.length > 0 ? rest.tags : [genTrackTag],
            }
          }),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "No se pudieron guardar los ejercicios.")
      setPreviewItems([])
      setPreviewMeta(null)
      setMessage({ text: `✓ ${data.count ?? selected.length} ejercicios guardados en el banco.` })
      await fetchExercisesForTopic(selectedTopicSlug, exerciseLevel)
      await refreshTopics()
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Error al guardar vista previa.", error: true })
    } finally {
      setSavingPreview(false)
    }
  }

  async function curateTopicMedia() {
    if (!selectedTopicSlug) return
    setCuratingMedia(true)
    setMessage(null)
    try {
      const res = await fetch("/api/teacher/media/curate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          topicSlug: selectedTopicSlug,
          level: exerciseLevel,
          limit: 8,
          preferProvider: "auto",
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "No se pudo ilustrar el topic.")
      setMessage({
        text: `✓ ${data.linkedCount} ejercicios ilustrados (${data.uniqueConcepts} conceptos · ${data.klipyCallsUsed} req KLIPY)`,
      })
      await fetchExercisesForTopic(selectedTopicSlug, exerciseLevel)
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Error ilustrando el topic.", error: true })
    } finally {
      setCuratingMedia(false)
    }
  }

  const filteredTopicsList = topics.filter((t) => {
    const matchesLevel = topicLevelFilter === "all" || t.level === topicLevelFilter
    const matchesSearch =
      t.title.toLowerCase().includes(topicSearch.toLowerCase()) ||
      t.slug.toLowerCase().includes(topicSearch.toLowerCase())
    return matchesLevel && matchesSearch
  })

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-10 md:px-8 md:py-14">
      {/* Header */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="tag font-mono uppercase tracking-wider text-xs">Teacher Dashboard</span>
            <span className="text-xs text-muted-foreground">{teacherEmail}</span>
          </div>
          <h1 className="font-serif text-3xl md:text-4xl mt-1 tracking-tight">Course & Student Management</h1>
        </div>

        {/* Tab switcher */}
        <nav className="flex flex-wrap items-center gap-1 bg-secondary/80 p-1 border border-border rounded">
          <button
            onClick={() => setActiveTab("tracking")}
            className={`px-3 py-1.5 text-xs font-semibold rounded flex items-center gap-1.5 transition-colors ${
              activeTab === "tracking" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Users size={14} /> Student Tracking
          </button>
          <button
            onClick={() => setActiveTab("topics")}
            className={`px-3 py-1.5 text-xs font-semibold rounded flex items-center gap-1.5 transition-colors ${
              activeTab === "topics" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Layers size={14} /> Topics ({topics.length})
          </button>
          <button
            onClick={() => setActiveTab("exercises")}
            className={`px-3 py-1.5 text-xs font-semibold rounded flex items-center gap-1.5 transition-colors ${
              activeTab === "exercises" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <BookOpen size={14} /> Exercise Bank
          </button>
          <button
            onClick={() => setActiveTab("exams")}
            className={`px-3 py-1.5 text-xs font-semibold rounded flex items-center gap-1.5 transition-colors ${
              activeTab === "exams" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ListOrdered size={14} /> Exámenes
          </button>
          <button
            onClick={() => setActiveTab("invitations")}
            className={`px-3 py-1.5 text-xs font-semibold rounded flex items-center gap-1.5 transition-colors ${
              activeTab === "invitations" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Mail size={14} /> Invitations
          </button>
        </nav>
      </section>

      {/* Global alert message */}
      {message && (
        <div
          role="status"
          className={`flex items-center justify-between p-3.5 border text-sm ${
            message.error ? "border-destructive bg-destructive/10 text-destructive" : "border-primary bg-primary/10 text-primary"
          }`}
        >
          <span>{message.text}</span>
          <button onClick={() => setMessage(null)} className="text-muted-foreground hover:text-foreground">
            <X size={16} />
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: STUDENT TRACKING & MONITORING */}
      {/* ========================================================================= */}
      {activeTab === "tracking" && (
        <div className="flex flex-col gap-6">
          {selectedStudentId && studentDetail ? (
            /* Student Inspection View */
            <div className="flex flex-col gap-6">
              <div className="flex items-center justify-between">
                <button
                  onClick={() => {
                    setSelectedStudentId(null)
                    setStudentDetail(null)
                  }}
                  className="button-back"
                >
                  <ArrowLeft size={16} /> Back to all students
                </button>
                <span className="tag font-mono text-xs">Joined {formatDate(studentDetail.student.joined)}</span>
              </div>

              <div className="border border-border bg-card p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-2xl font-serif font-semibold">{studentDetail.student.name || studentDetail.student.email}</h2>
                    {studentDetail.student.status === "paused" ? (
                      <span className="tag font-mono text-[10px] border-amber-500/50 text-amber-800 bg-amber-50">
                        Paused
                      </span>
                    ) : (
                      <span className="tag font-mono text-[10px] text-primary border-primary/40">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground">{studentDetail.student.email}</p>
                  {(studentDetail.student.tags?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {studentDetail.student.tags!.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary"
                        >
                          <Tag size={10} /> {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openTagModal(studentDetail.student)}
                      className="button-secondary py-1.5 px-3 text-xs min-h-8"
                    >
                      <Tag size={14} className="text-primary" /> Cursos / Tags
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void toggleStudentStatus(studentDetail.student)}
                      className="button-secondary py-1.5 px-3 text-xs min-h-8"
                    >
                      {studentDetail.student.status === "paused" ? (
                        <>
                          <PlayCircle size={14} className="text-primary" /> Resume student
                        </>
                      ) : (
                        <>
                          <PauseCircle size={14} className="text-amber-700" /> Pause student
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void deleteStudent(studentDetail.student)}
                      className="button-secondary py-1.5 px-3 text-xs min-h-8 text-destructive border-destructive/30 hover:bg-destructive/10"
                    >
                      <Trash2 size={14} /> Remove student
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-4 border-t md:border-t-0 md:border-l border-border pt-4 md:pt-0 md:pl-6">
                  <div>
                    <span className="text-xs uppercase tracking-wider text-muted-foreground">Sessions</span>
                    <p className="font-mono text-2xl font-bold">{studentDetail.totalSessions}</p>
                  </div>
                  <div>
                    <span className="text-xs uppercase tracking-wider text-muted-foreground">Accuracy</span>
                    <p className="font-mono text-2xl font-bold">{studentDetail.accuracy}%</p>
                  </div>
                  <div>
                    <span className="text-xs uppercase tracking-wider text-muted-foreground">Mistakes</span>
                    <p className="font-mono text-2xl font-bold text-destructive">{studentDetail.mistakes.length}</p>
                  </div>
                </div>
              </div>

              {/* Performance by Topic */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-secondary/20 p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                  <Filter size={14} /> Filtros del detalle del alumno
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={detailLevelFilter}
                    onChange={(e) => setDetailLevelFilter(e.target.value)}
                    className="input-field text-xs py-1 min-h-8 w-40"
                    aria-label="Filtrar por nivel"
                  >
                    <option value="all">Todos los niveles</option>
                    {cefrLevels.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.code} {l.exam}
                      </option>
                    ))}
                  </select>
                  <select
                    value={detailTypeFilter}
                    onChange={(e) => setDetailTypeFilter(e.target.value)}
                    className="input-field text-xs py-1 min-h-8 w-44"
                    aria-label="Filtrar por tipo de ejercicio"
                  >
                    <option value="all">Todos los formatos</option>
                    {(Object.keys(EXERCISE_TYPE_LABELS) as ExerciseType[]).map((t) => (
                      <option key={t} value={t}>
                        {EXERCISE_TYPE_LABELS[t].es}
                      </option>
                    ))}
                  </select>
                  <select
                    value={detailDateRange}
                    onChange={(e) => setDetailDateRange(e.target.value as "all" | "7d" | "30d")}
                    className="input-field text-xs py-1 min-h-8 w-36"
                    aria-label="Filtrar por ventana temporal"
                  >
                    <option value="all">Todo el historial</option>
                    <option value="7d">Últimos 7 días</option>
                    <option value="30d">Últimos 30 días</option>
                  </select>
                </div>
              </div>

              {/* Recurring Decision-1 Error Patterns */}
              {studentDetail.errorPatterns && studentDetail.errorPatterns.length > 0 && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 flex flex-col gap-2.5">
                  <h3 className="text-sm font-semibold text-destructive">
                    Patrones de error detectados (Decision-2)
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {studentDetail.errorPatterns.map((pat) => (
                      <span
                        key={pat.category}
                        className="tag text-xs border-destructive/40 bg-card text-foreground"
                      >
                        <strong>{pat.labelEs}:</strong> {pat.count}x
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Private Exam Submissions */}
              {studentDetail.examSubmissions && studentDetail.examSubmissions.length > 0 && (
                <div className="flex flex-col gap-3">
                  <h3 className="text-lg font-semibold tracking-tight flex items-center gap-2">
                    <ClipboardList size={18} className="text-primary" />
                    Exámenes Privados ({studentDetail.examSubmissions.length})
                  </h3>
                  <div className="flex flex-col gap-2.5">
                    {studentDetail.examSubmissions.map((sub) => {
                      const isExpanded = expandedExamSubId === sub.id
                      return (
                        <div key={sub.id} className="border border-border bg-card rounded-lg p-4 flex flex-col gap-2">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-secondary border border-border">
                                {sub.code}
                              </span>
                              <span className="font-semibold text-sm">{sub.title}</span>
                              <span
                                className={`tag text-[10px] uppercase ${
                                  sub.gradeStatus === "promoted"
                                    ? "text-primary border-primary/50"
                                    : sub.gradeStatus === "passed"
                                    ? "text-emerald-700 border-emerald-500/40"
                                    : "text-destructive border-destructive/40"
                                }`}
                              >
                                {sub.gradeStatus === "promoted"
                                  ? "Promocionado"
                                  : sub.gradeStatus === "passed"
                                  ? "Aprobado"
                                  : "Desaprobado"}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono font-bold text-primary">
                                {sub.earnedPoints}/{sub.totalPoints} ({sub.percentage}%)
                              </span>
                              {sub.violationsCount > 0 && (
                                <span className="tag text-[10px] text-amber-800 border-amber-500/50 bg-amber-50">
                                  <AlertTriangle size={10} className="mr-1" />
                                  {sub.violationsCount} alertas
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => setExpandedExamSubId(isExpanded ? null : sub.id)}
                                className="button-secondary py-1 px-2.5 text-xs min-h-7"
                              >
                                {isExpanded ? "Ocultar proctor" : "Ver proctor"}
                              </button>
                            </div>
                          </div>
                          {sub.teacherFeedback && (
                            <p className="text-xs text-muted-foreground bg-secondary/40 p-2 rounded">
                              <strong>Devolución:</strong> {sub.teacherFeedback}
                            </p>
                          )}
                          {isExpanded && (
                            <div className="border-t border-border pt-2 flex flex-wrap gap-1.5 text-[10px] font-mono">
                              {Array.isArray(sub.proctorEvents) && sub.proctorEvents.length > 0 ? (
                                sub.proctorEvents.map((ev, eIdx) => (
                                  <span key={eIdx} className="tag">
                                    {ev.type} · {formatTime(ev.ts)}
                                  </span>
                                ))
                              ) : (
                                <span className="text-muted-foreground">Sin eventos proctor registrados.</span>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Performance by Topic */}
              {(() => {
                const cutoffMs =
                  detailDateRange === "7d"
                    ? Date.now() - 7 * 86400_000
                    : detailDateRange === "30d"
                    ? Date.now() - 30 * 86400_000
                    : 0
                const filteredTopicStats = studentDetail.topicStats.filter(
                  (stat) => detailLevelFilter === "all" || stat.level === detailLevelFilter,
                )
                const filteredMistakes = studentDetail.mistakes.filter((m) => {
                  if (detailLevelFilter !== "all" && m.level !== detailLevelFilter) return false
                  if (detailTypeFilter !== "all" && m.exerciseType !== detailTypeFilter) return false
                  if (cutoffMs > 0 && Date.parse(m.answeredAt) < cutoffMs) return false
                  return true
                })
                const filteredRounds = studentDetail.rounds.filter((r) => {
                  if (detailLevelFilter !== "all" && r.level !== detailLevelFilter) return false
                  if (cutoffMs > 0 && Date.parse(r.startedAt) < cutoffMs) return false
                  return true
                })

                return (
                  <>
              <div className="flex flex-col gap-3">
                <h3 className="text-lg font-semibold tracking-tight">Performance by Topic</h3>
                {filteredTopicStats.length === 0 ? (
                  <p className="text-sm text-muted-foreground border border-dashed border-border p-4">
                    No topic attempts recorded yet for the active filters.
                  </p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredTopicStats.map((stat) => (
                      <div key={`${stat.topicSlug}-${stat.level}`} className="border border-border bg-card p-4 flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                          <span className="tag text-[10px] font-mono">{stat.level}</span>
                          <span className={`font-mono text-sm font-bold ${stat.accuracy >= 70 ? "text-primary" : "text-destructive"}`}>
                            {stat.accuracy}%
                          </span>
                        </div>
                        <h4 className="font-medium text-sm truncate">{stat.topicTitle}</h4>
                        <div className="h-1.5 bg-secondary overflow-hidden">
                          <div
                            className={`h-full ${stat.accuracy >= 70 ? "bg-primary" : "bg-destructive"}`}
                            style={{ width: `${stat.accuracy}%` }}
                          />
                        </div>
                        <span className="text-xs text-muted-foreground font-mono text-right">
                          {stat.correct}/{stat.total} answers
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Mistake analysis breakdown */}
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold tracking-tight">
                    Where the student struggles ({filteredMistakes.length} mistakes)
                  </h3>
                </div>
                {filteredMistakes.length === 0 ? (
                  <div className="border border-dashed border-border bg-card/60 p-6 text-sm text-muted-foreground">
                    ✓ No mistakes matching the selected filters.
                  </div>
                ) : (
                  <div className="flex flex-col divide-y divide-border border border-border bg-card">
                    {filteredMistakes.map((m, i) => (
                      <div key={m.id || i} className="p-5 flex flex-col gap-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="tag font-mono text-[10px]">{m.topicTitle}</span>
                            {m.evaluation?.errorLabelEs && (
                              <span className="tag font-mono text-[10px] text-destructive border-destructive/40">
                                {m.evaluation.errorLabelEs}
                                {typeof m.evaluation.score === "number" ? ` · ${m.evaluation.score.toFixed(1)}/3` : ""}
                              </span>
                            )}
                          </div>
                          <span className="text-muted-foreground">{formatDate(m.answeredAt)} {formatTime(m.answeredAt)}</span>
                        </div>
                        <p className="font-serif text-base font-medium">{m.prompt}</p>
                        <div className="grid sm:grid-cols-2 gap-2 text-xs">
                          <div className="p-2.5 bg-destructive/10 border border-destructive/20 rounded">
                            <span className="font-semibold text-destructive">Student answered:</span>
                            <p className="mt-0.5 text-foreground">{m.selectedAnswer}</p>
                          </div>
                          <div className="p-2.5 bg-primary/10 border border-primary/20 rounded">
                            <span className="font-semibold text-primary">Correct answer:</span>
                            <p className="mt-0.5 text-foreground">{m.correctAnswer}</p>
                          </div>
                        </div>
                        {m.explanation && (
                          <p className="text-xs text-muted-foreground bg-secondary/50 p-2.5 rounded border border-border/50">
                            <strong>Note:</strong> {m.explanation}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Practice Session History */}
              <div className="flex flex-col gap-3">
                <h3 className="text-lg font-semibold tracking-tight">Recent Sessions History ({filteredRounds.length})</h3>
                <div className="overflow-x-auto border border-border bg-card">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-border font-mono text-[11px] uppercase tracking-widest text-muted-foreground">
                        <th className="px-5 py-3">Topic</th>
                        <th className="px-5 py-3">Level</th>
                        <th className="px-5 py-3">Score</th>
                        <th className="px-5 py-3">Status</th>
                        <th className="px-5 py-3">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredRounds.map((r) => (
                        <tr key={r.id}>
                          <td className="px-5 py-3 font-medium">{r.topicTitle}</td>
                          <td className="px-5 py-3 font-mono text-xs">{r.level}</td>
                          <td className="px-5 py-3 font-mono">
                            {r.score !== null ? `${r.score}/${r.total}` : "—"}
                          </td>
                          <td className="px-5 py-3">
                            <span className={`tag text-xs ${r.status === "completed" ? "text-primary" : "text-muted-foreground"}`}>
                              {r.status}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-xs text-muted-foreground">{formatDate(r.startedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
                  </>
                )
              })()}

              {/* Live Speaking Sessions (Gemini 4 Live + Decision 1) */}
              <div className="flex flex-col gap-3">
                <h3 className="text-lg font-semibold tracking-tight flex items-center gap-2">
                  <Mic size={18} className="text-primary" />
                  Live Speaking Sessions (Gemini Live 1 + Decision 2)
                </h3>
                {!studentDetail.speakingSessions || studentDetail.speakingSessions.length === 0 ? (
                  <p className="text-sm text-muted-foreground border border-dashed border-border p-4">
                    No live voice practice sessions recorded yet.
                  </p>
                ) : (
                  <div className="flex flex-col gap-3">
                    {studentDetail.speakingSessions.map((s) => {
                      const isExpanded = expandedSpeakingId === s.id
                      const achievedCount = Array.isArray(s.checklist)
                        ? s.checklist.filter((c) => c.completed).length
                        : 0
                      const totalGoals = Array.isArray(s.checklist) ? s.checklist.length : 0
                      const mins = Math.floor((s.durationSec ?? 0) / 60)
                      const secs = (s.durationSec ?? 0) % 60
                      return (
                        <div key={s.id} className="border border-border bg-card p-5 flex flex-col gap-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-col gap-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-sm">{s.topicTitle}</span>
                                <span className="tag text-[10px] font-mono">{s.level}</span>
                                <span className={`tag text-[10px] font-mono ${s.status === "completed" ? "text-primary border-primary" : ""}`}>
                                  {s.status}
                                </span>
                              </div>
                              <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-3">
                                <span className="inline-flex items-center gap-1">
                                  <Clock size={12} /> {mins}m {secs}s
                                </span>
                                <span>{s.turnCount} student turns</span>
                                <span>Voice: {s.voiceName}</span>
                                <span>Objectives: {achievedCount}/{totalGoals}</span>
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {s.evaluation && typeof s.evaluation.overallScore === "number" && (
                                <span className="tag font-mono text-xs text-primary border-primary">
                                  Overall {s.evaluation.overallScore.toFixed(1)}/3.0
                                </span>
                              )}
                              {s.evaluation?.errorLabelEs && (
                                <span className="tag font-mono text-[10px]">
                                  {s.evaluation.errorLabelEs}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => setExpandedSpeakingId(isExpanded ? null : s.id)}
                                className="button-secondary py-1 px-3 text-xs min-h-8"
                              >
                                {isExpanded ? "Hide transcript" : "View transcript"}
                              </button>
                            </div>
                          </div>

                          {s.evaluation && (
                            <div className="grid gap-2 sm:grid-cols-3 text-xs font-mono bg-secondary/40 p-3 rounded border border-border/60">
                              <span>Grammar: {Number(s.evaluation.grammarScore ?? 0).toFixed(1)}/3</span>
                              <span>Fluency: {Number(s.evaluation.communicationScore ?? 0).toFixed(1)}/3</span>
                              <span>Vocabulary: {Number(s.evaluation.vocabularyScore ?? 0).toFixed(1)}/3</span>
                            </div>
                          )}

                          {isExpanded && (
                            <div className="border-t border-border pt-3 flex flex-col gap-2 max-h-64 overflow-y-auto">
                              {Array.isArray(s.transcript) && s.transcript.length > 0 ? (
                                s.transcript.map((t, idx) => (
                                  <div key={`${t.ts}-${idx}`} className="text-xs leading-relaxed">
                                    <strong className={t.role === "user" ? "text-primary" : "text-muted-foreground"}>
                                      {t.role === "user" ? "Student: " : "Tutor IA: "}
                                    </strong>
                                    <span>{t.text}</span>
                                  </div>
                                ))
                              ) : (
                                <p className="text-xs text-muted-foreground">Empty transcript.</p>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Student List View with KPIs, Search, Combined Filters & CSV Export */
            (() => {
              const nowMs = Date.now()
              const sevenDaysMs = 7 * 86400_000
              const activeCount = students.filter((s) => s.status !== "paused").length
              const accList = students
                .filter((s) => s.totalAnswers > 0)
                .map((s) => Math.round((s.correctAnswers / s.totalAnswers) * 100))
              const globalAvgAcc =
                accList.length > 0
                  ? Math.round(accList.reduce((a, b) => a + b, 0) / accList.length)
                  : null
              const totalSessionsPlusExams = students.reduce(
                (sum, s) => sum + (s.sessions ?? 0) + (s.examsSubmitted ?? 0),
                0,
              )
              const atRiskCount = students.filter((s) => {
                const acc = s.totalAnswers > 0 ? (s.correctAnswers / s.totalAnswers) * 100 : null
                const inactive =
                  !s.lastActivity || nowMs - Date.parse(s.lastActivity) > sevenDaysMs
                return (acc !== null && acc < 60) || inactive
              }).length

              const allTagMap = new Map<string, { label: string; count: number }>()
              for (const s of students) {
                for (const rawTag of s.tags ?? []) {
                  const key = rawTag.toLowerCase()
                  const current = allTagMap.get(key)
                  if (current) {
                    current.count += 1
                  } else {
                    allTagMap.set(key, { label: rawTag, count: 1 })
                  }
                }
              }
              const allStudentTags = Array.from(allTagMap.entries())
                .map(([key, info]) => ({ key, ...info }))
                .sort((a, b) => a.label.localeCompare(b.label))

              const filteredStudents = students
                .filter((s) => {
                  const q = studentSearch.trim().toLowerCase()
                  if (q) {
                    const nameMatch = (s.name ?? "").toLowerCase().includes(q)
                    const emailMatch = s.email.toLowerCase().includes(q)
                    const tagMatch = (s.tags ?? []).some((t) => t.toLowerCase().includes(q))
                    if (!nameMatch && !emailMatch && !tagMatch) return false
                  }
                  if (studentStatusFilter === "active" && s.status === "paused") return false
                  if (studentStatusFilter === "paused" && s.status !== "paused") return false
                  if (studentTagFilter === "__untagged__") {
                    if ((s.tags?.length ?? 0) > 0) return false
                  } else if (studentTagFilter !== "all") {
                    const hasTag = (s.tags ?? []).some(
                      (t) => t.toLowerCase() === studentTagFilter,
                    )
                    if (!hasTag) return false
                  }
                  if (studentRiskFilter === "low_accuracy") {
                    const acc = s.totalAnswers > 0 ? (s.correctAnswers / s.totalAnswers) * 100 : 100
                    if (acc >= 60) return false
                  } else if (studentRiskFilter === "inactive_7d") {
                    const inactive =
                      !s.lastActivity || nowMs - Date.parse(s.lastActivity) > sevenDaysMs
                    if (!inactive) return false
                  } else if (studentRiskFilter === "proctor_alerts") {
                    if ((s.examViolations ?? 0) === 0) return false
                  }
                  return true
                })
                .sort((a, b) => {
                  const accA = a.totalAnswers > 0 ? a.correctAnswers / a.totalAnswers : -1
                  const accB = b.totalAnswers > 0 ? b.correctAnswers / b.totalAnswers : -1
                  if (studentSort === "accuracy_desc") return accB - accA
                  if (studentSort === "accuracy_asc") return accA - accB
                  if (studentSort === "sessions_desc") return b.sessions - a.sessions
                  if (studentSort === "name_asc") {
                    return (a.name || a.email).localeCompare(b.name || b.email)
                  }
                  const tA = a.lastActivity ? Date.parse(a.lastActivity) : 0
                  const tB = b.lastActivity ? Date.parse(b.lastActivity) : 0
                  return tB - tA
                })

              function exportCsv() {
                const headers = [
                  "Nombre",
                  "Email",
                  "Estado",
                  "Cursos / Tags",
                  "Nivel reciente",
                  "Sesiones",
                  "Precision %",
                  "Correctas",
                  "Total respuestas",
                  "Examenes entregados",
                  "Promedio examenes %",
                  "Alertas proctor",
                  "Ultima actividad",
                ]
                const escape = (val: unknown) => `"${String(val ?? "").replace(/"/g, '""')}"`
                const lines = [
                  headers.map(escape).join(","),
                  ...filteredStudents.map((s) => {
                    const acc =
                      s.totalAnswers > 0 ? Math.round((s.correctAnswers / s.totalAnswers) * 100) : ""
                    return [
                      s.name || s.email.split("@")[0],
                      s.email,
                      s.status === "paused" ? "Pausado" : "Activo",
                      (s.tags ?? []).join(" | "),
                      s.lastLevel ?? "",
                      s.sessions,
                      acc,
                      s.correctAnswers,
                      s.totalAnswers,
                      s.examsSubmitted ?? 0,
                      s.avgExamPercent ?? "",
                      s.examViolations ?? 0,
                      s.lastActivity ? new Date(s.lastActivity).toISOString() : "",
                    ]
                      .map(escape)
                      .join(",")
                  }),
                ]
                const blob = new Blob(["\ufeff" + lines.join("\n")], {
                  type: "text/csv;charset=utf-8;",
                })
                const url = URL.createObjectURL(blob)
                const a = document.createElement("a")
                a.href = url
                a.download = `wordshift-alumnos-${new Date().toISOString().slice(0, 10)}.csv`
                a.click()
                URL.revokeObjectURL(url)
              }

              return (
            <div className="flex flex-col gap-5">
              {/* 4 KPI Summary Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="border border-border bg-card rounded-lg p-4 flex flex-col gap-1">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                    Alumnos activos
                  </span>
                  <strong className="font-mono text-2xl font-bold text-foreground">
                    {activeCount}/{students.length}
                  </strong>
                </div>
                <div className="border border-border bg-card rounded-lg p-4 flex flex-col gap-1">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                    Precisión promedio
                  </span>
                  <strong className="font-mono text-2xl font-bold text-primary">
                    {globalAvgAcc !== null ? `${globalAvgAcc}%` : "—"}
                  </strong>
                </div>
                <div className="border border-border bg-card rounded-lg p-4 flex flex-col gap-1">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                    Actividad total
                  </span>
                  <strong className="font-mono text-2xl font-bold text-foreground">
                    {totalSessionsPlusExams}
                  </strong>
                  <span className="text-[11px] text-muted-foreground">sesiones + exámenes</span>
                </div>
                <div className="border border-border bg-card rounded-lg p-4 flex flex-col gap-1">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                    En seguimiento (&lt;60% / 7d)
                  </span>
                  <strong className="font-mono text-2xl font-bold text-amber-700">
                    {atRiskCount}
                  </strong>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold tracking-tight">Enrolled Students</h2>
                  <p className="text-sm text-muted-foreground">
                    Filtrá por estado, rendimiento, exámenes y exportá reportes en CSV.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={exportCsv}
                  disabled={filteredStudents.length === 0}
                  className="button-secondary py-1.5 px-3 text-xs flex items-center gap-1.5"
                >
                  <Download size={13} /> Exportar CSV ({filteredStudents.length})
                </button>
              </div>

              {/* Search & Combined Filters Toolbar */}
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5 bg-card border border-border rounded-lg p-3">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Buscar nombre, email o curso…"
                    className="input-field text-xs pl-8 py-1 min-h-8 w-full"
                  />
                </div>
                <select
                  value={studentTagFilter}
                  onChange={(e) => setStudentTagFilter(e.target.value)}
                  className="input-field text-xs py-1 min-h-8"
                  aria-label="Filtrar por curso o tag"
                >
                  <option value="all">Curso / Tag: Todos</option>
                  <option value="__untagged__">Sin curso / tag</option>
                  {allStudentTags.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label} ({t.count})
                    </option>
                  ))}
                </select>
                <select
                  value={studentStatusFilter}
                  onChange={(e) =>
                    setStudentStatusFilter(e.target.value as "all" | "active" | "paused")
                  }
                  className="input-field text-xs py-1 min-h-8"
                  aria-label="Filtrar por estado"
                >
                  <option value="all">Estado: Todos</option>
                  <option value="active">Solo activos</option>
                  <option value="paused">Solo pausados</option>
                </select>
                <select
                  value={studentRiskFilter}
                  onChange={(e) =>
                    setStudentRiskFilter(
                      e.target.value as "all" | "low_accuracy" | "inactive_7d" | "proctor_alerts",
                    )
                  }
                  className="input-field text-xs py-1 min-h-8"
                  aria-label="Filtrar por alerta"
                >
                  <option value="all">Filtro: Todos los alumnos</option>
                  <option value="low_accuracy">Precisión &lt; 60%</option>
                  <option value="inactive_7d">Inactivos +7 días</option>
                  <option value="proctor_alerts">Con alertas proctor en exámenes</option>
                </select>
                <select
                  value={studentSort}
                  onChange={(e) =>
                    setStudentSort(
                      e.target.value as
                        | "recent"
                        | "accuracy_desc"
                        | "accuracy_asc"
                        | "sessions_desc"
                        | "name_asc",
                    )
                  }
                  className="input-field text-xs py-1 min-h-8"
                  aria-label="Ordenar alumnos"
                >
                  <option value="recent">Orden: Última actividad</option>
                  <option value="accuracy_desc">Mayor precisión</option>
                  <option value="accuracy_asc">Menor precisión</option>
                  <option value="sessions_desc">Más sesiones</option>
                  <option value="name_asc">Nombre A–Z</option>
                </select>
              </div>

              {loading ? (
                <p className="text-sm text-muted-foreground">Loading students…</p>
              ) : filteredStudents.length === 0 ? (
                <div className="border border-dashed border-border bg-card/60 p-8 text-center text-muted-foreground">
                  <p>No se encontraron alumnos con los filtros actuales.</p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-border bg-card">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-border font-mono text-[11px] uppercase tracking-widest text-muted-foreground">
                        <th className="px-4 py-3 font-medium">Student</th>
                        <th className="px-4 py-3 font-medium">Sessions</th>
                        <th className="px-4 py-3 font-medium">Accuracy</th>
                        <th className="px-4 py-3 font-medium">Exámenes</th>
                        <th className="px-4 py-3 font-medium">Last Activity</th>
                        <th className="px-4 py-3 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredStudents.map((student) => {
                        const acc = student.totalAnswers > 0 ? Math.round((student.correctAnswers / student.totalAnswers) * 100) : null
                        return (
                          <tr key={student.userId} className="hover:bg-secondary/40 transition-colors">
                            <td className="px-4 py-4">
                              <div className="flex items-center gap-3">
                                <span className="flex size-9 shrink-0 items-center justify-center border border-border bg-secondary font-bold">
                                  <UserRound size={16} />
                                </span>
                                <div className="flex flex-col">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-medium text-foreground">{student.name || student.email.split("@")[0]}</span>
                                    {student.lastLevel && (
                                      <span className="tag text-[10px] font-mono py-0 px-1.5">
                                        {student.lastLevel}
                                      </span>
                                    )}
                                    {student.status === "paused" && (
                                      <span className="tag text-[10px] font-mono border-amber-500/50 text-amber-800 bg-amber-50 py-0.5 px-1.5">
                                        Paused
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-xs text-muted-foreground">{student.email}</span>
                                  {(student.tags?.length ?? 0) > 0 && (
                                    <div className="flex flex-wrap items-center gap-1 mt-1">
                                      {student.tags!.map((tag) => {
                                        const tagKey = tag.toLowerCase()
                                        const isActive = studentTagFilter === tagKey
                                        return (
                                          <button
                                            key={tag}
                                            type="button"
                                            onClick={() =>
                                              setStudentTagFilter((prev) =>
                                                prev === tagKey ? "all" : tagKey,
                                              )
                                            }
                                            title={
                                              isActive
                                                ? "Quitar filtro por este grupo"
                                                : `Filtrar por ${tag}`
                                            }
                                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                                              isActive
                                                ? "border-primary bg-primary text-primary-foreground"
                                                : "border-primary/35 bg-primary/10 text-primary hover:bg-primary/20"
                                            }`}
                                          >
                                            <Tag size={9} /> {tag}
                                          </button>
                                        )
                                      })}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-4 font-mono">{student.sessions}</td>
                            <td className="px-4 py-4 font-mono">
                              <span className={acc !== null && acc < 60 ? "text-destructive font-semibold" : ""}>
                                {acc === null ? "—" : `${acc}%`}
                              </span>
                              <span className="ml-1.5 text-xs text-muted-foreground">
                                ({student.correctAnswers}/{student.totalAnswers})
                              </span>
                            </td>
                            <td className="px-4 py-4 font-mono text-xs">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>
                                  {student.examsSubmitted ?? 0} entr.
                                  {typeof student.avgExamPercent === "number"
                                    ? ` · ${student.avgExamPercent}%`
                                    : ""}
                                </span>
                                {(student.examViolations ?? 0) > 0 && (
                                  <span className="tag text-[10px] text-amber-800 border-amber-500/50 bg-amber-50 py-0 px-1">
                                    <AlertTriangle size={10} className="mr-0.5" />
                                    {student.examViolations}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-4 text-xs text-muted-foreground">{formatDate(student.lastActivity)}</td>
                            <td className="px-4 py-4 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => openTagModal(student)}
                                  className="icon-button size-8 text-primary"
                                  title="Asignar curso o tags"
                                  aria-label="Asignar curso o tags"
                                >
                                  <Tag size={14} />
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void toggleStudentStatus(student)}
                                  className="icon-button size-8"
                                  title={student.status === "paused" ? "Resume student" : "Pause student"}
                                  aria-label={student.status === "paused" ? "Resume student" : "Pause student"}
                                >
                                  {student.status === "paused" ? (
                                    <PlayCircle size={15} className="text-primary" />
                                  ) : (
                                    <PauseCircle size={15} className="text-amber-700" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void deleteStudent(student)}
                                  className="icon-button size-8 text-destructive hover:bg-destructive/10"
                                  title="Remove student"
                                  aria-label="Remove student"
                                >
                                  <Trash2 size={14} />
                                </button>
                                <button
                                  onClick={() => inspectStudent(student.userId)}
                                  className="button-secondary text-xs py-1 px-3 min-h-8"
                                >
                                  View Details <ChevronRight size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
              )
            })()
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: TOPICS & LEVELS MANAGEMENT */}
      {/* ========================================================================= */}
      {activeTab === "topics" && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">Topic Catalog ({topics.length})</h2>
              <p className="text-sm text-muted-foreground">Create, edit, delete, or move topics between CEFR levels.</p>
            </div>
            <button
              onClick={openCreateTopic}
              className="button-primary py-1.5 text-xs self-start flex items-center gap-1"
            >
              <Plus size={14} /> Create Topic
            </button>
          </div>

          {/* Level Filter and Search */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-mono text-muted-foreground mr-1">Level:</span>
              <button
                onClick={() => setTopicLevelFilter("all")}
                className={`px-2.5 py-1 text-xs font-medium rounded ${
                  topicLevelFilter === "all" ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                }`}
              >
                All
              </button>
              {cefrLevels.map((lvl) => (
                <button
                  key={lvl.id}
                  onClick={() => setTopicLevelFilter(lvl.id)}
                  className={`px-2 py-1 text-xs font-medium rounded ${
                    topicLevelFilter === lvl.id ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                  }`}
                >
                  {lvl.code}
                </button>
              ))}
            </div>

            <div className="relative min-w-56">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={topicSearch}
                onChange={(e) => setTopicSearch(e.target.value)}
                placeholder="Search topics..."
                className="input-field pl-8 py-1 text-xs w-full"
              />
            </div>
          </div>

          {/* Topic Create / Edit Modal (Full Theory & Overview Editor) */}
          {(creatingTopic || editingTopic) && (
            <div className="modal-backdrop" role="presentation">
              <div className="modal-panel max-w-3xl max-h-[90vh] flex flex-col p-0 overflow-hidden">
                {/* Modal Header */}
                <div className="flex items-center justify-between border-b border-border p-5 bg-card">
                  <div className="flex items-center gap-2">
                    <BookOpen size={18} className="text-primary" />
                    <h3 className="text-lg font-semibold text-foreground">
                      {editingTopic ? `Editar Tema: ${editingTopic.title}` : "Crear Nuevo Tema"}
                    </h3>
                  </div>
                  <button
                    onClick={() => {
                      setCreatingTopic(false)
                      setEditingTopic(null)
                    }}
                    className="icon-button"
                  >
                    <X size={16} />
                  </button>
                </div>

                {/* Tabs for General vs Theory */}
                <div className="flex items-center gap-2 border-b border-border bg-secondary/30 px-5 pt-3">
                  <button
                    type="button"
                    onClick={() => setTopicFormTab("general")}
                    className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors ${
                      topicFormTab === "general"
                        ? "border-primary text-primary font-bold"
                        : "border-transparent text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    1. Información General
                  </button>
                  <button
                    type="button"
                    onClick={() => setTopicFormTab("theory")}
                    className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
                      topicFormTab === "theory"
                        ? "border-primary text-primary font-bold"
                        : "border-transparent text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Sparkles size={13} /> 2. Topic Overview & Theory (Estructura, Imagen, Ejemplos)
                  </button>
                </div>

                <form onSubmit={saveTopic} className="flex flex-col flex-1 overflow-y-auto p-6 gap-5">
                  {topicFormTab === "general" ? (
                    <div className="flex flex-col gap-4 animate-in fade-in">
                      <label className="flex flex-col gap-1 text-xs font-semibold text-foreground">
                        Título del Tema (Topic Title)
                        <input
                          type="text"
                          required
                          value={topicForm.title}
                          onChange={(e) => setTopicForm({ ...topicForm, title: e.target.value })}
                          placeholder="e.g. Present simple forms of 'to be': am/is/are"
                          className="input-field text-sm"
                        />
                      </label>

                      <div className="grid sm:grid-cols-2 gap-4">
                        <label className="flex flex-col gap-1 text-xs font-semibold text-foreground">
                          Nivel CEFR (CEFR Level)
                          <select
                            value={topicForm.level}
                            onChange={(e) => setTopicForm({ ...topicForm, level: e.target.value as CefrLevel })}
                            className="input-field text-sm"
                          >
                            {cefrLevels.map((lvl) => (
                              <option key={lvl.id} value={lvl.id}>
                                {lvl.code} {lvl.exam} ({lvl.band})
                              </option>
                            ))}
                          </select>
                        </label>

                        {!editingTopic && (
                          <label className="flex flex-col gap-1 text-xs font-semibold text-foreground">
                            Slug identificador (URL)
                            <input
                              type="text"
                              value={topicForm.slug}
                              onChange={(e) => setTopicForm({ ...topicForm, slug: e.target.value })}
                              placeholder="present-simple-to-be"
                              className="input-field text-sm font-mono"
                            />
                          </label>
                        )}
                      </div>

                      <label className="flex flex-col gap-1 text-xs font-semibold text-foreground">
                        Descripción Resumida (Description)
                        <textarea
                          rows={2}
                          value={topicForm.description}
                          onChange={(e) => setTopicForm({ ...topicForm, description: e.target.value })}
                          placeholder="Breve resumen del contenido para los estudiantes..."
                          className="input-field text-sm"
                        />
                      </label>

                      <label className="flex flex-col gap-1 text-xs font-semibold text-foreground">
                        Enfoque Gramatical (Grammar Focus & Context para IA)
                        <textarea
                          rows={3}
                          value={topicForm.focus}
                          onChange={(e) => setTopicForm({ ...topicForm, focus: e.target.value })}
                          placeholder="Instrucciones lingüísticas y patrones gramaticales que la IA y el generador usarán..."
                          className="input-field text-sm"
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-6 animate-in fade-in">
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3.5">
                        <div className="text-xs">
                          <p className="font-semibold text-primary">Generación inteligente de teoría</p>
                          <p className="text-[11px] text-muted-foreground">
                            Genera explicación, reglas, ejemplos cotidianos y tips calibrados al nivel CEFR (bilingüe real en Kids, 100% inglés en B1+–C2).
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={generatingTheory}
                          onClick={() => void generateTopicTheoryWithAi()}
                          className="button-primary py-1.5 px-3 text-xs flex items-center gap-1.5 shrink-0"
                        >
                          <Sparkles size={13} className={generatingTheory ? "animate-pulse" : ""} />
                          {generatingTheory
                            ? "Generando teoría…"
                            : "Regenerar teoría con IA (Gemini Helium)"}
                        </button>
                      </div>

                      {/* Subtitle / Concept */}
                      <div className="flex flex-col gap-1.5 border border-border p-4 rounded-lg bg-secondary/20">
                        <span className="text-xs font-bold uppercase tracking-wider text-primary">
                          Subtítulo / Concepto Explicativo del Tema
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          Para Young Learners (Starters, Movers, Flyers), incluye explicaciones en español fáciles de entender para niños.
                        </span>
                        <textarea
                          rows={3}
                          value={topicForm.concept}
                          onChange={(e) => setTopicForm({ ...topicForm, concept: e.target.value })}
                          className="input-field text-xs leading-relaxed"
                          placeholder="The verb 'to be' has three forms: am, is, are. 🇪🇸 En español: El verbo 'to be' significa 'ser' o 'estar'..."
                        />
                      </div>

                      {/* Key Grammar Formulas */}
                      <div className="flex flex-col gap-3 border border-border p-4 rounded-lg bg-secondary/20">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                            <Sparkles size={14} /> Key Grammar Structures (Reglas y Fórmulas)
                          </span>
                          <button
                            type="button"
                            onClick={addTopicFormula}
                            className="button-secondary py-1 px-2 text-xs flex items-center gap-1 font-semibold"
                          >
                            <Plus size={13} /> Añadir Regla
                          </button>
                        </div>

                        <div className="flex flex-col gap-2">
                          {topicForm.formula.map((item, idx) => (
                            <div key={idx} className="flex items-center gap-2 bg-card p-2 rounded border border-border">
                              <input
                                type="text"
                                value={item.label}
                                onChange={(e) => updateTopicFormula(idx, "label", e.target.value)}
                                className="input-field w-32 shrink-0 text-xs font-mono uppercase font-bold"
                                placeholder="AFIRMATIVO..."
                              />
                              <input
                                type="text"
                                value={item.text}
                                onChange={(e) => updateTopicFormula(idx, "text", e.target.value)}
                                className="input-field flex-1 text-xs"
                                placeholder="I + am | He/She/It + is | You/We/They + are"
                              />
                              <button
                                type="button"
                                onClick={() => removeTopicFormula(idx)}
                                className="p-1.5 text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Optional Structure Diagram / Image */}
                      <TopicDiagramField
                        imageUrl={topicForm.imageUrl}
                        imageCaption={topicForm.imageCaption}
                        onChangeImageUrl={(url) =>
                          setTopicForm((prev) => ({ ...prev, imageUrl: url }))
                        }
                        onChangeImageCaption={(caption) =>
                          setTopicForm((prev) => ({ ...prev, imageCaption: caption }))
                        }
                      />

                      {/* Natural Examples */}
                      <div className="flex flex-col gap-3 border border-border p-4 rounded-lg bg-secondary/20">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                            <CheckCircle2 size={14} /> Natural Examples (Ejemplos con Traducción y Tip)
                          </span>
                          <button
                            type="button"
                            onClick={addTopicExample}
                            className="button-secondary py-1 px-2 text-xs flex items-center gap-1 font-semibold"
                          >
                            <Plus size={13} /> Añadir Ejemplo
                          </button>
                        </div>

                        <div className="flex flex-col gap-3">
                          {topicForm.examples.map((ex, idx) => (
                            <div key={idx} className="flex flex-col gap-2 bg-card p-3 rounded border border-border">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-primary">Ejemplo #{idx + 1}</span>
                                <button
                                  type="button"
                                  onClick={() => removeTopicExample(idx)}
                                  className="p-1 text-muted-foreground hover:text-destructive"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                              <div className="grid gap-2 sm:grid-cols-2">
                                <input
                                  type="text"
                                  value={ex.en}
                                  onChange={(e) => updateTopicExample(idx, "en", e.target.value)}
                                  className="input-field text-xs font-serif font-medium"
                                  placeholder="Oración en inglés (e.g. I am a student.)..."
                                />
                                <input
                                  type="text"
                                  value={ex.es}
                                  onChange={(e) => updateTopicExample(idx, "es", e.target.value)}
                                  className="input-field text-xs italic"
                                  placeholder="Traducción al español (e.g. Yo soy estudiante.)..."
                                />
                              </div>
                              <input
                                type="text"
                                value={ex.tip || ""}
                                onChange={(e) => updateTopicExample(idx, "tip", e.target.value)}
                                className="input-field text-xs bg-secondary/40"
                                placeholder="Tip pedagógico (e.g. Usar 'am' solo con el pronombre 'I')..."
                              />
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Tips & Common Mistakes */}
                      <div className="flex flex-col gap-3 border border-border p-4 rounded-lg bg-secondary/20">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-amber-500 flex items-center gap-1.5">
                            <Lightbulb size={14} /> Tips & Errores Comunes a Evitar
                          </span>
                          <button
                            type="button"
                            onClick={addTopicTip}
                            className="button-secondary py-1 px-2 text-xs flex items-center gap-1 font-semibold"
                          >
                            <Plus size={13} /> Añadir Tip
                          </button>
                        </div>

                        <div className="flex flex-col gap-2">
                          {topicForm.tips.map((tip, idx) => (
                            <div key={idx} className="flex items-center gap-2 bg-card p-2 rounded border border-border">
                              <input
                                type="text"
                                value={tip}
                                onChange={(e) => updateTopicTip(idx, e.target.value)}
                                className="input-field flex-1 text-xs"
                                placeholder="Consejo pedagógico o error común a evitar..."
                              />
                              <button
                                type="button"
                                onClick={() => removeTopicTip(idx)}
                                className="p-1 text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Key Topic Words & Phonetics */}
                      <div className="flex flex-col gap-1.5 border border-border p-4 rounded-lg bg-secondary/20">
                        <span className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                          <Volume2 size={14} /> Palabras Clave del Tema (Audio y Fonética)
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          Palabras separadas por comas. El sistema genera los botones interactivos con audio y fonética.
                        </span>
                        <input
                          type="text"
                          value={topicForm.keyWords}
                          onChange={(e) => setTopicForm({ ...topicForm, keyWords: e.target.value })}
                          className="input-field text-xs font-mono"
                          placeholder="am, is, are, student, teacher, school, happy"
                        />
                      </div>
                    </div>
                  )}

                  {/* Modal Footer */}
                  <div className="flex items-center justify-between border-t border-border pt-4 mt-auto">
                    <div className="flex items-center gap-2">
                      {topicFormTab === "general" ? (
                        <button
                          type="button"
                          onClick={() => setTopicFormTab("theory")}
                          className="button-secondary text-xs flex items-center gap-1"
                        >
                          Siguiente: Editar Teoría <ChevronRight size={13} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setTopicFormTab("general")}
                          className="button-secondary text-xs flex items-center gap-1"
                        >
                          <ArrowLeft size={13} /> Volver a General
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingTopic(false)
                          setEditingTopic(null)
                        }}
                        className="button-secondary text-xs"
                      >
                        Cancelar
                      </button>
                      <button type="submit" disabled={busy} className="button-primary text-xs flex items-center gap-1">
                        {busy ? "Guardando..." : "Guardar Tema"}
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Move Level Modal */}
          {movingTopic && (
            <div className="modal-backdrop" role="presentation">
              <div className="modal-panel max-w-md">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold">Move Topic Level</h3>
                  <button onClick={() => setMovingTopic(null)} className="icon-button">
                    <X size={16} />
                  </button>
                </div>
                <div className="flex flex-col gap-4 mt-4">
                  <p className="text-sm text-muted-foreground">
                    Move <strong>&quot;{movingTopic.title}&quot;</strong> from <strong>{movingTopic.level}</strong> to another level. All its exercises will also be updated.
                  </p>
                  <label className="flex flex-col gap-1 text-xs font-medium">
                    Destination Level
                    <select
                      value={moveTargetLevel}
                      onChange={(e) => setMoveTargetLevel(e.target.value as CefrLevel)}
                      className="input-field text-sm"
                    >
                      {cefrLevels.map((lvl) => (
                        <option key={lvl.id} value={lvl.id}>
                          {lvl.code} {lvl.exam}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex justify-end gap-2 mt-2">
                    <button onClick={() => setMovingTopic(null)} className="button-secondary text-xs">
                      Cancel
                    </button>
                    <button onClick={submitMoveTopic} disabled={busy} className="button-primary text-xs">
                      Confirm Move
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Topics Grid */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredTopicsList.map((t) => (
              <div key={`${t.slug}-${t.level}`} className="border border-border bg-card p-5 flex flex-col justify-between gap-4">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="tag text-[10px] font-mono">{t.level}</span>
                    <span className="text-xs font-mono text-muted-foreground">{t.exerciseCount} exercises</span>
                  </div>
                  <h3 className="font-semibold text-base leading-tight">{t.title}</h3>
                  <p className="text-xs text-muted-foreground line-clamp-2">{t.description || t.focus}</p>
                </div>

                <div className="flex items-center justify-between border-t border-border pt-3">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => openEditTopic(t)}
                      className="icon-button size-8"
                      title="Edit topic & theory"
                    >
                      <Edit2 size={13} />
                    </button>
                    <button
                      onClick={() => {
                        setMovingTopic(t)
                        setMoveTargetLevel(t.level)
                      }}
                      className="icon-button size-8 text-primary"
                      title="Move to another level"
                    >
                      <MoveRight size={13} />
                    </button>
                    <button
                      onClick={() => deleteTopic(t.id)}
                      className="icon-button size-8 text-destructive"
                      title="Delete topic"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>

                  <button
                    onClick={() => {
                      setExerciseLevel(t.level)
                      setSelectedTopicSlug(t.slug)
                      setActiveTab("exercises")
                    }}
                    className="button-secondary text-[11px] py-1 px-2.5"
                  >
                    View Exercises <ChevronRight size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: EXERCISE BANK (CRUD + AI GENERATION) */}
      {/* ========================================================================= */}
      {activeTab === "exercises" && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-4">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">Exercise Bank Management</h2>
              <p className="text-sm text-muted-foreground">
                View, manually add, edit, delete, or generate new questions with Gemini AI for any topic.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  setEditingExercise(null)
                  resetExerciseForm()
                  setCreatingExercise(true)
                }}
                className="button-secondary py-1.5 text-xs"
              >
                <Plus size={14} /> Add Manual Question
              </button>
              <select
                value={aiMode}
                onChange={(e) => setAiMode(e.target.value as ExerciseGenMode)}
                className="input-field py-1 text-xs w-56"
                disabled={generatingAi}
                aria-label="Exercise generation format"
              >
                <optgroup label="Ejercicios rápidos">
                  <option value="interactive_mix">Mixto interactivo (Todos)</option>
                  <option value="mixed">Mixto (MC + Abierta)</option>
                  <option value="multiple_choice">Opción múltiple</option>
                  <option value="open_response">Respuesta abierta</option>
                  <option value="match_pairs">Match Pairs (Conectar)</option>
                  <option value="word_scramble">Ordenar oración</option>
                  <option value="flashcard">Flashcards</option>
                  <option value="pronunciation">Pronunciación</option>
                </optgroup>
                <optgroup label="Cambridge Trainer (4 Skills)">
                  <option value="cambridge_reading">Cambridge Trainer - Reading</option>
                  <option value="cambridge_listening">Cambridge Trainer - Listening</option>
                  <option value="cambridge_speaking">Cambridge Trainer - Speaking</option>
                  <option value="cambridge_writing">Cambridge Trainer - Writing</option>
                </optgroup>
              </select>
              <select
                value={aiTier}
                onChange={(e) => setAiTier(e.target.value as "heavy" | "lightweight")}
                className="input-field py-1 text-xs w-44"
                disabled={generatingAi}
                aria-label="Gemini model tier"
              >
                <option value="heavy">Gemini Helium</option>
                <option value="lightweight">3.5 Flash-Lite</option>
              </select>
              <select
                value={aiCount}
                onChange={(e) => setAiCount(Number(e.target.value))}
                className="input-field py-1 text-xs w-20"
                disabled={generatingAi}
                aria-label="Number of questions"
              >
                <option value={5}>5 Qs</option>
                <option value={10}>10 Qs</option>
                <option value={20}>20 Qs</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground px-2 py-1 border border-border rounded bg-card cursor-pointer">
                <input
                  type="checkbox"
                  checked={previewBeforeSave}
                  onChange={(e) => setPreviewBeforeSave(e.target.checked)}
                  className="accent-primary"
                />
                Vista previa antes de guardar
              </label>
              <button
                onClick={generateWithAi}
                disabled={generatingAi || !selectedTopicSlug}
                className="button-primary py-1.5 text-xs bg-primary text-primary-foreground flex items-center gap-1.5"
              >
                <Sparkles size={14} />
                {generatingAi ? "Generating with Gemini…" : `Generate ${aiCount} with AI`}
              </button>
            </div>
          </div>

          {/* Level & Topic Selector */}
          <div className="grid gap-4 md:grid-cols-2 bg-card border border-border p-4">
            <label className="flex flex-col gap-1 text-xs font-medium">
              Filter Level:
              <select
                value={exerciseLevel}
                onChange={(e) => setExerciseLevel(e.target.value as CefrLevel)}
                className="input-field text-sm"
              >
                {cefrLevels.map((lvl) => (
                  <option key={lvl.id} value={lvl.id}>
                    {lvl.code} {lvl.exam} ({topics.filter((t) => t.level === lvl.id).length} topics)
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium">
              Select Topic:
              <select
                value={selectedTopicSlug}
                onChange={(e) => {
                  setSelectedTopicSlug(e.target.value)
                  void fetchExercisesForTopic(e.target.value, exerciseLevel)
                }}
                className="input-field text-sm"
              >
                {topics
                  .filter((t) => t.level === exerciseLevel)
                  .map((t) => (
                    <option key={t.slug} value={t.slug}>
                      {t.title} ({t.exerciseCount} qs)
                    </option>
                  ))}
              </select>
            </label>
          </div>

          {/* Teacher Prompt Observations + Exercise Theme + Cambridge Reading Book Capture */}
          <div className="bg-card border border-border p-4 flex flex-col gap-4 rounded-lg">
            <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <label className="flex flex-col gap-1.5 text-xs font-medium sm:w-64 shrink-0">
                <span>Área / Track del ejercicio</span>
                <select
                  value={genTrackTag}
                  onChange={(e) => setGenTrackTag(e.target.value as ExerciseTrackId)}
                  className="input-field text-xs py-2"
                >
                  {EXERCISE_TRACKS.map((track) => (
                    <option key={track.id} value={track.id}>
                      {track.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span>Tema o palabras clave del ejercicio (opcional)</span>
                  {exerciseTheme.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => setExerciseTheme("")}
                      className="text-[11px] text-muted-foreground hover:text-foreground underline"
                    >
                      Limpiar
                    </button>
                  )}
                </span>
                <input
                  type="text"
                  value={exerciseTheme}
                  onChange={(e) => setExerciseTheme(e.target.value)}
                  placeholder="Ej: animales, comida, deportes, escuela, pets..."
                  className="input-field text-xs py-2"
                  maxLength={250}
                />
              </label>
            </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {quickExerciseThemes.map((label) => {
                  const isActive = exerciseTheme
                    .split(",")
                    .some((part) => part.trim().toLowerCase() === label.toLowerCase())
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => toggleQuickExerciseTheme(label)}
                      className={`px-2.5 py-1 rounded border text-[11px] font-medium transition-colors ${
                        isActive
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Opcional: indicá una temática o palabras clave para enfocar el vocabulario de los ejercicios (se prioriza el banco Cambridge del nivel elegido).
              </p>
            </div>

            <label className="flex flex-col gap-1.5 text-xs font-medium border-t border-border pt-4">
              <span className="flex items-center justify-between gap-2">
                <span>Observaciones e indicaciones para la IA (opcional)</span>
                {teacherNotes.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTeacherNotes("")}
                    className="text-[11px] text-muted-foreground hover:text-foreground underline"
                  >
                    Limpiar notas
                  </button>
                )}
              </span>
              <textarea
                rows={2}
                value={teacherNotes}
                onChange={(e) => setTeacherNotes(e.target.value)}
                placeholder="Ej: Usá contextos escolares, mensajes SMS cortos estilo Cambridge Reading Part 1 con 3 opciones (A/B/C), evitá vocabulario técnico..."
                className="input-field text-xs py-2"
                maxLength={1200}
              />
            </label>

            {aiMode === "cambridge_listening" && (
              <div className="border-t border-border pt-4 flex flex-col gap-3">
                <div>
                  <p className="text-xs font-semibold text-primary">
                    Cambridge Trainer - Listening · Audio del docente
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Grabá un audio, subí un MP3/WAV/M4A o pegá un link de YouTube (solo audio para el alumno).
                  </p>
                </div>
                <TeacherAudioSourcePicker value={listeningDraft} onChange={setListeningDraft} />
              </div>
            )}

            {aiMode === "cambridge_speaking" && (
              <div className="border-t border-border pt-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-primary">
                      Cambridge Trainer - Speaking · Modalidad
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Elegí Speaking Part 1 guiado con voz + opciones o Speaking Part 2 con análisis visual de foto y Gemini 4 Live.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSpeakingModeDraft("guided_choices")}
                      className={`px-3 py-1.5 rounded border text-xs font-medium transition-colors ${
                        speakingModeDraft === "guided_choices"
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Part 1 · Respuesta guiada por voz
                    </button>
                    <button
                      type="button"
                      onClick={() => setSpeakingModeDraft("photo_discussion")}
                      className={`px-3 py-1.5 rounded border text-xs font-medium transition-colors ${
                        speakingModeDraft === "photo_discussion"
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Part 2 · Conversación sobre foto (IA Live)
                    </button>
                  </div>
                </div>
                {speakingModeDraft === "photo_discussion" && speakingPhotoUrl && (
                  <p className="text-[11px] font-mono text-primary">
                    ✓ Fotografía persistida para el alumno: {speakingPhotoUrl}
                  </p>
                )}
              </div>
            )}

            {(aiMode === "cambridge_reading" ||
              aiMode === "cambridge_writing" ||
              aiMode === "cambridge_listening" ||
              aiMode === "cambridge_speaking") && (
              <div className="border-t border-border pt-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-primary">
                      {aiMode === "cambridge_writing"
                        ? "Cambridge Trainer - Writing · Capturas del libro (opcional)"
                        : aiMode === "cambridge_listening"
                        ? "Capturas de preguntas del libro (opcional)"
                        : aiMode === "cambridge_speaking"
                        ? speakingModeDraft === "photo_discussion"
                          ? "Cambridge Speaking Part 2 · Fotografía del libro / escena"
                          : "Cambridge Speaking Part 1 · Captura de libro (opcional)"
                        : "Cambridge Trainer - Reading · Capturas del libro (opcional)"}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Subí, arrastrá o pegá (Ctrl+V) hasta 4 capturas de páginas del libro para digitalizarlas o crear variantes.
                    </p>
                  </div>
                  {aiMode !== "cambridge_listening" && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCaptureMode("digitize")}
                        className={`px-3 py-1.5 rounded border text-xs font-medium transition-colors ${
                          captureMode === "digitize"
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Digitalizar página original
                      </button>
                      <button
                        type="button"
                        onClick={() => setCaptureMode("similar")}
                        className={`px-3 py-1.5 rounded border text-xs font-medium transition-colors ${
                          captureMode === "similar"
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Generar variante similar original
                      </button>
                    </div>
                  )}
                </div>

                <div
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDraggingBookImages(true)
                  }}
                  onDragLeave={() => setDraggingBookImages(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDraggingBookImages(false)
                    if (e.dataTransfer.files?.length) {
                      void handleAddBookFiles(e.dataTransfer.files)
                    }
                  }}
                  onPaste={(e) => {
                    const items = Array.from(e.clipboardData?.items ?? [])
                    const files = items
                      .filter((it) => it.type.startsWith("image/"))
                      .map((it) => it.getAsFile())
                      .filter((f): f is File => Boolean(f))
                    if (files.length > 0) {
                      e.preventDefault()
                      void handleAddBookFiles(files)
                    }
                  }}
                  tabIndex={0}
                  className={`border-2 border-dashed rounded-md p-4 transition-colors outline-none focus:border-primary ${
                    draggingBookImages
                      ? "border-primary bg-primary/10"
                      : "border-border bg-secondary/20"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Upload size={15} className="text-primary shrink-0" />
                      <span>
                        Arrastrá capturas aquí, pegá desde portapapeles (Ctrl+V) o seleccioná archivos ({bookImages.length}/4).
                      </span>
                    </div>
                    <label className="button-secondary py-1 px-3 text-xs cursor-pointer inline-flex items-center gap-1.5">
                      <Upload size={13} /> Elegir imágenes
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="sr-only"
                        onChange={(e) => {
                          if (e.target.files?.length) {
                            void handleAddBookFiles(e.target.files)
                            e.target.value = ""
                          }
                        }}
                      />
                    </label>
                  </div>

                  {bookImages.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
                      {bookImages.map((img) => (
                        <div
                          key={img.id}
                          className="relative border border-border rounded bg-card p-1.5 flex flex-col gap-1"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setBookImages((prev) => prev.filter((item) => item.id !== img.id))
                            }
                            className="absolute -top-2 -right-2 size-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center shadow"
                            title="Quitar captura"
                          >
                            <X size={11} />
                          </button>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={img.previewUrl}
                            alt={img.name}
                            className="w-full h-24 object-cover rounded bg-secondary/40"
                          />
                          <span className="text-[10px] font-mono text-muted-foreground truncate">
                            {img.name}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* AI Preview Review Panel */}
          {previewItems.length > 0 && (
            <div className="border-2 border-primary/50 bg-card p-5 flex flex-col gap-4 rounded-lg shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                <div>
                  <h3 className="text-base font-semibold flex items-center gap-2 text-primary">
                    <Sparkles size={16} /> Vista previa editable ({previewItems.filter((i) => i.selected).length}/{previewItems.length} seleccionados)
                  </h3>
                  {(previewMeta?.modelUsed || previewMeta?.qaText) && (
                    <p className="text-xs text-muted-foreground font-mono mt-0.5">
                      {[previewMeta.modelUsed, previewMeta.qaText].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {previewItems.length < lastRequestedCount && (
                    <button
                      type="button"
                      onClick={() => void fillMissingPreviewItems()}
                      disabled={savingPreview || fillingMissing || regeneratingPreviewId !== null}
                      className="button-secondary py-1.5 px-3 text-xs min-h-8 border-primary/50 text-primary flex items-center gap-1.5"
                    >
                      <RefreshCw size={12} className={fillingMissing ? "animate-spin" : ""} />
                      {fillingMissing
                        ? "Completando…"
                        : `+ Completar faltantes (${lastRequestedCount - previewItems.length})`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewItems([])
                      setPreviewMeta(null)
                    }}
                    disabled={savingPreview}
                    className="button-secondary py-1.5 px-3 text-xs min-h-8"
                  >
                    Descartar vista previa
                  </button>
                  <button
                    type="button"
                    onClick={() => void saveSelectedPreviewItems()}
                    disabled={savingPreview || previewItems.every((i) => !i.selected)}
                    className="button-primary py-1.5 px-4 text-xs min-h-8"
                  >
                    {savingPreview
                      ? "Guardando…"
                      : `Guardar ${previewItems.filter((i) => i.selected).length} seleccionados en el banco`}
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-3 max-h-[32rem] overflow-y-auto pr-1">
                {previewItems.map((item, idx) => {
                  const typeLabel = EXERCISE_TYPE_LABELS[item.exerciseType]?.shortEs ?? item.exerciseType
                  return (
                    <div
                      key={item.localId}
                      className={`border rounded p-4 flex flex-col gap-2.5 transition-opacity ${
                        item.selected ? "border-border bg-background" : "border-border/50 bg-secondary/25 opacity-60"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) =>
                              setPreviewItems((prev) =>
                                prev.map((p) =>
                                  p.localId === item.localId ? { ...p, selected: e.target.checked } : p,
                                ),
                              )
                            }
                            className="accent-primary"
                          />
                          <span>#{idx + 1}</span>
                          <span className="tag text-[10px] font-mono text-primary border-primary/40">
                            {typeLabel}
                          </span>
                        </label>
                        <div className="flex items-center gap-2">
                          {item.word && <span className="tag text-[10px] font-mono">{item.word}</span>}
                          <button
                            type="button"
                            onClick={() => void regenerateSinglePreviewItem(item.localId)}
                            disabled={regeneratingPreviewId !== null || savingPreview || fillingMissing}
                            className="button-secondary py-1 px-2 text-[11px] min-h-7 flex items-center gap-1"
                            title="Regenerar este ejercicio con IA"
                          >
                            <RefreshCw
                              size={11}
                              className={regeneratingPreviewId === item.localId ? "animate-spin" : ""}
                            />
                            {regeneratingPreviewId === item.localId ? "Regenerando…" : "Regenerar"}
                          </button>
                        </div>
                      </div>

                      <input
                        type="text"
                        value={item.prompt}
                        onChange={(e) =>
                          setPreviewItems((prev) =>
                            prev.map((p) =>
                              p.localId === item.localId ? { ...p, prompt: e.target.value } : p,
                            ),
                          )
                        }
                        className="input-field text-sm font-medium min-h-9 py-1"
                        aria-label={`Preview prompt ${idx + 1}`}
                      />

                      {(item.exerciseType === "multiple_choice" || item.exerciseType === "cambridge_reading") &&
                        item.exerciseType === "cambridge_reading" &&
                        item.payload &&
                        "body" in item.payload && (
                          <div className="border border-primary/30 rounded bg-secondary/20 p-3 flex flex-col gap-2 text-xs">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              <select
                                value={(item.payload as CambridgeReadingPayload).artifactType}
                                onChange={(e) => {
                                  const nextType = e.target.value as CambridgeReadingArtifactType
                                  setPreviewItems((prev) =>
                                    prev.map((p) =>
                                      p.localId === item.localId && p.payload && "body" in p.payload
                                        ? {
                                            ...p,
                                            payload: { ...p.payload, artifactType: nextType },
                                          }
                                        : p,
                                    ),
                                  )
                                }}
                                className="input-field text-[11px] min-h-7 py-0.5"
                                aria-label={`Artifact type ${idx + 1}`}
                              >
                                <option value="phone_sms">SMS / WhatsApp</option>
                                <option value="email">Email</option>
                                <option value="sign_notice">Cartel / Aviso</option>
                                <option value="ad_blurb">Folleto / Reseña</option>
                                <option value="passage">Pasaje / Lectura</option>
                              </select>
                              <input
                                type="text"
                                value={(item.payload as CambridgeReadingPayload).sender ?? ""}
                                onChange={(e) =>
                                  setPreviewItems((prev) =>
                                    prev.map((p) =>
                                      p.localId === item.localId && p.payload && "body" in p.payload
                                        ? {
                                            ...p,
                                            payload: { ...p.payload, sender: e.target.value || undefined },
                                          }
                                        : p,
                                    ),
                                  )
                                }
                                placeholder="From / Emisor"
                                className="input-field text-[11px] min-h-7 py-0.5"
                              />
                              <input
                                type="text"
                                value={(item.payload as CambridgeReadingPayload).subject ?? ""}
                                onChange={(e) =>
                                  setPreviewItems((prev) =>
                                    prev.map((p) =>
                                      p.localId === item.localId && p.payload && "body" in p.payload
                                        ? {
                                            ...p,
                                            payload: { ...p.payload, subject: e.target.value || undefined },
                                          }
                                        : p,
                                    ),
                                  )
                                }
                                placeholder="Asunto / Título"
                                className="input-field text-[11px] min-h-7 py-0.5"
                              />
                              <input
                                type="text"
                                value={(item.payload as CambridgeReadingPayload).questionStem ?? ""}
                                onChange={(e) =>
                                  setPreviewItems((prev) =>
                                    prev.map((p) =>
                                      p.localId === item.localId && p.payload && "body" in p.payload
                                        ? {
                                            ...p,
                                            payload: {
                                              ...p.payload,
                                              questionStem: e.target.value || undefined,
                                            },
                                          }
                                        : p,
                                    ),
                                  )
                                }
                                placeholder="Question stem (opcional)"
                                className="input-field text-[11px] min-h-7 py-0.5"
                              />
                            </div>
                            <textarea
                              rows={3}
                              value={(item.payload as CambridgeReadingPayload).body}
                              onChange={(e) =>
                                setPreviewItems((prev) =>
                                  prev.map((p) =>
                                    p.localId === item.localId && p.payload && "body" in p.payload
                                      ? {
                                          ...p,
                                          payload: { ...p.payload, body: e.target.value },
                                        }
                                      : p,
                                  ),
                                )
                              }
                              className="input-field text-xs py-1.5"
                              aria-label={`Cambridge reading text ${idx + 1}`}
                            />
                          </div>
                        )}

                      {(item.exerciseType === "multiple_choice" || item.exerciseType === "cambridge_reading") &&
                        item.options.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-1.5 text-xs">
                          {item.options.map((opt, optIdx) => (
                            <button
                              key={optIdx}
                              type="button"
                              onClick={() =>
                                setPreviewItems((prev) =>
                                  prev.map((p) =>
                                    p.localId === item.localId
                                      ? { ...p, correctAnswerIndex: optIdx, expectedAnswer: opt }
                                      : p,
                                  ),
                                )
                              }
                              className={`p-1.5 border rounded text-left ${
                                optIdx === item.correctAnswerIndex
                                  ? "border-primary bg-primary/10 text-primary font-semibold"
                                  : "border-border bg-secondary/40 text-muted-foreground hover:border-foreground/40"
                              }`}
                            >
                              {String.fromCharCode(65 + optIdx)}. {opt}
                            </button>
                          ))}
                        </div>
                      )}

                      {item.exerciseType === "open_response" && (
                        <input
                          type="text"
                          value={item.expectedAnswer ?? ""}
                          onChange={(e) =>
                            setPreviewItems((prev) =>
                              prev.map((p) =>
                                p.localId === item.localId ? { ...p, expectedAnswer: e.target.value } : p,
                              ),
                            )
                          }
                          className="input-field text-xs min-h-8 py-1 border-primary/40"
                          placeholder="Respuesta esperada..."
                        />
                      )}

                      {item.exerciseType === "match_pairs" &&
                        item.payload &&
                        "pairs" in item.payload &&
                        Array.isArray(item.payload.pairs) && (
                          <div className="grid sm:grid-cols-2 gap-1.5 text-xs">
                            {item.payload.pairs.map((pair, pIdx) => (
                              <div key={pIdx} className="flex items-center justify-between gap-2 rounded border border-border bg-secondary/30 px-2.5 py-1">
                                <span className="font-medium">{pair.emoji ? `${pair.emoji} ` : ""}{pair.left}</span>
                                <span className="text-muted-foreground">↔</span>
                                <span className="text-primary font-medium">{pair.right}</span>
                              </div>
                            ))}
                          </div>
                        )}

                      {item.exerciseType === "word_scramble" &&
                        item.payload &&
                        "targetSentence" in item.payload && (
                          <div className="text-xs bg-secondary/30 rounded border border-border p-2 flex flex-col gap-1">
                            <div>
                              <strong className="text-primary">Oración:</strong> {item.payload.targetSentence}
                            </div>
                            {item.payload.spanishClue && (
                              <div className="text-muted-foreground">Pista: {item.payload.spanishClue}</div>
                            )}
                          </div>
                        )}

                      {item.exerciseType === "flashcard" &&
                        item.payload &&
                        "front" in item.payload && (
                          <div className="text-xs bg-secondary/30 rounded border border-border p-2 grid sm:grid-cols-2 gap-2">
                            <div><strong className="text-primary">Frente:</strong> {item.payload.front}</div>
                            <div><strong className="text-primary">Dorso:</strong> {item.payload.back}</div>
                          </div>
                        )}

                      {item.exerciseType === "pronunciation" &&
                        item.payload &&
                        "targetPhrase" in item.payload && (
                          <div className="text-xs bg-secondary/30 rounded border border-border p-2 flex flex-wrap gap-3">
                            <span><strong className="text-primary">Frase:</strong> {item.payload.targetPhrase}</span>
                            {item.payload.phonetic && <span className="font-mono">{item.payload.phonetic}</span>}
                            {item.payload.focusSound && <span className="text-muted-foreground">{item.payload.focusSound}</span>}
                          </div>
                        )}

                      {item.exerciseType === "cambridge_listening" &&
                        item.payload &&
                        "questions" in item.payload && (
                          <div className="border border-primary/30 rounded bg-secondary/20 p-3 flex flex-col gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-primary">
                              <span>{(item.payload as CambridgeListeningPayload).partLabel || "Listening"}</span>
                              <span>·</span>
                              <span>Fuente: {(item.payload as CambridgeListeningPayload).audioSource}</span>
                              {(item.payload as CambridgeListeningPayload).youtubeVideoId && (
                                <span>· YouTube ID: {(item.payload as CambridgeListeningPayload).youtubeVideoId}</span>
                              )}
                              <span>· {(item.payload as CambridgeListeningPayload).questions.length} preguntas</span>
                            </div>
                            {(item.payload as CambridgeListeningPayload).transcript && (
                              <p className="text-[11px] text-muted-foreground italic line-clamp-2">
                                Guion: {(item.payload as CambridgeListeningPayload).transcript}
                              </p>
                            )}
                            <div className="flex flex-col gap-1.5">
                              {(item.payload as CambridgeListeningPayload).questions.map((q, qIdx) => (
                                <div key={q.id || qIdx} className="rounded border border-border bg-card p-2">
                                  <p className="font-medium">
                                    {qIdx + 1}. {q.prompt}
                                  </p>
                                  {q.options && q.options.length > 0 && (
                                    <p className="text-[11px] text-muted-foreground mt-0.5">
                                      Correcta:{" "}
                                      <strong className="text-primary">
                                        {String.fromCharCode(65 + (q.correctAnswerIndex ?? 0))}.{" "}
                                        {q.options[q.correctAnswerIndex ?? 0]}
                                      </strong>
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                      {item.exerciseType === "cambridge_writing" &&
                        item.payload &&
                        "stimulusBody" in item.payload && (
                          <div className="border border-primary/30 rounded bg-secondary/20 p-3 flex flex-col gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-primary">
                              <span>{(item.payload as CambridgeWritingPayload).partLabel || "Writing"}</span>
                              <span>·</span>
                              <span className="uppercase">{(item.payload as CambridgeWritingPayload).taskKind}</span>
                              <span>·</span>
                              <span>
                                {(item.payload as CambridgeWritingPayload).minWords}–
                                {(item.payload as CambridgeWritingPayload).maxWords} palabras
                              </span>
                            </div>
                            <textarea
                              rows={3}
                              value={(item.payload as CambridgeWritingPayload).stimulusBody}
                              onChange={(e) =>
                                setPreviewItems((prev) =>
                                  prev.map((p) =>
                                    p.localId === item.localId && p.payload && "stimulusBody" in p.payload
                                      ? {
                                          ...p,
                                          payload: { ...p.payload, stimulusBody: e.target.value },
                                        }
                                      : p,
                                  ),
                                )
                              }
                              className="input-field text-xs py-1.5"
                              aria-label={`Cambridge writing stimulus ${idx + 1}`}
                            />
                            {(item.payload as CambridgeWritingPayload).checklist?.length > 0 && (
                              <ul className="list-disc pl-4 text-[11px] text-muted-foreground">
                                {(item.payload as CambridgeWritingPayload).checklist.map((pt, cIdx) => (
                                  <li key={cIdx}>{pt}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}

                      {item.exerciseType === "cambridge_speaking" &&
                        item.payload &&
                        "speakingMode" in item.payload && (
                          <div className="border border-primary/30 rounded bg-secondary/20 p-3 flex flex-col gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-primary">
                              <span>{(item.payload as CambridgeSpeakingPayload).partLabel || "Speaking"}</span>
                              <span>·</span>
                              <span>
                                {(item.payload as CambridgeSpeakingPayload).speakingMode === "photo_discussion"
                                  ? "Foto + Conversación en vivo"
                                  : `Respuestas guiadas (${(item.payload as CambridgeSpeakingPayload).turns?.length ?? 0} turnos)`}
                              </span>
                            </div>
                            {(item.payload as CambridgeSpeakingPayload).speakingMode === "photo_discussion" ? (
                              <>
                                {(item.payload as CambridgeSpeakingPayload).visualAnalysis && (
                                  <textarea
                                    rows={2}
                                    value={(item.payload as CambridgeSpeakingPayload).visualAnalysis}
                                    onChange={(e) =>
                                      setPreviewItems((prev) =>
                                        prev.map((p) =>
                                          p.localId === item.localId && p.payload && "speakingMode" in p.payload
                                            ? {
                                                ...p,
                                                payload: { ...p.payload, visualAnalysis: e.target.value },
                                              }
                                            : p,
                                        ),
                                      )
                                    }
                                    className="input-field text-xs py-1.5"
                                    aria-label={`Cambridge speaking visual analysis ${idx + 1}`}
                                  />
                                )}
                                {(item.payload as CambridgeSpeakingPayload).rememberTips?.length ? (
                                  <p className="text-[11px] text-muted-foreground">
                                    <strong>Remember:</strong>{" "}
                                    {(item.payload as CambridgeSpeakingPayload).rememberTips?.join(" · ")}
                                  </p>
                                ) : null}
                              </>
                            ) : (
                              <div className="flex flex-col gap-1">
                                {(item.payload as CambridgeSpeakingPayload).turns?.map((t, tIdx) => (
                                  <div key={t.id || tIdx} className="rounded border border-border bg-card p-2">
                                    <p className="font-medium">
                                      {tIdx + 1}. “{t.question}”
                                    </p>
                                    <p className="text-[11px] text-primary mt-0.5">
                                      ✓ {t.options[t.correctIndex] ?? ""}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                      <input
                        type="text"
                        value={item.explanation}
                        onChange={(e) =>
                          setPreviewItems((prev) =>
                            prev.map((p) =>
                              p.localId === item.localId ? { ...p, explanation: e.target.value } : p,
                            ),
                          )
                        }
                        className="input-field text-xs min-h-8 py-1 text-muted-foreground"
                        aria-label={`Preview explanation ${idx + 1}`}
                      />
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Exercise Form Modal */}
          {(creatingExercise || editingExercise) && (
            <div className="modal-backdrop" role="presentation">
              <div className="modal-panel max-w-xl">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold">{editingExercise ? "Edit Exercise" : "Add Exercise"}</h3>
                  <button
                    onClick={() => {
                      setCreatingExercise(false)
                      setEditingExercise(null)
                    }}
                    className="icon-button"
                  >
                    <X size={16} />
                  </button>
                </div>

                <form onSubmit={saveExercise} className="flex flex-col gap-4 mt-4">
                  <div className="flex flex-col gap-1 text-xs font-medium">
                    <span>Exercise Format</span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {(
                        [
                          { id: "multiple_choice", label: "Opción múltiple" },
                          { id: "open_response", label: "Respuesta abierta" },
                          { id: "match_pairs", label: "Conectar pares" },
                          { id: "word_scramble", label: "Ordenar oración" },
                          { id: "flashcard", label: "Flashcard" },
                          { id: "pronunciation", label: "Pronunciación" },
                          { id: "cambridge_reading", label: "Cambridge Reading" },
                          { id: "cambridge_listening", label: "Cambridge Listening" },
                          { id: "cambridge_speaking", label: "Cambridge Speaking" },
                          { id: "cambridge_writing", label: "Cambridge Writing" },
                        ] as const
                      ).map((fmt) => (
                        <button
                          key={fmt.id}
                          type="button"
                          onClick={() => setExerciseForm({ ...exerciseForm, exerciseType: fmt.id })}
                          className={`p-2 border rounded text-xs font-semibold transition-colors ${
                            exerciseForm.exerciseType === fmt.id
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border bg-secondary/40 text-muted-foreground"
                          }`}
                        >
                          {fmt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex flex-col gap-1 text-xs font-medium">
                    {exerciseForm.exerciseType === "multiple_choice"
                      ? "Question Prompt (use ______ for blanks)"
                      : "Prompt / Consigna"}
                    <input
                      type="text"
                      required={
                        exerciseForm.exerciseType === "multiple_choice" ||
                        exerciseForm.exerciseType === "open_response"
                      }
                      value={exerciseForm.prompt}
                      onChange={(e) => setExerciseForm({ ...exerciseForm, prompt: e.target.value })}
                      placeholder={
                        exerciseForm.exerciseType === "open_response"
                          ? 'e.g. Report this: Mia said, "I am tired."'
                          : exerciseForm.exerciseType === "match_pairs"
                          ? "e.g. Conectá cada palabra en inglés con su traducción"
                          : exerciseForm.exerciseType === "word_scramble"
                          ? "e.g. Ordená las palabras para armar la oración"
                          : exerciseForm.exerciseType === "flashcard"
                          ? "e.g. Flashcard: Vocabulary item"
                          : exerciseForm.exerciseType === "pronunciation"
                          ? "e.g. Escuchá y pronunciá esta frase en voz alta"
                          : exerciseForm.exerciseType === "cambridge_reading"
                          ? "e.g. Read the message and choose the correct answer."
                          : exerciseForm.exerciseType === "cambridge_listening"
                          ? "e.g. Listen to the conversation and answer questions 1–3."
                          : exerciseForm.exerciseType === "cambridge_writing"
                          ? "e.g. Read the email from your friend and write your reply."
                          : exerciseForm.exerciseType === "cambridge_speaking"
                          ? "e.g. Describe the photograph and answer the examiner's questions."
                          : "e.g. She told me that she ______ the report earlier."
                      }
                      className="input-field text-sm"
                    />
                  </label>

                  {exerciseForm.exerciseType === "open_response" ? (
                    <>
                      <label className="flex flex-col gap-1 text-xs font-medium">
                        Expected Answer (Respuesta modelo)
                        <input
                          type="text"
                          required
                          value={exerciseForm.expectedAnswer}
                          onChange={(e) => setExerciseForm({ ...exerciseForm, expectedAnswer: e.target.value })}
                          placeholder="e.g. Mia said that she was tired."
                          className="input-field text-sm border-primary/50"
                        />
                      </label>

                      <label className="flex flex-col gap-1 text-xs font-medium">
                        Acceptable Alternatives (one per line, optional)
                        <textarea
                          rows={2}
                          value={exerciseForm.acceptableAnswersText}
                          onChange={(e) =>
                            setExerciseForm({ ...exerciseForm, acceptableAnswersText: e.target.value })
                          }
                          placeholder={"Mia said she was tired.\nMia told me that she was tired."}
                          className="input-field text-xs font-mono"
                        />
                      </label>

                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Hint (Pista opcional en español)
                          <input
                            type="text"
                            value={exerciseForm.hint}
                            onChange={(e) => setExerciseForm({ ...exerciseForm, hint: e.target.value })}
                            placeholder="e.g. Recordá pasar 'am' al pasado."
                            className="input-field text-sm"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Target Vocabulary Word
                          <input
                            type="text"
                            value={exerciseForm.word}
                            onChange={(e) => setExerciseForm({ ...exerciseForm, word: e.target.value })}
                            placeholder="e.g. tired"
                            className="input-field text-sm"
                          />
                        </label>
                      </div>
                    </>
                  ) : exerciseForm.exerciseType === "match_pairs" ? (
                    <div className="flex flex-col gap-3 border border-border rounded p-3 bg-secondary/20">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold">Pares (4 a 6 recomendados)</span>
                        <select
                          value={exerciseForm.mpPairKind}
                          onChange={(e) =>
                            setExerciseForm({
                              ...exerciseForm,
                              mpPairKind: e.target.value as "en_es" | "grammar" | "sentence_halves",
                            })
                          }
                          className="input-field text-xs w-44 min-h-8 py-1"
                        >
                          <option value="en_es">Inglés ↔ Español</option>
                          <option value="grammar">Regla / Forma gramatical</option>
                          <option value="sentence_halves">Mitades de oración</option>
                        </select>
                      </div>
                      {exerciseForm.mpPairs.map((pair, pIdx) => (
                        <div key={pair.id || pIdx} className="grid grid-cols-[3.5rem_1fr_1fr_auto] gap-2 items-center">
                          <input
                            type="text"
                            value={pair.emoji ?? ""}
                            onChange={(e) => {
                              const next = [...exerciseForm.mpPairs]
                              next[pIdx] = { ...next[pIdx], emoji: e.target.value }
                              setExerciseForm({ ...exerciseForm, mpPairs: next })
                            }}
                            placeholder="🍎"
                            className="input-field text-xs text-center min-h-9 py-1"
                          />
                          <input
                            type="text"
                            value={pair.left}
                            onChange={(e) => {
                              const next = [...exerciseForm.mpPairs]
                              next[pIdx] = { ...next[pIdx], left: e.target.value }
                              setExerciseForm({ ...exerciseForm, mpPairs: next })
                            }}
                            placeholder={`Left ${pIdx + 1}`}
                            className="input-field text-xs min-h-9 py-1"
                          />
                          <input
                            type="text"
                            value={pair.right}
                            onChange={(e) => {
                              const next = [...exerciseForm.mpPairs]
                              next[pIdx] = { ...next[pIdx], right: e.target.value }
                              setExerciseForm({ ...exerciseForm, mpPairs: next })
                            }}
                            placeholder={`Right ${pIdx + 1}`}
                            className="input-field text-xs min-h-9 py-1"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setExerciseForm({
                                ...exerciseForm,
                                mpPairs: exerciseForm.mpPairs.filter((_, i) => i !== pIdx),
                              })
                            }
                            disabled={exerciseForm.mpPairs.length <= 2}
                            className="icon-button size-8 text-destructive disabled:opacity-30"
                            title="Remove pair"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                      {exerciseForm.mpPairs.length < 6 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExerciseForm({
                              ...exerciseForm,
                              mpPairs: [
                                ...exerciseForm.mpPairs,
                                { id: `pair_${Date.now()}`, left: "", right: "", emoji: "" },
                              ],
                            })
                          }
                          className="button-secondary self-start py-1 px-2.5 text-xs min-h-8"
                        >
                          <Plus size={13} /> Añadir par
                        </button>
                      )}
                    </div>
                  ) : exerciseForm.exerciseType === "word_scramble" ? (
                    <div className="flex flex-col gap-3">
                      <label className="flex flex-col gap-1 text-xs font-medium">
                        Oración objetivo completa (en inglés)
                        <input
                          type="text"
                          required
                          value={exerciseForm.wsTargetSentence}
                          onChange={(e) =>
                            setExerciseForm({ ...exerciseForm, wsTargetSentence: e.target.value })
                          }
                          placeholder="e.g. She is playing football now."
                          className="input-field text-sm border-primary/50"
                        />
                      </label>
                      {exerciseForm.wsTargetSentence.trim() && (
                        <div className="flex flex-wrap gap-1.5 rounded border border-border bg-secondary/30 p-2.5">
                          <span className="text-[11px] font-mono text-muted-foreground mr-1">Fichas:</span>
                          {splitSentenceToScrambleTokens(exerciseForm.wsTargetSentence).map((tok, tIdx) => (
                            <span key={tIdx} className="tag text-xs">
                              {tok}
                            </span>
                          ))}
                        </div>
                      )}
                      <label className="flex flex-col gap-1 text-xs font-medium">
                        Pista / Traducción al español
                        <input
                          type="text"
                          value={exerciseForm.wsSpanishClue}
                          onChange={(e) =>
                            setExerciseForm({ ...exerciseForm, wsSpanishClue: e.target.value })
                          }
                          placeholder="e.g. Ella está jugando al fútbol ahora."
                          className="input-field text-sm"
                        />
                      </label>
                    </div>
                  ) : exerciseForm.exerciseType === "flashcard" ? (
                    <div className="flex flex-col gap-3">
                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Frente (Inglés)
                          <input
                            type="text"
                            required
                            value={exerciseForm.fcFront}
                            onChange={(e) => setExerciseForm({ ...exerciseForm, fcFront: e.target.value })}
                            placeholder="e.g. Apple"
                            className="input-field text-sm border-primary/50"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Dorso (Español)
                          <input
                            type="text"
                            required
                            value={exerciseForm.fcBack}
                            onChange={(e) => setExerciseForm({ ...exerciseForm, fcBack: e.target.value })}
                            placeholder="e.g. Manzana"
                            className="input-field text-sm"
                          />
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Ejemplo en inglés (opcional)
                          <input
                            type="text"
                            value={exerciseForm.fcExampleEn}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, fcExampleEn: e.target.value })
                            }
                            placeholder="I eat an apple every day."
                            className="input-field text-xs"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Ejemplo en español (opcional)
                          <input
                            type="text"
                            value={exerciseForm.fcExampleEs}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, fcExampleEs: e.target.value })
                            }
                            placeholder="Como una manzana todos los días."
                            className="input-field text-xs"
                          />
                        </label>
                      </div>
                      <label className="flex flex-col gap-1 text-xs font-medium">
                        Fonética IPA (opcional)
                        <input
                          type="text"
                          value={exerciseForm.phonetic}
                          onChange={(e) => setExerciseForm({ ...exerciseForm, phonetic: e.target.value })}
                          placeholder="/ˈæp.əl/"
                          className="input-field text-xs font-mono"
                        />
                      </label>
                    </div>
                  ) : exerciseForm.exerciseType === "pronunciation" ? (
                    <div className="flex flex-col gap-3">
                      <label className="flex flex-col gap-1 text-xs font-medium">
                        Palabra o frase objetivo (en inglés)
                        <input
                          type="text"
                          required
                          value={exerciseForm.prTargetPhrase}
                          onChange={(e) =>
                            setExerciseForm({ ...exerciseForm, prTargetPhrase: e.target.value })
                          }
                          placeholder="e.g. Think about three things"
                          className="input-field text-sm border-primary/50"
                        />
                      </label>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Fonética IPA
                          <input
                            type="text"
                            value={exerciseForm.phonetic}
                            onChange={(e) => setExerciseForm({ ...exerciseForm, phonetic: e.target.value })}
                            placeholder="/θɪŋk əˈbaʊt θriː θɪŋz/"
                            className="input-field text-xs font-mono"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Significado en español
                          <input
                            type="text"
                            value={exerciseForm.spanishTranslation}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, spanishTranslation: e.target.value })
                            }
                            placeholder="Pensá en tres cosas"
                            className="input-field text-xs"
                          />
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Sonido foco
                          <input
                            type="text"
                            value={exerciseForm.prFocusSound}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, prFocusSound: e.target.value })
                            }
                            placeholder="Sonido /θ/ (th suave)"
                            className="input-field text-xs"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Tip práctico en español
                          <input
                            type="text"
                            value={exerciseForm.prSlowTipsEs}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, prSlowTipsEs: e.target.value })
                            }
                            placeholder="Colocá la punta de la lengua entre los dientes."
                            className="input-field text-xs"
                          />
                        </label>
                      </div>
                    </div>
                  ) : exerciseForm.exerciseType === "cambridge_listening" ? (
                    <div className="flex flex-col gap-3">
                      <label className="flex flex-col gap-1 text-xs font-medium">
                        Parte del examen
                        <input
                          type="text"
                          value={exerciseForm.clPartLabel}
                          onChange={(e) =>
                            setExerciseForm({ ...exerciseForm, clPartLabel: e.target.value })
                          }
                          placeholder="Listening Part 1"
                          className="input-field text-xs"
                        />
                      </label>
                      <TeacherAudioSourcePicker
                        compact
                        value={exerciseForm.clAudioDraft}
                        onChange={(next) => setExerciseForm({ ...exerciseForm, clAudioDraft: next })}
                      />
                      <div className="flex flex-col gap-2 border border-border rounded p-3 bg-secondary/15">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold">
                            Preguntas del Listening ({exerciseForm.clQuestions.length})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setExerciseForm({
                                ...exerciseForm,
                                clQuestions: [
                                  ...exerciseForm.clQuestions,
                                  {
                                    id: `q_${exerciseForm.clQuestions.length + 1}`,
                                    prompt: "",
                                    options: ["", "", ""],
                                    correctAnswerIndex: 0,
                                    explanation: "",
                                  },
                                ],
                              })
                            }
                            className="button-secondary py-1 px-2.5 text-[11px]"
                          >
                            + Agregar pregunta
                          </button>
                        </div>
                        {exerciseForm.clQuestions.map((q, qIdx) => (
                          <div key={q.id || qIdx} className="border border-border rounded bg-card p-2.5 flex flex-col gap-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-mono text-primary font-semibold">
                                Pregunta #{qIdx + 1}
                              </span>
                              <button
                                type="button"
                                disabled={exerciseForm.clQuestions.length <= 1}
                                onClick={() =>
                                  setExerciseForm({
                                    ...exerciseForm,
                                    clQuestions: exerciseForm.clQuestions.filter((_, i) => i !== qIdx),
                                  })
                                }
                                className="text-[11px] text-destructive disabled:opacity-30"
                              >
                                Quitar
                              </button>
                            </div>
                            <input
                              type="text"
                              value={q.prompt}
                              onChange={(e) => {
                                const next = [...exerciseForm.clQuestions]
                                next[qIdx] = { ...next[qIdx], prompt: e.target.value }
                                setExerciseForm({ ...exerciseForm, clQuestions: next })
                              }}
                              placeholder="Pregunta de comprensión..."
                              className="input-field text-xs py-1 min-h-8"
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                              {[0, 1, 2].map((oIdx) => (
                                <div key={oIdx} className="flex items-center gap-1">
                                  <input
                                    type="radio"
                                    name={`cl_correct_${qIdx}`}
                                    checked={(q.correctAnswerIndex ?? 0) === oIdx}
                                    onChange={() => {
                                      const next = [...exerciseForm.clQuestions]
                                      next[qIdx] = { ...next[qIdx], correctAnswerIndex: oIdx }
                                      setExerciseForm({ ...exerciseForm, clQuestions: next })
                                    }}
                                    className="accent-primary"
                                    title="Marcar correcta"
                                  />
                                  <input
                                    type="text"
                                    value={q.options?.[oIdx] ?? ""}
                                    onChange={(e) => {
                                      const next = [...exerciseForm.clQuestions]
                                      const opts = [...(next[qIdx].options ?? ["", "", ""])]
                                      opts[oIdx] = e.target.value
                                      next[qIdx] = { ...next[qIdx], options: opts }
                                      setExerciseForm({ ...exerciseForm, clQuestions: next })
                                    }}
                                    placeholder={`Opción ${String.fromCharCode(65 + oIdx)}`}
                                    className="input-field text-[11px] py-1 min-h-8 flex-1"
                                  />
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : exerciseForm.exerciseType === "cambridge_writing" ? (
                    <div className="flex flex-col gap-3 border border-primary/30 rounded p-3 bg-primary/5">
                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Parte del examen
                          <input
                            type="text"
                            value={exerciseForm.cwPartLabel}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, cwPartLabel: e.target.value })
                            }
                            placeholder="Writing Part 1"
                            className="input-field text-xs"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Tipo de texto
                          <select
                            value={exerciseForm.cwTaskKind}
                            onChange={(e) =>
                              setExerciseForm({
                                ...exerciseForm,
                                cwTaskKind: e.target.value as CambridgeWritingPayload["taskKind"],
                              })
                            }
                            className="input-field text-xs"
                          >
                            <option value="email">Email / Carta</option>
                            <option value="story">Story (Historia)</option>
                            <option value="article">Article (Artículo)</option>
                            <option value="essay">Essay (Ensayo)</option>
                            <option value="review">Review (Reseña)</option>
                          </select>
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1 text-xs">
                          Título / Asunto del estímulo
                          <input
                            type="text"
                            value={exerciseForm.cwStimulusTitle}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, cwStimulusTitle: e.target.value })
                            }
                            placeholder="Email from Alex"
                            className="input-field text-xs"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          Remitente (opcional)
                          <input
                            type="text"
                            value={exerciseForm.cwStimulusSender}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, cwStimulusSender: e.target.value })
                            }
                            placeholder="Alex"
                            className="input-field text-xs"
                          />
                        </label>
                      </div>
                      <label className="flex flex-col gap-1 text-xs font-medium">
                        Estímulo / Consigna completa en inglés
                        <textarea
                          rows={4}
                          required
                          value={exerciseForm.cwStimulusBody}
                          onChange={(e) =>
                            setExerciseForm({ ...exerciseForm, cwStimulusBody: e.target.value })
                          }
                          placeholder="Write an email to your friend..."
                          className="input-field text-xs"
                        />
                      </label>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1 text-xs">
                          Anotaciones al margen (una por línea)
                          <textarea
                            rows={3}
                            value={exerciseForm.cwAnnotationsText}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, cwAnnotationsText: e.target.value })
                            }
                            placeholder={"Say why you can't go\nSuggest another day"}
                            className="input-field text-xs"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          Checklist del alumno en español (una por línea)
                          <textarea
                            rows={3}
                            value={exerciseForm.cwChecklistText}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, cwChecklistText: e.target.value })
                            }
                            placeholder={"Saludar cordialmente\nExplicar el motivo\nProponer otro día"}
                            className="input-field text-xs"
                          />
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1 text-xs">
                          Mínimo palabras
                          <input
                            type="number"
                            min={20}
                            value={exerciseForm.cwMinWords}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, cwMinWords: Number(e.target.value) })
                            }
                            className="input-field text-xs"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          Máximo palabras
                          <input
                            type="number"
                            min={30}
                            value={exerciseForm.cwMaxWords}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, cwMaxWords: Number(e.target.value) })
                            }
                            className="input-field text-xs"
                          />
                        </label>
                      </div>
                      <label className="flex flex-col gap-1 text-xs">
                        Respuesta modelo de referencia (opcional)
                        <textarea
                          rows={3}
                          value={exerciseForm.cwModelAnswer}
                          onChange={(e) =>
                            setExerciseForm({ ...exerciseForm, cwModelAnswer: e.target.value })
                          }
                          placeholder="Hi Alex, Thanks for your email..."
                          className="input-field text-xs"
                        />
                      </label>
                    </div>
                  ) : exerciseForm.exerciseType === "cambridge_speaking" ? (
                    <div className="flex flex-col gap-3 border border-primary/30 rounded p-3 bg-primary/5">
                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Parte del examen
                          <input
                            type="text"
                            value={exerciseForm.csPartLabel}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, csPartLabel: e.target.value })
                            }
                            placeholder="Speaking Part 1 / Part 2"
                            className="input-field text-xs"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Modalidad de Speaking
                          <select
                            value={exerciseForm.csSpeakingMode}
                            onChange={(e) =>
                              setExerciseForm({
                                ...exerciseForm,
                                csSpeakingMode: e.target.value as "guided_choices" | "photo_discussion",
                              })
                            }
                            className="input-field text-xs"
                          >
                            <option value="guided_choices">Part 1 · Respuesta guiada por voz</option>
                            <option value="photo_discussion">Part 2 · Foto + IA Live</option>
                          </select>
                        </label>
                      </div>

                      {exerciseForm.csSpeakingMode === "photo_discussion" ? (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-card border border-border rounded p-2.5">
                            <span className="text-xs text-muted-foreground truncate max-w-xs">
                              {exerciseForm.csImageUrl
                                ? `Imagen cargada: ${exerciseForm.csImageUrl}`
                                : "Subí la fotografía para la discusión con la IA"}
                            </span>
                            <label className="button-secondary py-1 px-3 text-xs cursor-pointer">
                              {uploadingSpeakingPhoto ? "Subiendo…" : "Subir fotografía"}
                              <input
                                type="file"
                                accept="image/*"
                                disabled={uploadingSpeakingPhoto}
                                className="sr-only"
                                onChange={(e) => {
                                  const f = e.target.files?.[0]
                                  if (f) {
                                    void uploadPersistentPhotoAsset(f).then((url) => {
                                      if (url) setExerciseForm({ ...exerciseForm, csImageUrl: url })
                                    })
                                    e.target.value = ""
                                  }
                                }}
                              />
                            </label>
                          </div>
                          <label className="flex flex-col gap-1 text-xs font-medium">
                            Análisis visual de la foto (lo que la IA sabe de la escena)
                            <textarea
                              rows={3}
                              value={exerciseForm.csVisualAnalysis}
                              onChange={(e) =>
                                setExerciseForm({ ...exerciseForm, csVisualAnalysis: e.target.value })
                              }
                              placeholder="Three students sitting at a library table..."
                              className="input-field text-xs"
                            />
                          </label>
                          <div className="grid grid-cols-2 gap-3">
                            <label className="flex flex-col gap-1 text-xs">
                              Remember tips (uno por línea)
                              <textarea
                                rows={3}
                                value={exerciseForm.csRememberTipsText}
                                onChange={(e) =>
                                  setExerciseForm({ ...exerciseForm, csRememberTipsText: e.target.value })
                                }
                                placeholder={"Use there is/are\nUse present continuous"}
                                className="input-field text-xs"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-xs">
                              Starter phrases (uno por línea)
                              <textarea
                                rows={3}
                                value={exerciseForm.csStarterPhrasesText}
                                onChange={(e) =>
                                  setExerciseForm({ ...exerciseForm, csStarterPhrasesText: e.target.value })
                                }
                                placeholder={"In the middle of the photo...\nBehind the students..."}
                                className="input-field text-xs"
                              />
                            </label>
                          </div>
                          <label className="flex flex-col gap-1 text-xs">
                            Preguntas guía del examinador (una por línea)
                            <textarea
                              rows={2}
                              value={exerciseForm.csFollowUpText}
                              onChange={(e) =>
                                setExerciseForm({ ...exerciseForm, csFollowUpText: e.target.value })
                              }
                              className="input-field text-xs"
                            />
                          </label>
                        </>
                      ) : (
                        <div className="flex flex-col gap-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold">
                              Turnos de diálogo ({exerciseForm.csTurns.length})
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setExerciseForm({
                                  ...exerciseForm,
                                  csTurns: [
                                    ...exerciseForm.csTurns,
                                    {
                                      id: `turn_${exerciseForm.csTurns.length + 1}`,
                                      question: "",
                                      options: ["", "", ""],
                                      correctIndex: 0,
                                      explanation: "",
                                    },
                                  ],
                                })
                              }
                              className="button-secondary py-1 px-2.5 text-[11px]"
                            >
                              + Agregar turno
                            </button>
                          </div>
                          {exerciseForm.csTurns.map((t, tIdx) => (
                            <div key={t.id || tIdx} className="border border-border rounded bg-card p-2.5 flex flex-col gap-2">
                              <input
                                type="text"
                                value={t.question}
                                onChange={(e) => {
                                  const next = [...exerciseForm.csTurns]
                                  next[tIdx] = { ...next[tIdx], question: e.target.value }
                                  setExerciseForm({ ...exerciseForm, csTurns: next })
                                }}
                                placeholder={`Pregunta #${tIdx + 1} del examinador...`}
                                className="input-field text-xs py-1 min-h-8"
                              />
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                                {[0, 1, 2].map((oIdx) => (
                                  <div key={oIdx} className="flex items-center gap-1">
                                    <input
                                      type="radio"
                                      name={`cs_correct_${tIdx}`}
                                      checked={t.correctIndex === oIdx}
                                      onChange={() => {
                                        const next = [...exerciseForm.csTurns]
                                        next[tIdx] = { ...next[tIdx], correctIndex: oIdx }
                                        setExerciseForm({ ...exerciseForm, csTurns: next })
                                      }}
                                      className="accent-primary"
                                    />
                                    <input
                                      type="text"
                                      value={t.options[oIdx] ?? ""}
                                      onChange={(e) => {
                                        const next = [...exerciseForm.csTurns]
                                        const opts = [...next[tIdx].options]
                                        opts[oIdx] = e.target.value
                                        next[tIdx] = { ...next[tIdx], options: opts }
                                        setExerciseForm({ ...exerciseForm, csTurns: next })
                                      }}
                                      placeholder={`Respuesta ${String.fromCharCode(65 + oIdx)}`}
                                      className="input-field text-[11px] py-1 min-h-8 flex-1"
                                    />
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      {exerciseForm.exerciseType === "cambridge_reading" && (
                        <div className="flex flex-col gap-3 border border-primary/30 rounded p-3 bg-primary/5">
                          <div className="grid grid-cols-2 gap-3">
                            <label className="flex flex-col gap-1 text-xs font-medium">
                              Parte del examen
                              <input
                                type="text"
                                value={exerciseForm.crPartLabel}
                                onChange={(e) =>
                                  setExerciseForm({ ...exerciseForm, crPartLabel: e.target.value })
                                }
                                placeholder="e.g. Reading Part 1"
                                className="input-field text-xs"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-xs font-medium">
                              Formato visual del texto
                              <select
                                value={exerciseForm.crArtifactType}
                                onChange={(e) =>
                                  setExerciseForm({
                                    ...exerciseForm,
                                    crArtifactType: e.target.value as CambridgeReadingArtifactType,
                                  })
                                }
                                className="input-field text-xs"
                              >
                                <option value="phone_sms">Teléfono / SMS</option>
                                <option value="email">Email (New Message)</option>
                                <option value="sign_notice">Cartel / Aviso público</option>
                                <option value="ad_blurb">Folleto / Reseña</option>
                                <option value="passage">Pasaje / Lectura</option>
                              </select>
                            </label>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            <label className="flex flex-col gap-1 text-xs">
                              From / Emisor
                              <input
                                type="text"
                                value={exerciseForm.crSender}
                                onChange={(e) =>
                                  setExerciseForm({ ...exerciseForm, crSender: e.target.value })
                                }
                                placeholder="Mrs Hoskins / Mum"
                                className="input-field text-xs"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-xs">
                              To / Destinatario
                              <input
                                type="text"
                                value={exerciseForm.crRecipient}
                                onChange={(e) =>
                                  setExerciseForm({ ...exerciseForm, crRecipient: e.target.value })
                                }
                                placeholder="All students / Anton"
                                className="input-field text-xs"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-xs col-span-2 sm:col-span-1">
                              Título / Asunto
                              <input
                                type="text"
                                value={exerciseForm.crSubject || exerciseForm.crArtifactTitle}
                                onChange={(e) =>
                                  setExerciseForm({
                                    ...exerciseForm,
                                    crSubject: e.target.value,
                                    crArtifactTitle: e.target.value,
                                  })
                                }
                                placeholder="BIKES FOR HIRE"
                                className="input-field text-xs"
                              />
                            </label>
                          </div>

                          <label className="flex flex-col gap-1 text-xs font-medium">
                            Texto del artefacto (SMS, Email, Cartel o Lectura)
                            <textarea
                              rows={4}
                              required
                              value={exerciseForm.crBody}
                              onChange={(e) =>
                                setExerciseForm({ ...exerciseForm, crBody: e.target.value })
                              }
                              placeholder="Escribí aquí el contenido exacto del mensaje, cartel o texto..."
                              className="input-field text-xs"
                            />
                          </label>

                          <div className="grid grid-cols-2 gap-3">
                            <label className="flex flex-col gap-1 text-xs">
                              Encabezado sobre opciones (opcional)
                              <input
                                type="text"
                                value={exerciseForm.crQuestionStem}
                                onChange={(e) =>
                                  setExerciseForm({ ...exerciseForm, crQuestionStem: e.target.value })
                                }
                                placeholder="e.g. This film is"
                                className="input-field text-xs"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-xs">
                              Nota al pie / Precio (opcional)
                              <input
                                type="text"
                                value={exerciseForm.crFooterNote}
                                onChange={(e) =>
                                  setExerciseForm({ ...exerciseForm, crFooterNote: e.target.value })
                                }
                                placeholder="e.g. Only €20 per day"
                                className="input-field text-xs"
                              />
                            </label>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Target Vocabulary Word
                          <input
                            type="text"
                            value={exerciseForm.word}
                            onChange={(e) => setExerciseForm({ ...exerciseForm, word: e.target.value })}
                            placeholder="e.g. report"
                            className="input-field text-sm"
                          />
                        </label>

                        <label className="flex flex-col gap-1 text-xs font-medium">
                          Correct Answer Option
                          <select
                            value={exerciseForm.correctAnswerIndex}
                            onChange={(e) =>
                              setExerciseForm({ ...exerciseForm, correctAnswerIndex: Number(e.target.value) })
                            }
                            className="input-field text-sm font-semibold text-primary"
                          >
                            <option value={0}>Option A</option>
                            <option value={1}>Option B</option>
                            <option value={2}>Option C</option>
                            <option value={3}>Option D</option>
                          </select>
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex flex-col gap-1 text-xs">
                          Option A {exerciseForm.correctAnswerIndex === 0 && "(Correct)"}
                          <input
                            type="text"
                            required
                            value={exerciseForm.option0}
                            onChange={(e) => setExerciseForm({ ...exerciseForm, option0: e.target.value })}
                            className={`input-field text-sm ${exerciseForm.correctAnswerIndex === 0 ? "border-primary font-medium" : ""}`}
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          Option B {exerciseForm.correctAnswerIndex === 1 && "(Correct)"}
                          <input
                            type="text"
                            required
                            value={exerciseForm.option1}
                            onChange={(e) => setExerciseForm({ ...exerciseForm, option1: e.target.value })}
                            className={`input-field text-sm ${exerciseForm.correctAnswerIndex === 1 ? "border-primary font-medium" : ""}`}
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          Option C {exerciseForm.correctAnswerIndex === 2 && "(Correct)"}
                          <input
                            type="text"
                            value={exerciseForm.option2}
                            onChange={(e) => setExerciseForm({ ...exerciseForm, option2: e.target.value })}
                            className={`input-field text-sm ${exerciseForm.correctAnswerIndex === 2 ? "border-primary font-medium" : ""}`}
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs">
                          Option D {exerciseForm.correctAnswerIndex === 3 && "(Correct)"}
                          <input
                            type="text"
                            value={exerciseForm.option3}
                            onChange={(e) => setExerciseForm({ ...exerciseForm, option3: e.target.value })}
                            className={`input-field text-sm ${exerciseForm.correctAnswerIndex === 3 ? "border-primary font-medium" : ""}`}
                          />
                        </label>
                      </div>
                    </>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1 text-xs font-medium">
                      Difficulty
                      <select
                        value={exerciseForm.difficulty}
                        onChange={(e) => setExerciseForm({ ...exerciseForm, difficulty: e.target.value })}
                        className="input-field text-sm"
                      >
                        <option value="easy">Easy</option>
                        <option value="medium">Medium</option>
                        <option value="hard">Hard</option>
                      </select>
                    </label>

                    <label className="flex flex-col gap-1 text-xs font-medium">
                      Área / Track
                      <select
                        value={manualTrackTag}
                        onChange={(e) => setManualTrackTag(e.target.value as ExerciseTrackId)}
                        className="input-field text-sm"
                      >
                        {EXERCISE_TRACKS.map((track) => (
                          <option key={track.id} value={track.id}>
                            {track.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="flex flex-col gap-1 text-xs font-medium">
                    Explanation
                    <textarea
                      rows={3}
                      value={exerciseForm.explanation}
                      onChange={(e) => setExerciseForm({ ...exerciseForm, explanation: e.target.value })}
                      placeholder="Explain why the answer is correct and how the rule applies..."
                      className="input-field text-sm"
                    />
                  </label>

                  <div className="flex justify-end gap-2 mt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCreatingExercise(false)
                        setEditingExercise(null)
                      }}
                      className="button-secondary text-xs"
                    >
                      Cancel
                    </button>
                    <button type="submit" disabled={busy} className="button-primary text-xs">
                      Save Exercise
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Exercise Items List */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-semibold">
                Exercises in Bank (
                {bankTagFilter === "all"
                  ? exercisesList.length
                  : exercisesList.filter((ex) =>
                      (ex.tags ?? defaultTagsForLevel(ex.level)).includes(bankTagFilter),
                    ).length}
                {bankTagFilter !== "all" ? ` / ${exercisesList.length}` : ""})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                {exercisesList.length > 0 && (
                  <select
                    value={bankTagFilter}
                    onChange={(e) => setBankTagFilter(e.target.value)}
                    className="input-field text-xs py-1 px-2.5 w-auto"
                    aria-label="Filtrar por track"
                  >
                    <option value="all">Todos los tracks</option>
                    {EXERCISE_TRACKS.map((track) => {
                      const count = exercisesList.filter((ex) =>
                        (ex.tags ?? defaultTagsForLevel(ex.level)).includes(track.id),
                      ).length
                      if (count === 0) return null
                      return (
                        <option key={track.id} value={track.id}>
                          {track.label} ({count})
                        </option>
                      )
                    })}
                  </select>
                )}
                {exercisesList.length > 0 && (
                  <button
                    type="button"
                    onClick={curateTopicMedia}
                    disabled={curatingMedia || !selectedTopicSlug}
                    className="button-secondary py-1 px-3 text-xs flex items-center gap-1.5"
                    title="Busca visuales (Noto gratis o KLIPY + Decision 2) para hasta 8 ejercicios sin imagen"
                  >
                    <ImageIcon size={13} />
                    {curatingMedia
                      ? "Ilustrando con Decision 2…"
                      : "Auto-ilustrar Topic (KLIPY + Decision 2)"}
                  </button>
                )}
                <span className="text-xs text-muted-foreground font-mono">
                  Topic: {selectedTopicSlug}
                </span>
              </div>
            </div>

            {loadingExercises ? (
              <p className="text-sm text-muted-foreground p-6 text-center">Loading exercises…</p>
            ) : exercisesList.length === 0 ? (
              <div className="border border-dashed border-border bg-card/60 p-8 text-center text-muted-foreground flex flex-col items-center gap-3">
                <p>No exercises found for this topic yet.</p>
                <button
                  onClick={generateWithAi}
                  disabled={generatingAi}
                  className="button-primary text-xs flex items-center gap-1.5"
                >
                  <Sparkles size={14} /> Generate 5 with Gemini AI
                </button>
              </div>
            ) : (
              <div className="flex flex-col divide-y divide-border border border-border bg-card">
                {exercisesList
                  .filter((ex) =>
                    bankTagFilter === "all"
                      ? true
                      : (ex.tags ?? defaultTagsForLevel(ex.level)).includes(bankTagFilter),
                  )
                  .map((ex, i) => {
                  const exType: ExerciseType =
                    ex.exerciseType ??
                    (ex.options && ex.options.length > 0 ? "multiple_choice" : "open_response")
                  const typeMeta = EXERCISE_TYPE_LABELS[exType]
                  const exTags = ex.tags && ex.tags.length > 0 ? ex.tags : defaultTagsForLevel(ex.level)
                  return (
                    <div key={ex.id} className="p-5 flex flex-col gap-3">
                      <div className="flex items-center justify-between">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-muted-foreground">
                            #{String(i + 1).padStart(2, "0")}
                          </span>
                          <span
                            className={`tag text-[10px] uppercase font-mono ${
                              exType !== "multiple_choice" ? "text-primary border-primary/40" : ""
                            }`}
                          >
                            {typeMeta.shortEs}
                          </span>
                          {exTags.map((tagId) => {
                            const meta = getTrackMeta(tagId)
                            return (
                              <span
                                key={tagId}
                                className={`px-2 py-0.5 rounded border text-[10px] font-semibold uppercase tracking-wide ${meta.badgeClass}`}
                              >
                                {meta.shortLabel}
                              </span>
                            )
                          })}
                          {ex.word && <AudioWordBadge word={ex.word} />}
                          <span className="tag text-[10px] uppercase font-mono">{ex.createdBy}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setMediaPickerExercise(ex)}
                            className={`button-secondary py-1 px-2 text-[11px] flex items-center gap-1 ${
                              ex.media ? "border-primary/40 text-primary" : ""
                            }`}
                            title="Adjuntar o cambiar GIF / animación"
                          >
                            <ImageIcon size={12} />
                            {ex.media ? "Visual ✓" : "Visual"}
                          </button>
                          <button
                            onClick={() => {
                              setEditingExercise(ex)
                              setManualTrackTag(
                                (ex.tags?.[0] as ExerciseTrackId | undefined) ??
                                  defaultTagsForLevel(ex.level)[0],
                              )
                              const mp = exType === "match_pairs" ? (ex.payload as MatchPairsPayload | null) : null
                              const ws = exType === "word_scramble" ? (ex.payload as WordScramblePayload | null) : null
                              const fc = exType === "flashcard" ? (ex.payload as FlashcardPayload | null) : null
                              const pr = exType === "pronunciation" ? (ex.payload as PronunciationPayload | null) : null
                              const cr = exType === "cambridge_reading" ? (ex.payload as CambridgeReadingPayload | null) : null
                              const cl = exType === "cambridge_listening" ? (ex.payload as CambridgeListeningPayload | null) : null
                              const cw = exType === "cambridge_writing" ? (ex.payload as CambridgeWritingPayload | null) : null
                              const cs = exType === "cambridge_speaking" ? (ex.payload as CambridgeSpeakingPayload | null) : null
                              setExerciseForm({
                                exerciseType: exType,
                                prompt: ex.prompt,
                                option0: ex.options?.[0] ?? "",
                                option1: ex.options?.[1] ?? "",
                                option2: ex.options?.[2] ?? "",
                                option3: ex.options?.[3] ?? "",
                                correctAnswerIndex: ex.correctAnswerIndex ?? 0,
                                expectedAnswer: ex.expectedAnswer ?? "",
                                acceptableAnswersText: Array.isArray(ex.acceptableAnswers)
                                  ? ex.acceptableAnswers.join("\n")
                                  : "",
                                hint: ex.hint ?? "",
                                explanation: ex.explanation ?? "",
                                word: ex.word ?? "",
                                phonetic: ex.phonetic ?? fc?.phonetic ?? pr?.phonetic ?? "",
                                spanishTranslation: ex.spanishTranslation ?? pr?.spanishMeaning ?? "",
                                difficulty: ex.difficulty ?? "medium",
                                fcFront: fc?.front ?? ex.word ?? "",
                                fcBack: fc?.back ?? ex.spanishTranslation ?? "",
                                fcExampleEn: fc?.exampleEn ?? "",
                                fcExampleEs: fc?.exampleEs ?? "",
                                mpPairKind: mp?.pairKind ?? "en_es",
                                mpPairs:
                                  mp?.pairs && mp.pairs.length >= 2
                                    ? mp.pairs.map((p, idx) => ({ ...p, id: p.id || `pair_${idx + 1}` }))
                                    : [
                                        { id: "pair_1", left: "", right: "", emoji: "" },
                                        { id: "pair_2", left: "", right: "", emoji: "" },
                                        { id: "pair_3", left: "", right: "", emoji: "" },
                                        { id: "pair_4", left: "", right: "", emoji: "" },
                                      ],
                                wsTargetSentence: ws?.targetSentence ?? ex.expectedAnswer ?? "",
                                wsSpanishClue: ws?.spanishClue ?? ex.spanishTranslation ?? "",
                                prTargetPhrase: pr?.targetPhrase ?? ex.expectedAnswer ?? "",
                                prFocusSound: pr?.focusSound ?? "",
                                prSlowTipsEs: pr?.slowTipsEs ?? ex.hint ?? "",
                                crPartLabel: cr?.partLabel ?? "Reading Part 1",
                                crArtifactType: cr?.artifactType ?? "phone_sms",
                                crArtifactTitle: cr?.artifactTitle ?? "",
                                crSender: cr?.sender ?? "",
                                crRecipient: cr?.recipient ?? "",
                                crSubject: cr?.subject ?? "",
                                crBody: cr?.body ?? "",
                                crFooterNote: cr?.footerNote ?? "",
                                crQuestionStem: cr?.questionStem ?? "",
                                clPartLabel: cl?.partLabel ?? "Listening Part 1",
                                clAudioDraft: {
                                  audioSource: cl?.audioSource ?? "upload",
                                  audioUrl: cl?.audioUrl ?? "",
                                  youtubeUrl: cl?.youtubeUrl ?? "",
                                  youtubeVideoId: cl?.youtubeVideoId ?? "",
                                  startSec: cl?.startSec,
                                  endSec: cl?.endSec,
                                  maxPlays: cl?.maxPlays ?? 2,
                                  transcript: cl?.transcript ?? "",
                                },
                                clQuestions:
                                  cl?.questions && cl.questions.length > 0
                                    ? cl.questions.map((q, idx) => ({
                                        ...q,
                                        id: q.id || `q_${idx + 1}`,
                                        options: q.options ?? ["", "", ""],
                                      }))
                                    : [
                                        {
                                          id: "q_1",
                                          prompt: "",
                                          options: ["", "", ""],
                                          correctAnswerIndex: 0,
                                          explanation: "",
                                        },
                                      ],
                                cwPartLabel: cw?.partLabel ?? "Writing Part 1",
                                cwTaskKind: cw?.taskKind ?? "email",
                                cwStimulusTitle: cw?.stimulusTitle ?? "",
                                cwStimulusSender: cw?.stimulusSender ?? "",
                                cwStimulusBody: cw?.stimulusBody ?? "",
                                cwAnnotationsText: Array.isArray(cw?.annotations)
                                  ? cw.annotations.join("\n")
                                  : "",
                                cwChecklistText: Array.isArray(cw?.checklist)
                                  ? cw.checklist.join("\n")
                                  : "",
                                cwMinWords: cw?.minWords ?? 80,
                                cwMaxWords: cw?.maxWords ?? 120,
                                cwModelAnswer: cw?.modelAnswer ?? "",
                                csPartLabel: cs?.partLabel ?? "Speaking Part 1",
                                csSpeakingMode: cs?.speakingMode ?? "guided_choices",
                                csImageUrl: cs?.imageUrl ?? "",
                                csVisualAnalysis: cs?.visualAnalysis ?? "",
                                csRememberTipsText: Array.isArray(cs?.rememberTips)
                                  ? cs.rememberTips.join("\n")
                                  : "",
                                csStarterPhrasesText: Array.isArray(cs?.starterPhrases)
                                  ? cs.starterPhrases.join("\n")
                                  : "",
                                csFollowUpText: Array.isArray(cs?.followUpQuestions)
                                  ? cs.followUpQuestions.join("\n")
                                  : "",
                                csTurns:
                                  cs?.turns && cs.turns.length > 0
                                    ? cs.turns.map((t, idx) => ({ ...t, id: t.id || `turn_${idx + 1}` }))
                                    : [
                                        {
                                          id: "turn_1",
                                          question: "",
                                          options: ["", "", ""],
                                          correctIndex: 0,
                                          explanation: "",
                                        },
                                      ],
                              })
                            }}
                            className="icon-button size-8"
                            title="Edit exercise"
                          >
                            <Edit2 size={13} />
                          </button>
                          <button
                            onClick={() => deleteExercise(ex.id)}
                            className="icon-button size-8 text-destructive"
                            title="Delete exercise"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <p className="font-serif text-lg font-medium flex-1 min-w-0">{ex.prompt}</p>
                        {ex.media && (
                          <div className="flex flex-col items-center gap-1 shrink-0 rounded border border-border bg-secondary/30 p-1.5">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={ex.media.url}
                              alt={ex.media.altText || ex.media.title || "Visual"}
                              className="size-14 rounded object-contain bg-card"
                              loading="lazy"
                            />
                            <span className="font-mono text-[9px] uppercase text-muted-foreground">
                              {ex.media.provider}
                            </span>
                          </div>
                        )}
                      </div>

                      {exType === "open_response" ? (
                        <div className="flex flex-col gap-2 rounded border border-primary/25 bg-primary/5 p-3 text-xs">
                          <div>
                            <strong className="text-primary">Expected Answer:</strong>{" "}
                            <span className="font-medium text-foreground">{ex.expectedAnswer || "—"}</span>
                          </div>
                          {Array.isArray(ex.acceptableAnswers) && ex.acceptableAnswers.length > 0 && (
                            <div className="text-muted-foreground">
                              <strong>Alternatives:</strong> {ex.acceptableAnswers.join(" | ")}
                            </div>
                          )}
                          {ex.hint && (
                            <div className="text-muted-foreground">
                              <strong>Hint:</strong> {ex.hint}
                            </div>
                          )}
                        </div>
                      ) : exType === "match_pairs" && ex.payload && "pairs" in ex.payload ? (
                        <div className="grid sm:grid-cols-2 gap-2 text-xs">
                          {(ex.payload as MatchPairsPayload).pairs.map((pair, pIdx) => (
                            <div
                              key={pair.id || pIdx}
                              className="flex items-center justify-between gap-2 rounded border border-primary/25 bg-primary/5 px-3 py-2"
                            >
                              <span className="font-medium text-foreground">
                                {pair.emoji ? `${pair.emoji} ` : ""}
                                {pair.left}
                              </span>
                              <span className="text-muted-foreground">↔</span>
                              <span className="font-semibold text-primary">{pair.right}</span>
                            </div>
                          ))}
                        </div>
                      ) : exType === "word_scramble" && ex.payload && "targetSentence" in ex.payload ? (
                        <div className="flex flex-col gap-2 rounded border border-primary/25 bg-primary/5 p-3 text-xs">
                          <div>
                            <strong className="text-primary">Target Sentence:</strong>{" "}
                            <span className="font-medium text-foreground">
                              {(ex.payload as WordScramblePayload).targetSentence}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {(ex.payload as WordScramblePayload).tokens.map((tok, tIdx) => (
                              <span key={tIdx} className="tag text-[10px]">
                                {tok}
                              </span>
                            ))}
                          </div>
                          {(ex.payload as WordScramblePayload).spanishClue && (
                            <div className="text-muted-foreground">
                              <strong>Clue:</strong> {(ex.payload as WordScramblePayload).spanishClue}
                            </div>
                          )}
                        </div>
                      ) : exType === "flashcard" && ex.payload && "front" in ex.payload ? (
                        <div className="grid sm:grid-cols-2 gap-2 rounded border border-primary/25 bg-primary/5 p-3 text-xs">
                          <div>
                            <strong className="text-primary">Front:</strong>{" "}
                            <span className="font-semibold text-foreground">
                              {(ex.payload as FlashcardPayload).front}
                            </span>
                          </div>
                          <div>
                            <strong className="text-primary">Back:</strong>{" "}
                            <span className="text-foreground">{(ex.payload as FlashcardPayload).back}</span>
                          </div>
                        </div>
                      ) : exType === "pronunciation" && ex.payload && "targetPhrase" in ex.payload ? (
                        <div className="flex flex-wrap items-center gap-3 rounded border border-primary/25 bg-primary/5 p-3 text-xs">
                          <AudioWordBadge
                            word={(ex.payload as PronunciationPayload).targetPhrase}
                            phonetic={(ex.payload as PronunciationPayload).phonetic}
                          />
                          {(ex.payload as PronunciationPayload).focusSound && (
                            <span className="tag text-[10px]">
                              {(ex.payload as PronunciationPayload).focusSound}
                            </span>
                          )}
                          {(ex.payload as PronunciationPayload).spanishMeaning && (
                            <span className="text-muted-foreground">
                              {(ex.payload as PronunciationPayload).spanishMeaning}
                            </span>
                          )}
                        </div>
                      ) : exType === "cambridge_reading" && ex.payload && "body" in ex.payload ? (
                        <div className="flex flex-col gap-2.5">
                          <div className="rounded border border-primary/25 bg-primary/5 p-3 text-xs flex flex-col gap-1.5">
                            <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono uppercase text-primary">
                              <span>{(ex.payload as CambridgeReadingPayload).partLabel || "Reading"}</span>
                              <span>·</span>
                              <span>{(ex.payload as CambridgeReadingPayload).artifactType}</span>
                              {(ex.payload as CambridgeReadingPayload).sender && (
                                <>
                                  <span>·</span>
                                  <span>From: {(ex.payload as CambridgeReadingPayload).sender}</span>
                                </>
                              )}
                              {(ex.payload as CambridgeReadingPayload).subject && (
                                <>
                                  <span>·</span>
                                  <span>{(ex.payload as CambridgeReadingPayload).subject}</span>
                                </>
                              )}
                            </div>
                            <p className="text-foreground whitespace-pre-line leading-relaxed">
                              {(ex.payload as CambridgeReadingPayload).body}
                            </p>
                            {(ex.payload as CambridgeReadingPayload).questionStem && (
                              <p className="font-semibold text-primary pt-1">
                                {(ex.payload as CambridgeReadingPayload).questionStem}
                              </p>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                            {ex.options.map((opt, optIdx) => (
                              <div
                                key={optIdx}
                                className={`p-2 text-xs border rounded flex items-center justify-between gap-2 ${
                                  optIdx === ex.correctAnswerIndex
                                    ? "border-primary bg-primary/10 text-primary font-semibold"
                                    : "border-border bg-secondary/40 text-muted-foreground"
                                }`}
                              >
                                <span>{String.fromCharCode(65 + optIdx)}. {opt}</span>
                                {optIdx === ex.correctAnswerIndex && <Check size={13} className="shrink-0" />}
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : exType === "cambridge_listening" && ex.payload && "questions" in ex.payload ? (
                        <div className="rounded border border-primary/25 bg-primary/5 p-3 text-xs flex flex-col gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono uppercase text-primary">
                            <span>{(ex.payload as CambridgeListeningPayload).partLabel || "Listening"}</span>
                            <span>·</span>
                            <span>Fuente: {(ex.payload as CambridgeListeningPayload).audioSource}</span>
                            {(ex.payload as CambridgeListeningPayload).youtubeVideoId && (
                              <span>· YT: {(ex.payload as CambridgeListeningPayload).youtubeVideoId}</span>
                            )}
                            <span>· {(ex.payload as CambridgeListeningPayload).questions.length} preguntas</span>
                          </div>
                          {(ex.payload as CambridgeListeningPayload).audioUrl && (
                            <audio
                              controls
                              src={(ex.payload as CambridgeListeningPayload).audioUrl}
                              className="w-full h-8"
                            />
                          )}
                          <div className="flex flex-col gap-1">
                            {(ex.payload as CambridgeListeningPayload).questions.map((q, qIdx) => (
                              <div key={q.id || qIdx} className="text-muted-foreground">
                                <strong className="text-foreground">{qIdx + 1}. {q.prompt}</strong>{" "}
                                {q.options?.[q.correctAnswerIndex ?? 0] && (
                                  <span className="text-primary font-medium">
                                    → {q.options[q.correctAnswerIndex ?? 0]}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : exType === "cambridge_writing" && ex.payload && "stimulusBody" in ex.payload ? (
                        <div className="rounded border border-primary/25 bg-primary/5 p-3 text-xs flex flex-col gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono uppercase text-primary">
                            <span>{(ex.payload as CambridgeWritingPayload).partLabel || "Writing"}</span>
                            <span>·</span>
                            <span>{(ex.payload as CambridgeWritingPayload).taskKind}</span>
                            <span>·</span>
                            <span>
                              {(ex.payload as CambridgeWritingPayload).minWords}–
                              {(ex.payload as CambridgeWritingPayload).maxWords} palabras
                            </span>
                          </div>
                          <p className="text-foreground whitespace-pre-line leading-relaxed">
                            {(ex.payload as CambridgeWritingPayload).stimulusBody}
                          </p>
                          {(ex.payload as CambridgeWritingPayload).checklist?.length > 0 && (
                            <ul className="list-disc pl-4 text-muted-foreground">
                              {(ex.payload as CambridgeWritingPayload).checklist.map((c, cIdx) => (
                                <li key={cIdx}>{c}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ) : exType === "cambridge_speaking" && ex.payload && "speakingMode" in ex.payload ? (
                        <div className="rounded border border-primary/25 bg-primary/5 p-3 text-xs flex flex-col gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono uppercase text-primary">
                            <span>{(ex.payload as CambridgeSpeakingPayload).partLabel || "Speaking"}</span>
                            <span>·</span>
                            <span>
                              {(ex.payload as CambridgeSpeakingPayload).speakingMode === "photo_discussion"
                                ? "Part 2 · Foto + IA Live"
                                : `Part 1 · ${(ex.payload as CambridgeSpeakingPayload).turns?.length ?? 0} turnos guiados`}
                            </span>
                          </div>
                          {(ex.payload as CambridgeSpeakingPayload).imageUrl && (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={(ex.payload as CambridgeSpeakingPayload).imageUrl}
                              alt="Speaking photograph"
                              className="w-40 h-28 object-cover rounded border border-border"
                            />
                          )}
                          {(ex.payload as CambridgeSpeakingPayload).visualAnalysis && (
                            <p className="text-foreground leading-relaxed">
                              {(ex.payload as CambridgeSpeakingPayload).visualAnalysis}
                            </p>
                          )}
                          {(ex.payload as CambridgeSpeakingPayload).turns?.map((t, tIdx) => (
                            <div key={t.id || tIdx} className="text-muted-foreground">
                              <strong className="text-foreground">{tIdx + 1}. {t.question}</strong>{" "}
                              <span className="text-primary font-medium">→ {t.options[t.correctIndex]}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {ex.options.map((opt, optIdx) => (
                            <div
                              key={optIdx}
                              className={`p-2 text-xs border rounded flex items-center justify-between ${
                                optIdx === ex.correctAnswerIndex
                                  ? "border-primary bg-primary/10 text-primary font-semibold"
                                  : "border-border bg-secondary/40 text-muted-foreground"
                              }`}
                            >
                              <span>{String.fromCharCode(65 + optIdx)}. {opt}</span>
                              {optIdx === ex.correctAnswerIndex && <Check size={13} />}
                            </div>
                          ))}
                        </div>
                      )}

                      {ex.explanation && (
                        <p className="text-xs text-muted-foreground bg-secondary/40 p-2.5 border border-border/60 rounded">
                          <strong>Explanation:</strong> {ex.explanation}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3B: PRIVATE EXAM BUILDER */}
      {/* ========================================================================= */}
      {activeTab === "exams" && (
        <TeacherExamBuilder
          topics={topics.map((t) => ({ slug: t.slug, level: t.level, title: t.title }))}
          students={students.map((s) => ({
            userId: s.userId,
            email: s.email,
            name: s.name,
            status: s.status,
            tags: s.tags ?? [],
          }))}
        />
      )}

      {/* ========================================================================= */}
      {/* TAB 4: STUDENT INVITATIONS */}
      {/* ========================================================================= */}
      {activeTab === "invitations" && (
        <div className="flex flex-col gap-8">
          <section className="flex flex-col gap-4">
            <h2 className="text-xl font-semibold tracking-tight">Invite a Student</h2>
            <form onSubmit={invite} className="flex flex-wrap items-start gap-3">
              <label className="flex min-w-64 flex-1 flex-col gap-1.5">
                <span className="sr-only">Student email</span>
                <div className="relative">
                  <Mail
                    size={16}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(event) => setInviteEmail(event.target.value)}
                    placeholder="student@email.com"
                    className="input-field pl-9"
                  />
                </div>
              </label>
              <button type="submit" disabled={busy || !inviteEmail} className="button-primary">
                <Send size={15} aria-hidden="true" />
                Add to list
              </button>
            </form>
          </section>

          <section className="flex flex-col gap-4">
            <div className="flex items-end justify-between gap-4">
              <h2 className="text-xl font-semibold tracking-tight">Invitations List</h2>
              <span className="font-mono text-sm text-muted-foreground">{invitations.length}</span>
            </div>
            {invitations.length === 0 ? (
              <p className="border border-dashed border-border bg-card/60 p-6 text-sm text-muted-foreground">
                No invitations yet. Invite your first student above.
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-border border border-border bg-card">
                {invitations.map((invitation) => (
                  <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium">{invitation.email}</span>
                      <span className="text-xs text-muted-foreground">
                        Sent {formatDate(invitation.createdAt)}
                        {invitation.acceptedAt ? ` · accepted ${formatDate(invitation.acceptedAt)}` : ""}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      {statusTag(invitation.status)}
                      {invitation.status === "pending" && (
                        <button
                          type="button"
                          onClick={() => revoke(invitation.id)}
                          disabled={busy}
                          className="icon-button size-9"
                          aria-label={`Revoke invitation for ${invitation.email}`}
                        >
                          <X size={15} aria-hidden="true" />
                        </button>
                      )}
                      {invitation.status === "revoked" && (
                        <button
                          type="button"
                          onClick={() => void reinvite(invitation.email)}
                          disabled={busy}
                          className="button-secondary py-1 px-3 text-xs min-h-8"
                        >
                          <RotateCcw size={13} aria-hidden="true" /> Re-invite
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {mediaPickerExercise && (
        <TeacherMediaPicker
          exercise={mediaPickerExercise}
          onClose={() => setMediaPickerExercise(null)}
          onAttached={(updatedMedia) => {
            const targetId = mediaPickerExercise.id
            setExercisesList((prev) =>
              prev.map((item) =>
                item.id === targetId
                  ? {
                      ...item,
                      mediaAssetId: updatedMedia?.id ?? null,
                      media: updatedMedia,
                    }
                  : item,
              ),
            )
            setMediaPickerExercise((prev) =>
              prev
                ? {
                    ...prev,
                    mediaAssetId: updatedMedia?.id ?? null,
                    media: updatedMedia,
                  }
                : null,
            )
          }}
        />
      )}

      {tagModalStudent && (() => {
        const existingTagsMap = new Map<string, string>()
        for (const s of students) {
          for (const rawTag of s.tags ?? []) {
            const key = rawTag.toLowerCase()
            if (!existingTagsMap.has(key)) existingTagsMap.set(key, rawTag)
          }
        }
        const existingTags = Array.from(existingTagsMap.values()).sort((a, b) =>
          a.localeCompare(b),
        )
        const suggestedCourses = [
          "Pre A1 Starters",
          "A1 Movers",
          "A2 Flyers",
          "A2 Key",
          "B1 Preliminary",
          "B1+",
          "B2 First",
          "C1 Advanced",
        ]
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/45 backdrop-blur-[2px] p-4"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget && !savingTags) {
                setTagModalStudent(null)
              }
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="student-tags-dialog-title"
              className="w-full max-w-lg rounded-lg border border-border bg-card p-6 text-card-foreground shadow-2xl flex flex-col gap-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="bg-primary/10 border border-primary/25 text-primary p-2.5 rounded-md shrink-0">
                    <Tag size={18} />
                  </span>
                  <div className="flex flex-col gap-0.5">
                    <h3
                      id="student-tags-dialog-title"
                      className="font-serif text-xl font-semibold text-foreground leading-tight"
                    >
                      Asignar curso o grupos
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {tagModalStudent.name
                        ? `${tagModalStudent.name} (${tagModalStudent.email})`
                        : tagModalStudent.email}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!savingTags) setTagModalStudent(null)
                  }}
                  disabled={savingTags}
                  className="icon-button size-8 shrink-0"
                  aria-label="Cerrar"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Current assigned tags */}
              <div className="flex flex-col gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                  Asignados ({tagDraftList.length}/8)
                </span>
                {tagDraftList.length === 0 ? (
                  <p className="text-xs text-muted-foreground border border-dashed border-border rounded p-2.5">
                    Sin cursos ni tags asignados todavía.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {tagDraftList.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary"
                      >
                        <Tag size={10} />
                        {tag}
                        <button
                          type="button"
                          onClick={() =>
                            setTagDraftList((prev) => prev.filter((item) => item !== tag))
                          }
                          className="hover:text-destructive transition-colors"
                          aria-label={`Quitar ${tag}`}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Add custom tag input */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-foreground">
                  Nuevo curso, horario o grupo
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={tagInputValue}
                    onChange={(e) => setTagInputValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault()
                        addDraftTag(tagInputValue)
                        setTagInputValue("")
                      }
                    }}
                    maxLength={40}
                    placeholder="Ej: Martes 18hs, Kids A, Intensivo B1…"
                    className="input-field text-xs min-h-9 py-1.5"
                    disabled={savingTags || tagDraftList.length >= 8}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      addDraftTag(tagInputValue)
                      setTagInputValue("")
                    }}
                    disabled={
                      savingTags || !tagInputValue.trim() || tagDraftList.length >= 8
                    }
                    className="button-secondary min-h-9 py-1.5 px-3 text-xs shrink-0"
                  >
                    <Plus size={13} /> Agregar
                  </button>
                </div>
              </div>

              {/* Existing roster groups */}
              {existingTags.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                    Tus grupos existentes
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {existingTags.map((tag) => {
                      const active = tagDraftList.some(
                        (t) => t.toLowerCase() === tag.toLowerCase(),
                      )
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleDraftTag(tag)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground hover:border-primary/40"
                          }`}
                        >
                          {tag}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Cambridge suggested courses */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                  Cursos Cambridge sugeridos
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {suggestedCourses.map((course) => {
                    const active = tagDraftList.some(
                      (t) => t.toLowerCase() === course.toLowerCase(),
                    )
                    return (
                      <button
                        key={course}
                        type="button"
                        onClick={() => toggleDraftTag(course)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-primary/40"
                        }`}
                      >
                        {course}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setTagModalStudent(null)}
                  disabled={savingTags}
                  className="button-secondary min-h-10 py-2 px-4 text-sm"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={savingTags}
                  onClick={() => void saveStudentTags()}
                  className="button-primary min-h-10 py-2 px-4 text-sm inline-flex items-center gap-2"
                >
                  {savingTags ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" />
                      Guardando…
                    </>
                  ) : (
                    "Guardar cambios"
                  )}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {confirmDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/45 backdrop-blur-[2px] p-4"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !confirmingAction) {
              setConfirmDialog(null)
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            className="w-full max-w-md rounded-lg border border-border bg-card p-6 text-card-foreground shadow-2xl flex flex-col gap-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="bg-destructive/10 border border-destructive/25 text-destructive p-2.5 rounded-md shrink-0">
                  <AlertTriangle size={18} />
                </span>
                <div className="flex flex-col gap-1">
                  <h3
                    id="confirm-dialog-title"
                    className="font-serif text-xl font-semibold text-foreground leading-tight"
                  >
                    {confirmDialog.title}
                  </h3>
                  <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                    Confirmación requerida
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!confirmingAction) setConfirmDialog(null)
                }}
                disabled={confirmingAction}
                className="icon-button size-8 shrink-0"
                aria-label="Cerrar diálogo"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex flex-col gap-3">
              {confirmDialog.highlight && (
                <div className="rounded border border-border bg-secondary/40 px-3 py-2 text-sm font-medium text-foreground break-words">
                  {confirmDialog.highlight}
                </div>
              )}
              <p className="text-sm text-muted-foreground leading-relaxed">
                {confirmDialog.description}
              </p>
              {confirmDialog.consequences && confirmDialog.consequences.length > 0 && (
                <ul className="list-disc pl-5 flex flex-col gap-1 text-xs text-muted-foreground">
                  {confirmDialog.consequences.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                disabled={confirmingAction}
                className="button-secondary min-h-10 py-2 px-4 text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={confirmingAction}
                onClick={() => {
                  if (confirmingAction) return
                  const action = confirmDialog.onConfirm
                  setConfirmingAction(true)
                  void action().finally(() => {
                    setConfirmingAction(false)
                    setConfirmDialog(null)
                  })
                }}
                className="button-danger min-h-10 py-2 px-4 text-sm inline-flex items-center gap-2 rounded-sm hover:opacity-90 disabled:opacity-50"
              >
                {confirmingAction ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" />
                    Eliminando…
                  </>
                ) : (
                  confirmDialog.confirmLabel
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
