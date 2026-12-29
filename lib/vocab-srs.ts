import type { VocabFlashcardDeck, VocabFlashcardItem } from "./vocab-flashcards"

export const VOCAB_SRS_STORAGE_KEY = "wordshift-vocab-srs-v1"

export type VocabCardSrsState = {
  box: 0 | 1 | 2 | 3
  seen: number
  correct: number
  lastSeenAt: string
  nextReviewAt: string
}

export type VocabSrsMap = Record<string, VocabCardSrsState>

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

function shuffle<T>(items: T[]): T[] {
  const next = [...items]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  return next
}

export function loadVocabSrs(): VocabSrsMap {
  if (typeof window === "undefined") return {}
  try {
    const raw = window.localStorage.getItem(VOCAB_SRS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    return parsed as VocabSrsMap
  } catch {
    return {}
  }
}

function saveVocabSrs(map: VocabSrsMap): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(VOCAB_SRS_STORAGE_KEY, JSON.stringify(map))
  } catch {
    /* ignore storage quota errors */
  }
}

export function recordVocabCardRating(
  cardId: string,
  rating: "again" | "hard" | "know",
): VocabSrsMap {
  const current = loadVocabSrs()
  const prev = current[cardId]
  const now = Date.now()
  const nowIso = new Date(now).toISOString()

  let box: 0 | 1 | 2 | 3
  let nextReviewAt: string
  let correctDelta = 0

  if (rating === "again") {
    box = 0
    nextReviewAt = nowIso
  } else if (rating === "hard") {
    box = 1
    nextReviewAt = new Date(now + 12 * HOUR_MS).toISOString()
  } else {
    box = 3
    nextReviewAt = new Date(now + 3 * DAY_MS).toISOString()
    correctDelta = 1
  }

  const next: VocabSrsMap = {
    ...current,
    [cardId]: {
      box,
      seen: (prev?.seen ?? 0) + 1,
      correct: (prev?.correct ?? 0) + correctDelta,
      lastSeenAt: nowIso,
      nextReviewAt,
    },
  }

  saveVocabSrs(next)
  return next
}

export function getDeckSrsStats(
  deck: VocabFlashcardDeck,
  srs: VocabSrsMap,
): { total: number; mastered: number; learning: number; due: number } {
  const now = Date.now()
  let mastered = 0
  let learning = 0
  let due = 0

  for (const card of deck.cards) {
    const state = srs[card.id]
    if (!state) continue
    const reviewMs = Date.parse(state.nextReviewAt)
    const isDue = state.box === 0 || (Number.isFinite(reviewMs) && reviewMs <= now)
    if (isDue) due++
    if (state.box >= 3 && !isDue) mastered++
    else if (state.box >= 1 || state.seen > 0) learning++
  }

  return {
    total: deck.cards.length,
    mastered,
    learning,
    due,
  }
}

export function orderDeckCardsForSession(
  cards: VocabFlashcardItem[],
  srs: VocabSrsMap,
): VocabFlashcardItem[] {
  const now = Date.now()
  const dueBucket: VocabFlashcardItem[] = []
  const unseenBucket: VocabFlashcardItem[] = []
  const learningBucket: VocabFlashcardItem[] = []
  const masteredBucket: VocabFlashcardItem[] = []

  for (const card of cards) {
    const state = srs[card.id]
    if (!state) {
      unseenBucket.push(card)
      continue
    }
    const reviewMs = Date.parse(state.nextReviewAt)
    const isDue = state.box === 0 || (Number.isFinite(reviewMs) && reviewMs <= now)
    if (isDue) {
      dueBucket.push(card)
    } else if (state.box >= 3) {
      masteredBucket.push(card)
    } else {
      learningBucket.push(card)
    }
  }

  return [
    ...shuffle(dueBucket),
    ...shuffle(unseenBucket),
    ...shuffle(learningBucket),
    ...shuffle(masteredBucket),
  ]
}

export function resetDeckSrs(deck: VocabFlashcardDeck): VocabSrsMap {
  const current = loadVocabSrs()
  const next: VocabSrsMap = { ...current }
  for (const card of deck.cards) {
    delete next[card.id]
  }
  saveVocabSrs(next)
  return next
}
