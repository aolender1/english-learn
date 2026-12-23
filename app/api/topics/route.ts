import { asc, eq, sql } from "drizzle-orm"

import { db } from "@/lib/db"
import { exercises, topics } from "@/lib/db/schema"
import { topicsForLevel, type TopicDef } from "@/lib/topics"
import type { CefrLevel } from "@/lib/question-bank"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const level = searchParams.get("level") as CefrLevel | null

  if (!level) {
    return Response.json({ error: "Level parameter is required" }, { status: 400 })
  }

  try {
    const [dbTopics, countRows, tagResult] = await Promise.all([
      db
        .select()
        .from(topics)
        .where(eq(topics.level, level))
        .orderBy(asc(topics.sortOrder), asc(topics.createdAt)),
      db
        .select({
          topicSlug: exercises.topicSlug,
          count: sql<number>`count(*)::int`,
        })
        .from(exercises)
        .where(eq(exercises.level, level))
        .groupBy(exercises.topicSlug),
      db.execute(sql`
        SELECT topic_slug, tag, count(*)::int AS cnt
        FROM exercises, jsonb_array_elements_text(exercises.tags) AS tag
        WHERE level = ${level}
        GROUP BY topic_slug, tag
      `),
    ])

    const countMap = new Map(countRows.map((row) => [row.topicSlug, Number(row.count) || 0]))
    const tagCountsMap = new Map<string, Record<string, number>>()
    const rawTagRows = Array.isArray((tagResult as { rows?: unknown[] })?.rows)
      ? (tagResult as { rows: Array<{ topic_slug?: string; tag?: string; cnt?: number }> }).rows
      : []
    for (const r of rawTagRows) {
      const slug = typeof r.topic_slug === "string" ? r.topic_slug : ""
      const tag = typeof r.tag === "string" ? r.tag : ""
      const cnt = Number(r.cnt) || 0
      if (!slug || !tag || cnt <= 0) continue
      const current = tagCountsMap.get(slug) ?? {}
      current[tag] = (current[tag] ?? 0) + cnt
      tagCountsMap.set(slug, current)
    }

    if (dbTopics.length > 0) {
      return Response.json({
        topics: dbTopics
          .filter((t) => t.enabled)
          .map((t) => ({
            slug: t.slug,
            level: t.level as CefrLevel,
            title: t.title,
            description: t.description ?? "",
            focus: t.focus ?? "",
            theory: t.theory ?? null,
            exerciseCount: countMap.get(t.slug) ?? 0,
            tagCounts: tagCountsMap.get(t.slug) ?? {},
          })),
      })
    }

    const catalogTopics: TopicDef[] = topicsForLevel(level).map((t) => ({
      ...t,
      exerciseCount: countMap.get(t.slug) ?? 0,
      tagCounts: tagCountsMap.get(t.slug) ?? {},
    }))
    return Response.json({ topics: catalogTopics })
  } catch (error) {
    console.error("[api/topics] DB fetch failed, using fallback:", error)
  }

  // Fallback to static catalog
  const catalogTopics = topicsForLevel(level)
  return Response.json({
    topics: catalogTopics,
  })
}
