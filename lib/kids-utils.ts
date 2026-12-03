import type { CefrLevel } from "./question-bank"

export type KidsIslandDef = {
  level: CefrLevel
  title: string
  subtitle: string
  badge: string
  emoji: string
  gradient: string
  border: string
  accent: string
}

export const KIDS_ISLANDS: readonly KidsIslandDef[] = [
  {
    level: "pre-a1-starters",
    title: "Isla Exploradores",
    subtitle: "Pre A1 Starters · Primeras palabras y frases",
    badge: "6–8 años",
    emoji: "🐣",
    gradient: "from-amber-100 to-orange-100",
    border: "border-amber-400",
    accent: "text-amber-900",
  },
  {
    level: "a1-movers",
    title: "Valle Aventura",
    subtitle: "A1 Movers · Acciones y vida cotidiana",
    badge: "8–10 años",
    emoji: "🦊",
    gradient: "from-sky-100 to-cyan-100",
    border: "border-sky-400",
    accent: "text-sky-900",
  },
  {
    level: "a2-flyers",
    title: "Cumbre Campeones",
    subtitle: "A2 Flyers · Historias, pasados y desafíos",
    badge: "10–12 años",
    emoji: "🚀",
    gradient: "from-emerald-100 to-teal-100",
    border: "border-emerald-400",
    accent: "text-emerald-900",
  },
] as const

const KIDS_STARS_KEY = "wordshift-kids-stars-v1"
const KIDS_MUTE_KEY = "wordshift-kids-muted"

export type KidsStarMap = Record<string, number>

export function loadKidsStars(): KidsStarMap {
  if (typeof window === "undefined") return {}
  try {
    const raw = JSON.parse(window.localStorage.getItem(KIDS_STARS_KEY) ?? "{}")
    return raw && typeof raw === "object" ? (raw as KidsStarMap) : {}
  } catch {
    return {}
  }
}

export function saveKidsTopicStars(level: CefrLevel, topicSlug: string, stars: number): KidsStarMap {
  const current = loadKidsStars()
  const key = `${level}:${topicSlug}`
  const clamped = Math.max(0, Math.min(3, Math.round(stars)))
  const next: KidsStarMap = {
    ...current,
    [key]: Math.max(current[key] ?? 0, clamped),
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(KIDS_STARS_KEY, JSON.stringify(next))
    } catch {
      /* ignore */
    }
  }
  return next
}

export function computeStarsForScore(score: number, total: number): number {
  if (total <= 0) return 1
  const pct = score / total
  if (pct >= 0.8) return 3
  if (pct >= 0.6) return 2
  return 1
}

export function loadKidsMuted(): boolean {
  if (typeof window === "undefined") return false
  try {
    return window.localStorage.getItem(KIDS_MUTE_KEY) === "1"
  } catch {
    return false
  }
}

export function saveKidsMuted(muted: boolean) {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(KIDS_MUTE_KEY, muted ? "1" : "0")
  } catch {
    /* ignore */
  }
}

export function playKidSound(kind: "correct" | "wrong" | "star" | "victory", muted = false) {
  if (muted || typeof window === "undefined") return
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) return

  try {
    const ctx = new AudioCtx()
    const now = ctx.currentTime

    const playNote = (freq: number, start: number, duration: number, type: OscillatorType = "triangle", gainPeak = 0.14) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(freq, start)
      gain.gain.setValueAtTime(0.001, start)
      gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(start)
      osc.stop(start + duration + 0.02)
    }

    if (kind === "correct") {
      playNote(523.25, now, 0.12)
      playNote(659.25, now + 0.09, 0.18)
    } else if (kind === "wrong") {
      playNote(310, now, 0.14, "sine", 0.1)
      playNote(240, now + 0.12, 0.18, "sine", 0.09)
    } else if (kind === "star") {
      playNote(587.33, now, 0.1)
      playNote(783.99, now + 0.08, 0.18)
    } else {
      playNote(523.25, now, 0.12)
      playNote(659.25, now + 0.1, 0.12)
      playNote(783.99, now + 0.2, 0.14)
      playNote(1046.5, now + 0.32, 0.28)
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {})
    }, 900)
  } catch {
    /* ignore Web Audio restrictions */
  }
}

const STOP_EMOJIS = ["🌟", "🎈", "🧩", "🦊", "🎨", "🚀", "🌈", "🎯", "🦋", "🍎", "⚽", "🎵"]

export function emojiForTopicStop(slug: string, idx: number): string {
  const s = slug.toLowerCase()
  if (s.includes("phonetics") || s.includes("pronunciation")) return "🎵"
  if (s.includes("animal")) return "🐾"
  if (s.includes("food") || s.includes("count")) return "🍎"
  if (s.includes("present-continuous")) return "🏃"
  if (s.includes("can-cant")) return "🦸"
  if (s.includes("preposition")) return "📦"
  if (s.includes("past")) return "⏳"
  if (s.includes("future") || s.includes("going-to")) return "🚀"
  if (s.includes("adject")) return "🎨"
  return STOP_EMOJIS[idx % STOP_EMOJIS.length]
}
