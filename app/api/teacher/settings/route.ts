import { eq } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { userProfiles } from "@/lib/db/schema"
import { normalizeTeacherSettings } from "@/lib/exam-types"

export async function GET() {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  try {
    const [profile] = await db
      .select({ settings: userProfiles.settings })
      .from(userProfiles)
      .where(eq(userProfiles.userId, user.id))
      .limit(1)

    return Response.json({
      settings: normalizeTeacherSettings(profile?.settings),
    })
  } catch (error) {
    console.error("[api/teacher/settings GET]", error)
    return jsonError("Failed to load teacher settings.", 500)
  }
}

export async function PUT(request: Request) {
  const user = await getSessionUser()
  if (!user || user.role !== "teacher") {
    return jsonError("Teacher access required.", 403)
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  const nextSettings = normalizeTeacherSettings(body)

  try {
    await db
      .update(userProfiles)
      .set({
        settings: nextSettings,
        updatedAt: new Date(),
      })
      .where(eq(userProfiles.userId, user.id))

    return Response.json({ settings: nextSettings })
  } catch (error) {
    console.error("[api/teacher/settings PUT]", error)
    return jsonError("Failed to save teacher settings.", 500)
  }
}
