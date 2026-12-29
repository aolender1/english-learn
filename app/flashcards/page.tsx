import type { Metadata } from "next"
import { VocabFlashcardsPage } from "@/components/vocab-flashcards-page"

export const metadata: Metadata = {
  title: "Flashcards Visuales por Tema — Wordshift",
  description:
    "Aprendé vocabulario en inglés por temas (Colores, Animales, Acciones, Deportes, Comida y más) con imágenes, audio y repaso SRS.",
}

export default function FlashcardsPage() {
  return <VocabFlashcardsPage />
}
