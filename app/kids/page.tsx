import type { Metadata } from "next"
import { KidsApp } from "@/components/kids-app"

export const metadata: Metadata = {
  title: "Wordshift Kids — Aventura en Inglés",
  description: "Aprendé inglés jugando por islas con juegos interactivos, flashcards y voz.",
}

export default function KidsPage() {
  return <KidsApp />
}
