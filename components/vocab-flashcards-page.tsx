"use client"

import { useState } from "react"
import { BookOpen, Sparkles } from "lucide-react"
import { VocabFlashcards } from "@/components/vocab-flashcards"

export function VocabFlashcardsPage() {
  const [theme, setTheme] = useState<"kids" | "classic">("kids")

  return (
    <div className={theme === "kids" ? "kids-theme min-h-screen" : "min-h-screen bg-background text-foreground"}>
      <header
        className={
          theme === "kids"
            ? "sticky top-0 z-40 border-b-2 border-sky-200 bg-white/90 backdrop-blur"
            : "sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur"
        }
      >
        <div className="mx-auto flex min-h-16 max-w-5xl items-center justify-between gap-3 px-4 md:px-6">
          <a href="/" className="flex items-center gap-2.5 text-left">
            <span
              className={
                theme === "kids"
                  ? "flex size-9 items-center justify-center rounded-2xl bg-amber-400 text-lg shadow-xs"
                  : "flex size-9 items-center justify-center rounded bg-primary text-primary-foreground"
              }
            >
              {theme === "kids" ? "🎴" : <BookOpen size={18} />}
            </span>
            <div>
              <span
                className={
                  theme === "kids"
                    ? "font-kids text-lg font-bold text-slate-900 block leading-none"
                    : "font-serif text-lg font-semibold text-foreground block leading-none"
                }
              >
                Wordshift Flashcards
              </span>
              <span className="text-[11px] font-medium text-muted-foreground">
                Vocabulario visual por tema
              </span>
            </div>
          </a>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === "kids" ? "classic" : "kids"))}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-secondary/60 transition-colors"
              title="Cambiar estilo visual"
            >
              <Sparkles size={13} className="text-amber-500" />
              {theme === "kids" ? "Estilo clásico" : "Estilo Kids"}
            </button>
            <a
              href="/kids"
              className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
            >
              🌟 Zona Kids
            </a>
            <a
              href="/"
              className="hidden sm:inline-flex rounded-full border border-border bg-secondary/50 px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-secondary"
            >
              Inicio
            </a>
          </div>
        </div>
      </header>

      <VocabFlashcards
        theme={theme}
        backLabel="Volver al inicio"
        onBack={() => {
          if (typeof window !== "undefined") window.location.href = "/"
        }}
      />
    </div>
  )
}
