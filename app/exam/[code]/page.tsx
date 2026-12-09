import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { ArrowLeft, BookOpen } from "lucide-react"

import { ExamRunner } from "@/components/exam-runner"
import { getCurrentUser } from "@/lib/auth/current-user"

export const metadata: Metadata = {
  title: "Examen Privado — Wordshift",
}

export default async function ExamPage({
  params,
}: {
  params: Promise<{ code: string }>
}) {
  const { code } = await params
  let user = null
  try {
    user = await getCurrentUser()
  } catch {
    user = null
  }
  if (!user) {
    redirect("/auth/sign-in")
  }

  return (
    <main className="min-h-screen bg-background">
      <header className="border-b border-border bg-background/95">
        <div className="mx-auto flex min-h-14 max-w-6xl items-center justify-between px-5 md:px-8">
          <a href="/" className="flex items-center gap-2" aria-label="Wordshift home">
            <span className="flex size-7 items-center justify-center bg-primary text-primary-foreground">
              <BookOpen size={15} aria-hidden="true" />
            </span>
            <span className="font-semibold text-sm tracking-tight">Wordshift · Evaluación</span>
          </a>
          <a href="/" className="button-back text-xs">
            <ArrowLeft size={14} aria-hidden="true" /> Volver a inicio
          </a>
        </div>
      </header>
      <ExamRunner code={decodeURIComponent(code)} />
    </main>
  )
}
