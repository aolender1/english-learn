import { eq } from "drizzle-orm"

import { getSessionUser, jsonError } from "@/lib/api-auth"
import { db } from "@/lib/db"
import { userProfiles } from "@/lib/db/schema"

export async function GET() {
  const user = await getSessionUser()
  return Response.json({ user })
}

export async function PATCH(request: Request) {
  const user = await getSessionUser()
  if (!user) return jsonError("Sign in required.", 401)

  let body: { name?: unknown }
  try {
    body = await request.json()
  } catch {
    return jsonError("Invalid JSON body.", 400)
  }

  if (typeof body.name !== "string") {
    return jsonError("Name is required.", 400)
  }

  const cleanedName = body.name.replace(/\s+/g, " ").trim().slice(0, 80)
  if (cleanedName.length < 2) {
    return jsonError("Ingresá tu nombre completo (mínimo 2 caracteres).", 400)
  }

  await db
    .update(userProfiles)
    .set({ name: cleanedName, updatedAt: new Date() })
    .where(eq(userProfiles.userId, user.id))

  return Response.json({
    ok: true,
    user: {
      ...user,
      name: cleanedName,
    },
  })
}
