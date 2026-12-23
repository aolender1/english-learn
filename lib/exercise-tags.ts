export type ExerciseTrackId =
  | "general"
  | "kids"
  | "business"
  | "travel"
  | "tech"
  | "finance"
  | "medical"
  | "hospitality"
  | "academic"

export type ExerciseTrackMeta = {
  id: ExerciseTrackId
  label: string
  shortLabel: string
  audience: "kids" | "adults" | "all"
  promptContext: string
  badgeClass: string
}

export const EXERCISE_TRACKS: readonly ExerciseTrackMeta[] = [
  {
    id: "general",
    label: "General / Everyday",
    shortLabel: "General",
    audience: "all",
    promptContext: "",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
  {
    id: "kids",
    label: "Kids & Teens",
    shortLabel: "Kids",
    audience: "kids",
    promptContext:
      "Kids and teens everyday life: school, family, pets, hobbies, sports, park, friends, holidays. No office or corporate topics.",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  {
    id: "business",
    label: "English for Business",
    shortLabel: "Business",
    audience: "adults",
    promptContext:
      "Business and workplace English: office, meetings, emails, clients, schedules, projects, colleagues.",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  {
    id: "travel",
    label: "English for Travelers",
    shortLabel: "Travel",
    audience: "all",
    promptContext:
      "Travel and tourism English: airports, hotels, directions, tickets, restaurants, sightseeing.",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  {
    id: "tech",
    label: "English for IT & Tech",
    shortLabel: "IT & Tech",
    audience: "adults",
    promptContext:
      "Software, IT and technology workplace: bugs, apps, servers, code reviews, users, remote teams.",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  {
    id: "finance",
    label: "English for Finance",
    shortLabel: "Finance",
    audience: "adults",
    promptContext:
      "Finance and accounting: budgets, invoices, banking, payments, investments, reports.",
    badgeClass: "bg-teal-50 text-teal-800 border-teal-200",
  },
  {
    id: "medical",
    label: "English for Healthcare",
    shortLabel: "Healthcare",
    audience: "adults",
    promptContext:
      "Healthcare and medical situations: clinics, patients, appointments, symptoms, pharmacy.",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
  {
    id: "hospitality",
    label: "English for Hospitality",
    shortLabel: "Hospitality",
    audience: "adults",
    promptContext:
      "Hospitality and gastronomy: restaurants, hotel reception, reservations, customer service.",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-200",
  },
  {
    id: "academic",
    label: "English for Academic / Exams",
    shortLabel: "Academic",
    audience: "all",
    promptContext:
      "Academic and exam preparation: essays, lectures, research, university life, Cambridge exam tasks.",
    badgeClass: "bg-violet-50 text-violet-700 border-violet-200",
  },
] as const

export const VALID_EXERCISE_TRACK_IDS = new Set<string>(EXERCISE_TRACKS.map((t) => t.id))

export const ADULT_ONLY_TAGS = new Set<ExerciseTrackId>([
  "business",
  "finance",
  "tech",
  "medical",
  "hospitality",
])

const KIDS_LEVELS = new Set<string>(["pre-a1-starters", "a1-movers", "a2-flyers"])

export function isValidExerciseTag(value: unknown): value is ExerciseTrackId {
  return typeof value === "string" && VALID_EXERCISE_TRACK_IDS.has(value.trim().toLowerCase())
}

export function defaultTagsForLevel(level: string): ExerciseTrackId[] {
  return KIDS_LEVELS.has(level) ? ["kids"] : ["general"]
}

export function sanitizeExerciseTags(
  raw: unknown,
  fallback: ExerciseTrackId[] = ["general"],
): ExerciseTrackId[] {
  if (!Array.isArray(raw)) return [...fallback]
  const seen = new Set<ExerciseTrackId>()
  for (const item of raw) {
    if (typeof item !== "string") continue
    const norm = item.trim().toLowerCase()
    if (VALID_EXERCISE_TRACK_IDS.has(norm)) {
      seen.add(norm as ExerciseTrackId)
    }
  }
  return seen.size > 0 ? Array.from(seen) : [...fallback]
}

export function getTrackMeta(id: string): ExerciseTrackMeta {
  const norm = typeof id === "string" ? id.trim().toLowerCase() : "general"
  return EXERCISE_TRACKS.find((t) => t.id === norm) ?? EXERCISE_TRACKS[0]
}

export function hasAdultOnlyTag(tags: unknown): boolean {
  if (!Array.isArray(tags)) return false
  return tags.some(
    (tag) => typeof tag === "string" && ADULT_ONLY_TAGS.has(tag.trim().toLowerCase() as ExerciseTrackId),
  )
}
