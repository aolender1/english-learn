import { and, eq, inArray, or } from "drizzle-orm"
import { auth } from "@/lib/auth/server"
import { db } from "@/lib/db"
import { studentInvitations, teacherStudents, userProfiles } from "@/lib/db/schema"

const DEFAULT_TEACHER_EMAILS = ["albertolender@gmail.com", "marisol91088@gmail.com"]

/**
 * Emails allowed to sign up as teachers. Configurable via the
 * TEACHER_EMAILS env var (comma-separated) so new teachers can be added
 * without a code change; falls back to the defaults above.
 */
export const TEACHER_EMAILS: ReadonlySet<string> = new Set(
  (process.env.TEACHER_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)
    .concat(DEFAULT_TEACHER_EMAILS),
)

export type AppRole = "teacher" | "student"
export type AccountStatus = "active" | "paused"
export type AppUser = {
  id: string
  email: string
  name: string | null
  role: AppRole
  status: AccountStatus
  onboardingComplete: boolean
  tags: string[]
}

export class UnauthorizedSignupError extends Error {
  constructor(message = "This email has not been invited by a teacher.") {
    super(message)
    this.name = "UnauthorizedSignupError"
  }
}

function toAppUser(row: typeof userProfiles.$inferSelect, tags: string[] = []): AppUser {
  return {
    id: row.userId,
    email: row.email,
    name: row.name,
    role: row.role as AppRole,
    status: row.status === "paused" ? "paused" : "active",
    onboardingComplete: row.onboardingComplete,
    tags,
  }
}

async function loadStudentTags(userId: string): Promise<string[]> {
  const rows = await db
    .select({ tags: teacherStudents.tags })
    .from(teacherStudents)
    .where(eq(teacherStudents.studentUserId, userId))

  const seen = new Set<string>()
  const out: string[] = []
  for (const row of rows) {
    if (!Array.isArray(row.tags)) continue
    for (const raw of row.tags) {
      const clean = String(raw ?? "").trim()
      if (!clean) continue
      const key = clean.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(clean)
    }
  }
  return out
}

async function reconcilePendingStudentInvitations(userId: string, email: string): Promise<number> {
  const pending = await db
    .select({
      id: studentInvitations.id,
      teacherUserId: studentInvitations.teacherUserId,
    })
    .from(studentInvitations)
    .where(and(eq(studentInvitations.email, email), eq(studentInvitations.status, "pending")))

  if (pending.length === 0) return 0

  const now = new Date()
  await db.transaction(async (tx) => {
    await tx
      .update(studentInvitations)
      .set({ status: "accepted", acceptedByUserId: userId, acceptedAt: now })
      .where(inArray(studentInvitations.id, pending.map((inv) => inv.id)))

    for (const inv of pending) {
      await tx
        .insert(teacherStudents)
        .values({ teacherUserId: inv.teacherUserId, studentUserId: userId })
        .onConflictDoNothing()
    }
  })

  return pending.length
}

/**
 * Returns the authenticated app user, provisioning the user_profiles row on
 * first sign-in. Teachers are bootstrapped from a fixed allowlist; every
 * other email must match a pending student invitation, otherwise the
 * freshly created Neon Auth account is deleted and rejected.
 */
export async function getCurrentUser(): Promise<AppUser | null> {
  const { data: session } = await auth.getSession()
  if (!session?.user) return null

  const userId = session.user.id
  const email = session.user.email.toLowerCase()

  let [existing] = await db
    .select()
    .from(userProfiles)
    .where(or(eq(userProfiles.userId, userId), eq(userProfiles.email, email)))
    .limit(1)

  if (existing) {
    if (existing.userId !== userId) {
      const oldUserId = existing.userId
      await db.transaction(async (tx) => {
        await tx.update(userProfiles).set({ userId }).where(eq(userProfiles.email, email))
        await tx.update(studentInvitations).set({ teacherUserId: userId }).where(eq(studentInvitations.teacherUserId, oldUserId))
        await tx.update(studentInvitations).set({ acceptedByUserId: userId }).where(eq(studentInvitations.acceptedByUserId, oldUserId))
        await tx.update(teacherStudents).set({ teacherUserId: userId }).where(eq(teacherStudents.teacherUserId, oldUserId))
        await tx.update(teacherStudents).set({ studentUserId: userId }).where(eq(teacherStudents.studentUserId, oldUserId))
      })
      existing.userId = userId
    }
    const sessionName = session.user.name?.trim()
    if (!existing.name?.trim() && sessionName) {
      await db
        .update(userProfiles)
        .set({ name: sessionName, updatedAt: new Date() })
        .where(eq(userProfiles.userId, existing.userId))
      existing.name = sessionName
    }
    if (existing.role === "student") {
      await reconcilePendingStudentInvitations(existing.userId, email)
      const tags = await loadStudentTags(existing.userId)
      return toAppUser(existing, tags)
    }
    return toAppUser(existing, [])
  }

  if (TEACHER_EMAILS.has(email)) {
    await db
      .insert(userProfiles)
      .values({ userId, email, name: session.user.name?.trim() || null, role: "teacher", onboardingComplete: true })
      .onConflictDoNothing()
  } else {
    const pendingInvitations = await db
      .select({
        id: studentInvitations.id,
        teacherUserId: studentInvitations.teacherUserId,
      })
      .from(studentInvitations)
      .where(and(eq(studentInvitations.email, email), eq(studentInvitations.status, "pending")))

    if (pendingInvitations.length === 0) {
      await auth.deleteUser()
      throw new UnauthorizedSignupError()
    }

    const now = new Date()
    await db.transaction(async (tx) => {
      await tx
        .insert(userProfiles)
        .values({ userId, email, name: session.user.name?.trim() || null, role: "student", onboardingComplete: false })
        .onConflictDoNothing()
      await tx
        .update(studentInvitations)
        .set({ status: "accepted", acceptedByUserId: userId, acceptedAt: now })
        .where(inArray(studentInvitations.id, pendingInvitations.map((inv) => inv.id)))
      for (const inv of pendingInvitations) {
        await tx
          .insert(teacherStudents)
          .values({ teacherUserId: inv.teacherUserId, studentUserId: userId })
          .onConflictDoNothing()
      }
    })
  }

  const [created] = await db.select().from(userProfiles).where(eq(userProfiles.userId, userId)).limit(1)
  if (!created) throw new Error("Failed to provision user profile")
  const tags = created.role === "student" ? await loadStudentTags(created.userId) : []
  return toAppUser(created, tags)
}

/** Checks whether an email is eligible to sign up: a bootstrapped teacher or an actively invited student. */
export async function isEmailAuthorized(email: string): Promise<boolean> {
  const normalized = email.toLowerCase()
  if (TEACHER_EMAILS.has(normalized)) return true
  const [invitation] = await db
    .select()
    .from(studentInvitations)
    .where(and(eq(studentInvitations.email, normalized), eq(studentInvitations.status, "pending")))
    .limit(1)
  return Boolean(invitation)
}
