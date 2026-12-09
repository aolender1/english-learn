"use client"

import { Mail, MessageSquare, BookOpen, Megaphone, Sparkles } from "lucide-react"
import type { CambridgeReadingPayload } from "@/lib/exercise-payloads"

type Props = {
  payload: CambridgeReadingPayload
  prompt?: string
}

export function CambridgeReadingCard({ payload, prompt }: Props) {
  const {
    partLabel,
    artifactType,
    artifactTitle,
    sender,
    recipient,
    subject,
    body,
    footerNote,
    questionStem,
  } = payload

  const heading = artifactTitle || subject

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded bg-foreground text-background px-2.5 py-1 text-[11px] font-mono font-semibold uppercase tracking-wider">
          <BookOpen size={12} />
          {partLabel || "Reading Part 1"}
        </span>
        {prompt && (
          <span className="text-xs text-muted-foreground">{prompt}</span>
        )}
      </div>

      {artifactType === "phone_sms" ? (
        <div className="mx-auto w-full max-w-[300px] rounded-[28px] border-[6px] border-neutral-900 bg-neutral-900 p-2.5 shadow-md">
          <div className="mx-auto mb-2.5 h-1.5 w-12 rounded-full bg-neutral-700" />
          <div className="rounded-lg bg-white px-4 py-3.5 text-neutral-900 min-h-[160px] flex flex-col justify-between gap-3">
            {(sender || recipient || heading) && (
              <div className="border-b border-neutral-200 pb-1.5 text-[11px] font-mono text-neutral-600 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-semibold text-neutral-800">
                  <MessageSquare size={11} />
                  {recipient ? `To: ${recipient}` : heading || "Message"}
                </span>
                {sender && <span>From: {sender}</span>}
              </div>
            )}
            <p className="text-sm leading-relaxed whitespace-pre-line font-sans text-neutral-900">
              {body}
            </p>
            {(sender || footerNote) && (
              <div className="text-xs text-neutral-600 font-medium pt-1">
                {footerNote || (sender ? `— ${sender}` : "")}
              </div>
            )}
          </div>
          <div className="mx-auto mt-2.5 size-6 rounded-full border-2 border-neutral-600 bg-neutral-800" />
        </div>
      ) : artifactType === "email" ? (
        <div className="w-full max-w-md rounded-md border-2 border-neutral-800 bg-white text-neutral-900 shadow-sm overflow-hidden">
          <div className="bg-neutral-800 px-3 py-2 text-xs font-semibold text-white flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5">
              <Mail size={13} />
              {heading || "New Message"}
            </span>
            <span className="text-[10px] font-mono opacity-80">E-MAIL</span>
          </div>
          {(sender || recipient) && (
            <div className="border-b border-neutral-200 bg-neutral-50 px-3.5 py-2 flex flex-col gap-1.5 text-xs">
              {sender && (
                <div className="flex items-center gap-2">
                  <span className="w-10 text-neutral-500 font-medium">From:</span>
                  <span className="border border-neutral-300 bg-white px-2 py-0.5 rounded text-neutral-900 font-medium">
                    {sender}
                  </span>
                </div>
              )}
              {recipient && (
                <div className="flex items-center gap-2">
                  <span className="w-10 text-neutral-500 font-medium">To:</span>
                  <span className="border border-neutral-300 bg-white px-2 py-0.5 rounded text-neutral-900">
                    {recipient}
                  </span>
                </div>
              )}
            </div>
          )}
          <div className="p-4 text-sm leading-relaxed whitespace-pre-line font-sans">
            {body}
          </div>
          {footerNote && (
            <div className="border-t border-neutral-200 bg-neutral-50 px-4 py-2 text-xs text-neutral-600">
              {footerNote}
            </div>
          )}
        </div>
      ) : artifactType === "sign_notice" ? (
        <div className="mx-auto w-full max-w-sm rounded-xl bg-neutral-900 px-5 py-5 text-center text-white shadow-md border-2 border-neutral-800 flex flex-col gap-2.5">
          <div className="inline-flex items-center justify-center gap-1.5 text-xs font-mono uppercase tracking-widest text-neutral-300">
            <Megaphone size={13} />
            Notice
          </div>
          {heading && (
            <h3 className="text-base font-bold uppercase tracking-wide text-white border-b border-neutral-700 pb-2">
              {heading}
            </h3>
          )}
          <p className="text-sm leading-relaxed whitespace-pre-line text-neutral-100">
            {body}
          </p>
          {footerNote && (
            <div className="mt-1 inline-block mx-auto rounded bg-white/15 px-3 py-1 text-xs font-semibold text-amber-200">
              {footerNote}
            </div>
          )}
        </div>
      ) : artifactType === "ad_blurb" ? (
        <div className="mx-auto w-full max-w-md rounded-2xl border-2 border-neutral-700 bg-white p-1 shadow-sm">
          <div className="rounded-xl border border-neutral-400 bg-neutral-50 px-5 py-4 text-center text-neutral-900 flex flex-col gap-2">
            {heading && (
              <div className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
                <Sparkles size={12} />
                {heading}
              </div>
            )}
            <p className="text-sm leading-relaxed whitespace-pre-line font-medium text-neutral-900">
              {body}
            </p>
            {(sender || footerNote) && (
              <p className="text-xs text-neutral-600 pt-1">
                {[sender, footerNote].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="w-full rounded-lg border border-border bg-secondary/25 px-5 py-4 flex flex-col gap-2">
          {heading && (
            <h3 className="font-serif text-base font-semibold text-foreground border-b border-border/60 pb-2">
              {heading}
            </h3>
          )}
          <p className="text-sm sm:text-base leading-relaxed whitespace-pre-line font-serif text-foreground">
            {body}
          </p>
          {(sender || footerNote) && (
            <div className="text-xs text-muted-foreground pt-1 border-t border-border/40">
              {[sender, footerNote].filter(Boolean).join(" · ")}
            </div>
          )}
        </div>
      )}

      {questionStem && (
        <div className="rounded border-l-4 border-primary bg-primary/5 px-3.5 py-2 text-sm font-semibold text-foreground">
          {questionStem}
        </div>
      )}
    </div>
  )
}
