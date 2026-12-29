import rawDecks from "@/data/vocab-flashcard-decks.json"
import { notoWebpUrl } from "./noto-emoji"

export type VocabCardVisual =
  | { kind: "image"; src: string }
  | { kind: "color"; hex: string; borderHex?: string }
  | { kind: "arasaac"; pictogramId: number }
  | { kind: "emoji"; codepoint: string }

export type VocabCardLevel = "pre-a1-starters" | "a1-movers" | "a2-flyers"

export type VocabFlashcardItem = {
  id: string
  slug: string
  en: string
  es: string
  microExampleEn?: string
  microExampleEs?: string
  level: VocabCardLevel
  visualHint?: string
  visual: VocabCardVisual
  fallbackEmoji: string
}

export type VocabDeckAccent =
  | "rose"
  | "emerald"
  | "sky"
  | "amber"
  | "violet"
  | "orange"
  | "teal"
  | "indigo"
  | "pink"
  | "cyan"

export type VocabFlashcardDeck = {
  id: string
  titleEn: string
  titleEs: string
  descriptionEs: string
  icon: string
  accentColor: VocabDeckAccent
  cards: VocabFlashcardItem[]
}

export const VOCAB_FLASHCARD_DECKS = rawDecks as VocabFlashcardDeck[]

export function arasaacPngUrl(pictogramId: number): string {
  return `https://static.arasaac.org/pictograms/${pictogramId}/${pictogramId}_500.png`
}

export function resolveVisualImageUrl(visual: VocabCardVisual): string | null {
  switch (visual.kind) {
    case "image":
      return visual.src
    case "arasaac":
      return arasaacPngUrl(visual.pictogramId)
    case "emoji":
      return notoWebpUrl(visual.codepoint)
    case "color":
      return null
  }
}

export function deckUsesArasaac(deck: VocabFlashcardDeck): boolean {
  return deck.cards.some((card) => card.visual.kind === "arasaac")
}

export function anyDeckUsesArasaac(decks: VocabFlashcardDeck[] = VOCAB_FLASHCARD_DECKS): boolean {
  return decks.some(deckUsesArasaac)
}

export function findVocabDeck(deckId: string): VocabFlashcardDeck | undefined {
  return VOCAB_FLASHCARD_DECKS.find((deck) => deck.id === deckId)
}
