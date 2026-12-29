"use client"

import { useEffect, useState } from "react"
import confetti from "canvas-confetti"
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Gamepad2,
  Layers,
  Loader2,
  Lock,
  Mic,
  RotateCcw,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
  X,
} from "lucide-react"
import { ExerciseMediaCard } from "@/components/exercise-media-card"
import { FlashcardDeck } from "@/components/flashcard-deck"
import { VocabFlashcards } from "@/components/vocab-flashcards"
import {
  MatchPairsExercise,
  PronunciationExercise,
  WordScrambleExercise,
} from "@/components/interactive-exercise-card"
import { LiveVoicePractice } from "@/components/live-voice-practice"
import { AudioWordBadge } from "@/components/audio-word-badge"
import {
  computeStarsForScore,
  emojiForTopicStop,
  KIDS_ISLANDS,
  loadKidsMuted,
  loadKidsStars,
  playKidSound,
  saveKidsMuted,
  saveKidsTopicStars,
  type KidsStarMap,
} from "@/lib/kids-utils"
import type { CefrLevel, Question } from "@/lib/question-bank"
import { topicsForLevel, type TopicDef } from "@/lib/topics"

type KidsView = "islands" | "map" | "topic" | "play" | "flashcards" | "vocab_flashcards" | "voice" | "results"

type SessionUser = {
  id: string
  email: string
  name: string | null
  role: "teacher" | "student"
  status?: "active" | "paused"
  tags?: string[]
}

type KidsAnswer = {
  question: Question
  correct: boolean
  selectedText: string
  correctText: string
}

function shuffleOptions<T>(items: T[]): T[] {
  const next = [...items]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  return next
}

function prepareKidsQuestion(question: Question): Question {
  const type = question.exerciseType
  if (type === "match_pairs" || type === "word_scramble" || type === "pronunciation" || type === "flashcard") {
    return { ...question, exerciseType: type, options: [], answer: 0 }
  }
  if (type === "open_response" || question.options.length === 0) {
    return { ...question, exerciseType: "open_response", options: [], answer: 0 }
  }
  const shuffled = shuffleOptions(
    question.options.map((text, idx) => ({ text, correct: idx === question.answer })),
  )
  const answer = Math.max(0, shuffled.findIndex((o) => o.correct))
  return {
    ...question,
    exerciseType: "multiple_choice",
    options: shuffled.map((o) => o.text),
    answer,
    expectedAnswer: question.expectedAnswer || shuffled[answer]?.text,
  }
}

function normalizeKidText(val: string): string {
  return val
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[.,!?;:"'()]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

export function KidsApp() {
  const [view, setView] = useState<KidsView>("islands")
  const [selectedLevel, setSelectedLevel] = useState<CefrLevel>("pre-a1-starters")
  const [topics, setTopics] = useState<TopicDef[]>([])
  const [loadingTopics, setLoadingTopics] = useState(false)
  const [selectedTopic, setSelectedTopic] = useState<TopicDef | null>(null)

  const [stars, setStars] = useState<KidsStarMap>({})
  const [muted, setMuted] = useState(false)
  const [user, setUser] = useState<SessionUser | null>(null)

  // Quiz round state (short 5-exercise rounds)
  const [session, setSession] = useState<Question[]>([])
  const [roundId, setRoundId] = useState<string | null>(null)
  const [index, setIndex] = useState(0)
  const [selectedOpt, setSelectedOpt] = useState<number | null>(null)
  const [typedAnswer, setTypedAnswer] = useState("")
  const [interactiveDone, setInteractiveDone] = useState<{
    isCorrect: boolean
    selectedAnswer: string
    correctAnswer: string
  } | null>(null)
  const [answers, setAnswers] = useState<KidsAnswer[]>([])
  const [startingQuiz, setStartingQuiz] = useState(false)
  const [quizError, setQuizError] = useState<string | null>(null)
  const [mascotMood, setMascotMood] = useState<"happy" | "cheer" | "encourage">("happy")

  useEffect(() => {
    setStars(loadKidsStars())
    setMuted(loadKidsMuted())
    fetch("/api/me")
      .then((res) => (res.ok ? res.json() : { user: null }))
      .then((data: { user: SessionUser | null }) => {
        if (data.user?.id) setUser(data.user)
      })
      .catch(() => {})
  }, [])

  const isPausedStudent = user?.role === "student" && user.status === "paused"
  const canUseAi = Boolean(user && !isPausedStudent)
  const totalStars = Object.values(stars).reduce((acc, val) => acc + val, 0)
  const currentIsland = KIDS_ISLANDS.find((i) => i.level === selectedLevel) ?? KIDS_ISLANDS[0]

  async function openIsland(level: CefrLevel) {
    setSelectedLevel(level)
    setQuizError(null)
    setView("map")
    setLoadingTopics(true)
    try {
      const res = await fetch(`/api/topics?level=${encodeURIComponent(level)}`)
      if (res.ok) {
        const data = (await res.json()) as { topics?: TopicDef[] }
        if (Array.isArray(data.topics) && data.topics.length > 0) {
          setTopics(data.topics)
          return
        }
      }
    } catch {
      /* fallback below */
    } finally {
      setLoadingTopics(false)
    }
    setTopics(topicsForLevel(level))
  }

  function toggleMute() {
    const next = !muted
    setMuted(next)
    saveKidsMuted(next)
  }

  async function startKidsRound(topic: TopicDef) {
    setSelectedTopic(topic)
    setStartingQuiz(true)
    setQuizError(null)
    setMascotMood("happy")

    try {
      const res = await fetch("/api/practice/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          level: selectedLevel,
          topicSlug: topic.slug,
          sessionSize: 5,
          kidsMode: true,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        roundId?: string | null
        exercises?: Question[]
        error?: string
      }
      if (!res.ok || !Array.isArray(data.exercises) || data.exercises.length === 0) {
        throw new Error(data.error || "Este nivel todavía no tiene juegos cargados.")
      }
      setSession(data.exercises.map(prepareKidsQuestion))
      setRoundId(data.roundId ?? null)
      setIndex(0)
      setSelectedOpt(null)
      setTypedAnswer("")
      setInteractiveDone(null)
      setAnswers([])
      setView("play")
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : "No pudimos iniciar el juego.")
    } finally {
      setStartingQuiz(false)
    }
  }

  const current = session[index] ?? null
  const currentType =
    current?.exerciseType ??
    (current && current.options.length > 0 ? "multiple_choice" : "open_response")
  const isAnswered = selectedOpt !== null || interactiveDone !== null
  const score = answers.filter((a) => a.correct).length

  function recordAttempt(q: Question, isCorrect: boolean, selectedText: string, correctText: string) {
    if (isCorrect) {
      setMascotMood("cheer")
      playKidSound("correct", muted)
    } else {
      setMascotMood("encourage")
      playKidSound("wrong", muted)
    }
    setAnswers((prev) => [...prev, { question: q, correct: isCorrect, selectedText, correctText }])

    if (roundId && q.id) {
      void fetch("/api/practice/attempt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roundId,
          exerciseId: q.id,
          selectedAnswer: selectedText,
          correctAnswer: correctText,
          isCorrect,
        }),
      }).catch(() => {})
    }
  }

  function chooseMcOption(optIdx: number) {
    if (!current || isAnswered) return
    setSelectedOpt(optIdx)
    const isCorrect = optIdx === current.answer
    recordAttempt(
      current,
      isCorrect,
      current.options[optIdx] ?? "",
      current.options[current.answer] ?? "",
    )
  }

  function finishOrNext() {
    if (index < session.length - 1) {
      setIndex((prev) => prev + 1)
      setSelectedOpt(null)
      setTypedAnswer("")
      setInteractiveDone(null)
      setMascotMood("happy")
      return
    }

    const earned = computeStarsForScore(score, session.length)
    if (selectedTopic) {
      setStars(saveKidsTopicStars(selectedLevel, selectedTopic.slug, earned))
    }
    if (roundId) {
      void fetch("/api/practice/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roundId, score }),
      }).catch(() => {})
      setRoundId(null)
    }

    playKidSound("victory", muted)
    confetti({
      particleCount: 110,
      spread: 80,
      origin: { y: 0.6 },
      colors: ["#ff6b6b", "#ffd93d", "#4ecdc4", "#38bdf8", "#a855f7"],
    })
    setView("results")
  }

  function renderStarRow(count: number, max = 3) {
    return (
      <div className="flex items-center gap-0.5" aria-label={`${count} de ${max} estrellas`}>
        {Array.from({ length: max }).map((_, idx) => (
          <Star
            key={idx}
            size={16}
            className={
              idx < count ? "fill-amber-400 text-amber-500" : "fill-slate-200 text-slate-300"
            }
          />
        ))}
      </div>
    )
  }

  return (
    <div className="kids-theme">
      {/* Top playful navigation bar */}
      <header className="sticky top-0 z-40 border-b-2 border-sky-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-5xl items-center justify-between gap-3 px-4 md:px-6">
          <button
            type="button"
            onClick={() => setView("islands")}
            className="flex items-center gap-2.5 text-left"
          >
            <span className="flex size-10 items-center justify-center rounded-2xl bg-amber-400 text-2xl shadow-xs">
              🦉
            </span>
            <div>
              <span className="font-kids text-lg font-bold text-slate-900 block leading-none">
                Wordshift Kids
              </span>
              <span className="text-[11px] font-semibold text-sky-700">
                Aventura de inglés
              </span>
            </div>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setView("vocab_flashcards")}
              className="inline-flex items-center gap-1.5 rounded-2xl border-2 border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-extrabold text-amber-900 hover:bg-amber-100"
              title="Flashcards visuales por tema"
            >
              🎴 <span className="hidden sm:inline">Vocabulario</span>
            </button>

            <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-amber-300 bg-amber-50 px-3 py-1 text-xs font-extrabold text-amber-900">
              <Star size={14} className="fill-amber-400 text-amber-500" />
              {totalStars}
            </span>

            <button
              type="button"
              onClick={toggleMute}
              className="inline-flex size-10 items-center justify-center rounded-2xl border-2 border-sky-200 bg-white text-slate-700 hover:bg-sky-50"
              aria-label={muted ? "Activar sonidos" : "Silenciar sonidos"}
              title={muted ? "Activar sonidos" : "Silenciar sonidos"}
            >
              {muted ? <VolumeX size={18} /> : <Volume2 size={18} className="text-sky-600" />}
            </button>

            <a
              href="/"
              className="rounded-2xl border-2 border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              Modo clásico
            </a>
          </div>
        </div>
      </header>

      {/* =====================================================================
       * VIEW 1: ISLAND SELECTOR (PRE A1 / A1 MOVERS / A2 FLYERS)
       * =================================================================== */}
      {view === "islands" && (
        <div className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-10 md:px-6">
          <div className="kids-card flex flex-col md:flex-row items-center gap-6 bg-gradient-to-r from-sky-50 via-white to-amber-50">
            <div className="flex size-20 shrink-0 items-center justify-center rounded-3xl bg-amber-300/60 text-5xl kids-bob">
              🦉
            </div>
            <div className="flex flex-col gap-2 text-center md:text-left">
              <span className="inline-flex self-center md:self-start flex-wrap items-center gap-2">
                <span className="inline-flex rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-800">
                  ¡Hola{user?.name ? `, ${user.name.split(" ")[0]}` : ""}! ¿Listo para jugar?
                </span>
                {user?.role === "student" && (user.tags?.length ?? 0) > 0 && (
                  <span className="inline-flex rounded-full border border-sky-300 bg-sky-100 px-3 py-1 text-xs font-bold text-sky-900">
                    Sala: {user.tags!.join(" · ")}
                  </span>
                )}
              </span>
              <h1 className="font-kids text-3xl md:text-4xl font-bold text-slate-900">
                Elegí tu isla de aventura en inglés
              </h1>
              <p className="text-sm text-slate-600">
                Juntá 3 estrellas en cada parada con juegos visuales, flashcards sonoras y práctica de voz.
              </p>
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {KIDS_ISLANDS.map((island) => {
              const levelTopics = topicsForLevel(island.level)
              const islandStars = levelTopics.reduce(
                (acc, t) => acc + (stars[`${island.level}:${t.slug}`] ?? 0),
                0,
              )
              const maxStars = levelTopics.length * 3
              return (
                <button
                  key={island.level}
                  type="button"
                  onClick={() => void openIsland(island.level)}
                  className={`flex flex-col justify-between gap-5 rounded-3xl border-4 ${island.border} bg-gradient-to-b ${island.gradient} p-6 text-left shadow-md transition-transform hover:-translate-y-1`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-5xl">{island.emoji}</span>
                    <span className="rounded-full bg-white/90 px-3 py-1 text-xs font-extrabold text-slate-800 shadow-xs">
                      {island.badge}
                    </span>
                  </div>
                  <div>
                    <h2 className={`font-kids text-2xl font-bold ${island.accent}`}>{island.title}</h2>
                    <p className="text-xs font-semibold text-slate-700 mt-1">{island.subtitle}</p>
                  </div>
                  <div className="flex items-center justify-between border-t-2 border-white/60 pt-3 text-xs font-extrabold text-slate-800">
                    <span className="inline-flex items-center gap-1">
                      <Star size={14} className="fill-amber-400 text-amber-500" />
                      {islandStars}/{maxStars} estrellas
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 shadow-xs">
                      ¡Entrar! <ArrowRight size={14} />
                    </span>
                  </div>
                </button>
              )
            })}
          </div>

          {/* Dedicated Thematic Visual Flashcards entry */}
          <div className="kids-card flex flex-col md:flex-row items-center justify-between gap-5 border-amber-300 bg-gradient-to-r from-amber-50 via-pink-50/40 to-sky-50">
            <div className="flex flex-col gap-2 text-center md:text-left">
              <span className="inline-flex self-center md:self-start rounded-full bg-amber-200/80 px-3 py-1 text-xs font-extrabold text-amber-950">
                ¡Nuevo! · Modo Imagen → Palabra
              </span>
              <h2 className="font-kids text-2xl md:text-3xl font-bold text-slate-900">
                🎴 Flashcards Visuales por Tema
              </h2>
              <p className="text-sm font-medium text-slate-600 max-w-xl">
                Colores, Animales, Acciones, Deportes, Comida, Ropa, Casa, Escuela y Transporte.
                Mirá el dibujo, adiviná la palabra en inglés y escuchala.
              </p>
              <div className="flex flex-wrap justify-center md:justify-start gap-1.5 pt-1 text-xs font-bold text-slate-700">
                <span className="rounded-full bg-white px-2.5 py-1 border border-slate-200">🎨 Colores</span>
                <span className="rounded-full bg-white px-2.5 py-1 border border-slate-200">🐾 Animales</span>
                <span className="rounded-full bg-white px-2.5 py-1 border border-slate-200">🏃 Acciones</span>
                <span className="rounded-full bg-white px-2.5 py-1 border border-slate-200">⚽ Deportes</span>
                <span className="rounded-full bg-white px-2.5 py-1 border border-slate-200">🍎 Comida</span>
                <span className="rounded-full bg-white px-2.5 py-1 border border-slate-200">+5 temas</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setView("vocab_flashcards")}
              className="kids-btn-primary shrink-0 whitespace-nowrap"
            >
              ¡Explorar los 10 temas! <ArrowRight size={18} />
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
       * VIEW 2: ADVENTURE MAP FOR SELECTED ISLAND
       * =================================================================== */}
      {view === "map" && (
        <div className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-8 md:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setView("islands")}
              className="kids-btn-secondary py-2 px-4 text-sm"
            >
              <ArrowLeft size={16} /> Todas las islas
            </button>
            <span className="rounded-full border-2 border-amber-300 bg-white px-4 py-1.5 text-xs font-extrabold text-amber-900">
              {currentIsland.emoji} {currentIsland.title}
            </span>
          </div>

          <div className="kids-card flex items-center gap-4">
            <span className="text-4xl">{currentIsland.emoji}</span>
            <div>
              <h1 className="font-kids text-2xl md:text-3xl font-bold text-slate-900">
                Mapa de {currentIsland.title}
              </h1>
              <p className="text-xs font-semibold text-slate-600">{currentIsland.subtitle}</p>
            </div>
          </div>

          {loadingTopics ? (
            <div className="flex flex-col items-center gap-2 py-12 text-slate-600">
              <Loader2 size={28} className="animate-spin text-sky-500" />
              <span className="text-sm font-bold">Cargando paradas del mapa…</span>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {topics.map((topic, idx) => {
                const earned = stars[`${selectedLevel}:${topic.slug}`] ?? 0
                const stopEmoji = emojiForTopicStop(topic.slug, idx)
                const isNextHighlight =
                  earned === 0 &&
                  topics.slice(0, idx).every((prev) => (stars[`${selectedLevel}:${prev.slug}`] ?? 0) > 0)

                return (
                  <button
                    key={topic.slug}
                    type="button"
                    onClick={() => {
                      setSelectedTopic(topic)
                      setQuizError(null)
                      setView("topic")
                    }}
                    className={`flex items-center gap-4 rounded-3xl border-4 p-4 text-left shadow-sm transition-transform hover:-translate-y-0.5 ${
                      isNextHighlight
                        ? "border-amber-400 bg-amber-50/90 ring-4 ring-amber-200"
                        : earned > 0
                        ? "border-emerald-300 bg-white"
                        : "border-sky-200 bg-white"
                    }`}
                  >
                    <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-sky-100 text-3xl">
                      {stopEmoji}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">
                          Parada #{idx + 1}
                        </span>
                        {renderStarRow(earned)}
                      </div>
                      <h3 className="font-kids text-base font-bold text-slate-900 truncate mt-0.5">
                        {topic.title}
                      </h3>
                      <p className="text-xs text-slate-500 truncate">{topic.description || topic.focus}</p>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
       * VIEW 3: TOPIC ACTIVITY PICKER
       * =================================================================== */}
      {view === "topic" && selectedTopic && (
        <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 md:px-6">
          <button
            type="button"
            onClick={() => setView("map")}
            className="kids-btn-secondary self-start py-2 px-4 text-sm"
          >
            <ArrowLeft size={16} /> Volver al mapa
          </button>

          <div className="kids-card flex flex-col gap-3 bg-gradient-to-br from-white to-sky-50">
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-sky-100 px-3 py-1 text-xs font-extrabold text-sky-800">
                {currentIsland.title}
              </span>
              {renderStarRow(stars[`${selectedLevel}:${selectedTopic.slug}`] ?? 0)}
            </div>
            <h1 className="font-kids text-3xl font-bold text-slate-900">{selectedTopic.title}</h1>
            <p className="text-sm font-medium text-slate-600">{selectedTopic.description}</p>
          </div>

          {quizError && (
            <div className="rounded-2xl border-2 border-rose-300 bg-rose-50 p-4 text-sm font-bold text-rose-800">
              {quizError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <button
              type="button"
              disabled={startingQuiz}
              onClick={() => void startKidsRound(selectedTopic)}
              className="flex flex-col items-center gap-3 rounded-3xl border-4 border-emerald-400 bg-emerald-50 p-6 text-center shadow-md transition-transform hover:-translate-y-1"
            >
              <span className="flex size-16 items-center justify-center rounded-2xl bg-emerald-500 text-white shadow-sm">
                {startingQuiz ? <Loader2 size={28} className="animate-spin" /> : <Gamepad2 size={30} />}
              </span>
              <h2 className="font-kids text-xl font-bold text-emerald-950">¡A Jugar!</h2>
              <p className="text-xs font-semibold text-emerald-800">
                Ronda corta de 5 desafíos con dibujos y puntos
              </p>
            </button>

            <button
              type="button"
              onClick={() => setView("flashcards")}
              className="flex flex-col items-center gap-3 rounded-3xl border-4 border-amber-400 bg-amber-50 p-6 text-center shadow-md transition-transform hover:-translate-y-1"
            >
              <span className="flex size-16 items-center justify-center rounded-2xl bg-amber-500 text-white shadow-sm">
                <Layers size={30} />
              </span>
              <h2 className="font-kids text-xl font-bold text-amber-950">Flashcards</h2>
              <p className="text-xs font-semibold text-amber-800">
                Tarjetas con dibujos y audio para aprender palabras
              </p>
            </button>

            {canUseAi ? (
              <button
                type="button"
                onClick={() => setView("voice")}
                className="flex flex-col items-center gap-3 rounded-3xl border-4 border-violet-400 bg-violet-50 p-6 text-center shadow-md transition-transform hover:-translate-y-1"
              >
                <span className="flex size-16 items-center justify-center rounded-2xl bg-violet-500 text-white shadow-sm">
                  <Mic size={30} />
                </span>
                <h2 className="font-kids text-xl font-bold text-violet-950">Repetilo Conmigo</h2>
                <p className="text-xs font-semibold text-violet-800">
                  Practicá tu voz con nuestro tutor súper paciente
                </p>
              </button>
            ) : (
              <a
                href="/auth/sign-in"
                className="flex flex-col items-center gap-3 rounded-3xl border-4 border-slate-200 bg-white p-6 text-center shadow-sm hover:border-violet-300"
              >
                <span className="flex size-16 items-center justify-center rounded-2xl bg-slate-200 text-slate-600">
                  <Lock size={26} />
                </span>
                <h2 className="font-kids text-xl font-bold text-slate-800">Repetilo Conmigo</h2>
                <p className="text-xs font-semibold text-slate-500">
                  {isPausedStudent
                    ? "Pausado por tu profe"
                    : "Iniciá sesión para hablar con el tutor"}
                </p>
              </a>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
       * VIEW 4: FLASHCARDS (KIDS THEME)
       * =================================================================== */}
      {view === "flashcards" && selectedTopic && (
        <FlashcardDeck
          level={selectedLevel}
          topicSlug={selectedTopic.slug}
          topicTitle={selectedTopic.title}
          theme="kids"
          onComplete={() => {
            playKidSound("star", muted)
            setStars(saveKidsTopicStars(selectedLevel, selectedTopic.slug, 2))
          }}
          onBack={() => setView("topic")}
        />
      )}

      {/* =====================================================================
       * VIEW 4B: THEMATIC VISUAL FLASHCARDS
       * =================================================================== */}
      {view === "vocab_flashcards" && (
        <VocabFlashcards
          theme="kids"
          muted={muted}
          backLabel="Volver a islas"
          onBack={() => setView("islands")}
          onDeckComplete={(deckId) => {
            playKidSound("victory", muted)
            setStars(saveKidsTopicStars("pre-a1-starters", `vocab-${deckId}`, 3))
          }}
        />
      )}

      {/* =====================================================================
       * VIEW 5: LIVE VOICE "REPETILO CONMIGO"
       * =================================================================== */}
      {view === "voice" && selectedTopic && canUseAi && (
        <LiveVoicePractice
          level={selectedLevel}
          topic={selectedTopic}
          userName={user?.name}
          initialMode="pronunciation"
          kidsFriendly
          onBack={() => setView("topic")}
        />
      )}

      {/* =====================================================================
       * VIEW 6: SHORT 5-QUESTION KIDS GAME
       * =================================================================== */}
      {view === "play" && current && (
        <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-8 md:px-6">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setView("topic")}
              className="kids-btn-secondary py-2 px-4 text-sm"
            >
              <ArrowLeft size={16} /> Salir
            </button>
            <div className="flex items-center gap-2 rounded-full bg-white border-2 border-sky-200 px-4 py-1.5 text-xs font-extrabold text-slate-800">
              <span>Desafío {index + 1} / {session.length}</span>
              <span className="text-emerald-600">· {score} ✓</span>
            </div>
          </div>

          <div className="h-3.5 rounded-full bg-white border-2 border-sky-200 overflow-hidden">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${((index + 1) / Math.max(session.length, 1)) * 100}%` }}
            />
          </div>

          {/* Mascot reaction bar */}
          <div className="flex items-center gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 px-4 py-2.5">
            <span className="text-3xl kids-bob">
              {mascotMood === "cheer" ? "🥳" : mascotMood === "encourage" ? "🤗" : "🦉"}
            </span>
            <p className="text-xs md:text-sm font-bold text-amber-950">
              {mascotMood === "cheer"
                ? "¡Genial! ¡Lo hiciste súper bien!"
                : mascotMood === "encourage"
                ? "¡Buen intento! Mirá la pista abajo para la próxima."
                : "¡Vos podés! Elegí o conectá la respuesta correcta."}
            </p>
          </div>

          <div className="kids-card flex flex-col gap-5">
            <h2 className="font-kids text-2xl md:text-3xl font-bold text-slate-900 leading-snug">
              {current.prompt}
            </h2>

            {current.media && (
              <div className="flex justify-center">
                <ExerciseMediaCard media={current.media} />
              </div>
            )}

            {currentType === "match_pairs" ? (
              <MatchPairsExercise
                question={current}
                answered={interactiveDone !== null}
                theme="kids"
                onComplete={(res) => {
                  setInteractiveDone(res)
                  recordAttempt(current, res.isCorrect, res.selectedAnswer, res.correctAnswer)
                }}
              />
            ) : currentType === "word_scramble" ? (
              <WordScrambleExercise
                question={current}
                answered={interactiveDone !== null}
                theme="kids"
                onComplete={(res) => {
                  setInteractiveDone(res)
                  recordAttempt(current, res.isCorrect, res.selectedAnswer, res.correctAnswer)
                }}
              />
            ) : currentType === "pronunciation" ? (
              <PronunciationExercise
                question={current}
                answered={interactiveDone !== null}
                canUseAi={canUseAi}
                theme="kids"
                onOpenLivePronunciation={() => setView("voice")}
                onComplete={(res) => {
                  setInteractiveDone(res)
                  recordAttempt(current, res.isCorrect, res.selectedAnswer, res.correctAnswer)
                }}
              />
            ) : currentType === "open_response" || current.options.length === 0 ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (isAnswered || !typedAnswer.trim()) return
                  const clean = typedAnswer.trim()
                  const expected = current.expectedAnswer || ""
                  const candidates = [expected, ...(current.acceptableAnswers ?? [])]
                    .map((c) => c.trim())
                    .filter(Boolean)
                  const norm = normalizeKidText(clean)
                  const isCorrect = candidates.some((c) => {
                    if (normalizeKidText(c) === norm) return true
                    if (current.prompt.includes("______")) {
                      const completed = current.prompt.replace(/_{2,}/g, c)
                      if (normalizeKidText(completed) === norm) return true
                    }
                    return false
                  })
                  const res = {
                    isCorrect,
                    selectedAnswer: clean,
                    correctAnswer: expected,
                  }
                  setInteractiveDone(res)
                  recordAttempt(current, isCorrect, clean, expected)
                }}
                className="flex flex-col gap-3"
              >
                {current.hint && (
                  <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                    💡 Pista: {current.hint}
                  </p>
                )}
                <input
                  type="text"
                  value={typedAnswer}
                  onChange={(e) => setTypedAnswer(e.target.value)}
                  disabled={isAnswered}
                  placeholder="Escribí tu respuesta en inglés..."
                  className="w-full rounded-2xl border-4 border-sky-200 bg-sky-50/40 px-4 py-3 text-base font-bold text-slate-900 focus:border-sky-400 focus:outline-none"
                />
                {!isAnswered && (
                  <button
                    type="submit"
                    disabled={!typedAnswer.trim()}
                    className="kids-btn-primary self-start"
                  >
                    <Check size={16} /> ¡Comprobar!
                  </button>
                )}
                {interactiveDone && !interactiveDone.isCorrect && (
                  <p className="text-xs font-bold text-rose-700">
                    Respuesta esperada: <span className="text-emerald-700">{interactiveDone.correctAnswer}</span>
                  </p>
                )}
              </form>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {current.options.map((option, optIdx) => {
                  const isCorrectOpt = optIdx === current.answer
                  const isPicked = selectedOpt === optIdx
                  return (
                    <button
                      key={`${optIdx}-${option}`}
                      type="button"
                      disabled={isAnswered}
                      onClick={() => chooseMcOption(optIdx)}
                      className={`flex items-center justify-between gap-3 rounded-2xl border-4 p-4 text-left font-bold text-base transition-all ${
                        !isAnswered
                          ? "border-sky-200 bg-sky-50/40 hover:border-sky-400 hover:bg-sky-50"
                          : isCorrectOpt
                          ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                          : isPicked
                          ? "border-rose-400 bg-rose-50 text-rose-900"
                          : "border-slate-200 bg-slate-50 text-slate-400 opacity-70"
                      }`}
                    >
                      <span>{option}</span>
                      {isAnswered && isCorrectOpt && <Check size={18} className="text-emerald-600 shrink-0" />}
                      {isAnswered && isPicked && !isCorrectOpt && <X size={18} className="text-rose-600 shrink-0" />}
                    </button>
                  )
                })}
              </div>
            )}

            {isAnswered && (
              <div className="rounded-2xl border-2 border-sky-200 bg-sky-50/70 p-4 flex flex-col gap-3">
                <p className="text-sm font-medium text-slate-800 whitespace-pre-line">
                  {current.explanation}
                </p>
                {current.word && (
                  <div>
                    <AudioWordBadge word={current.word} />
                  </div>
                )}
                <button
                  type="button"
                  onClick={finishOrNext}
                  className="kids-btn-primary self-start"
                >
                  {index === session.length - 1 ? "¡Ver mis estrellas!" : "Siguiente desafío"}
                  <ArrowRight size={16} />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
       * VIEW 7: KIDS CELEBRATION RESULTS
       * =================================================================== */}
      {view === "results" && selectedTopic && (
        <div className="mx-auto flex max-w-2xl flex-col items-center gap-6 px-4 py-12 text-center">
          <div className="kids-card w-full flex flex-col items-center gap-5 bg-gradient-to-b from-amber-50 to-white border-amber-400">
            <span className="text-6xl kids-bob">🏆</span>
            <h1 className="font-kids text-3xl md:text-4xl font-bold text-slate-900">
              ¡Misión cumplida!
            </h1>
            <div className="flex items-center gap-2">
              {Array.from({ length: 3 }).map((_, idx) => {
                const earned = computeStarsForScore(score, session.length)
                return (
                  <Star
                    key={idx}
                    size={36}
                    className={
                      idx < earned
                        ? "fill-amber-400 text-amber-500 drop-shadow-xs"
                        : "fill-slate-200 text-slate-300"
                    }
                  />
                )
              })}
            </div>
            <p className="text-base font-bold text-slate-700">
              Acertaste <span className="text-emerald-600">{score} de {session.length}</span> desafíos en{" "}
              <strong>{selectedTopic.title}</strong>
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => void startKidsRound(selectedTopic)}
                className="kids-btn-primary"
              >
                <RotateCcw size={16} /> Jugar otra vez
              </button>
              <button
                type="button"
                onClick={() => setView("map")}
                className="kids-btn-secondary"
              >
                <Sparkles size={16} /> Volver al mapa
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
