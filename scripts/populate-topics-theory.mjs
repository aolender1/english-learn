import { loadEnvFile } from "node:process"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { Pool } from "pg"

loadEnvFile(path.join(process.cwd(), ".env.local"))

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not configured in .env.local")
  process.exit(1)
}

const FORCE = process.argv.includes("--force")

const LEVEL_CODES = {
  "pre-a1-starters": "Pre A1",
  "a1-movers": "A1",
  "a2-flyers": "A2 Flyers",
  "a2-key": "A2",
  "b1-preliminary": "B1",
  "b1-plus": "B1+",
  "b2-first": "B2",
  "c1-advanced": "C1",
  "c2-proficiency": "C2",
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function main() {
  const geminiMod = await import(pathToFileURL(path.join(process.cwd(), "lib/gemini.ts")).href)
  const decMod = await import(pathToFileURL(path.join(process.cwd(), "lib/gemini-decisions.ts")).href)

  const pool = new Pool({ connectionString: process.env.DATABASE_URL })

  const res = await pool.query(
    FORCE
      ? `SELECT id, slug, level, title, description, focus FROM topics ORDER BY level, sort_order, created_at`
      : `SELECT id, slug, level, title, description, focus FROM topics WHERE theory IS NULL ORDER BY level, sort_order, created_at`,
  )
  const rows = res.rows
  console.log(`Found ${rows.length} topic(s) to populate (FORCE=${FORCE}).`)

  let okCount = 0
  let retriedCount = 0
  let failed = []

  // Rotate fast free-tier models (3.5 Flash-Lite + 3.1 Flash-Lite = combined 30 RPM / 1000 RPD)
  const concurrency = 2
  const minBatchIntervalMs = 4500

  for (let i = 0; i < rows.length; i += concurrency) {
    const batchStart = Date.now()
    const batch = rows.slice(i, i + concurrency)

    await Promise.all(
      batch.map(async (row, bIdx) => {
        const idx = i + bIdx
        const levelCode = LEVEL_CODES[row.level] ?? row.level
        const preferred =
          idx % 2 === 0
            ? ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash"]
            : ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3.8-flash"]

        const topicDef = {
          slug: row.slug,
          level: row.level,
          title: row.title,
          description: row.description ?? "",
          focus: row.focus ?? "",
        }

        try {
          let gen = await geminiMod.generateTopicTheory(topicDef, row.level, {
            preferredModels: preferred,
          })
          let qa = await decMod.auditTopicTheory(gen.theory, {
            level: row.level,
            levelCode,
            title: row.title,
            focus: row.focus ?? "",
          })

          if (!qa.passed) {
            retriedCount++
            console.warn(
              `  [retry QA] ${row.level}/${row.slug} (acc=${qa.accuracyProb.toFixed(2)}, lvl=${qa.levelProb.toFixed(2)}, lang=${qa.languageProb.toFixed(2)})`,
            )
            const retry = await geminiMod.generateTopicTheory(topicDef, row.level, {
              preferredModels: ["gemini-helium", "gemini-4-hydrogen", "gemini-3.5-flash-lite"],
            })
            const retryQa = await decMod.auditTopicTheory(retry.theory, {
              level: row.level,
              levelCode,
              title: row.title,
              focus: row.focus ?? "",
            })
            const score1 = qa.accuracyProb + qa.levelProb + qa.languageProb
            const score2 = retryQa.accuracyProb + retryQa.levelProb + retryQa.languageProb
            if (score2 >= score1) {
              gen = retry
              qa = retryQa
            }
            if (!retryQa.passed && !qa.passed) {
              console.warn(
                `  [QA still low] ${row.level}/${row.slug}: acc=${qa.accuracyProb.toFixed(2)}, lvl=${qa.levelProb.toFixed(2)}, lang=${qa.languageProb.toFixed(2)}`,
              )
            }
          }

          await pool.query(
            `UPDATE topics SET theory = $1::jsonb, updated_at = now() WHERE id = $2`,
            [JSON.stringify(gen.theory), row.id],
          )
          okCount++
        } catch (err) {
          // One extra backoff retry for transient 429/503
          try {
            await sleep(4000)
            const gen = await geminiMod.generateTopicTheory(topicDef, row.level, {
              preferredModels: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
            })
            await pool.query(
              `UPDATE topics SET theory = $1::jsonb, updated_at = now() WHERE id = $2`,
              [JSON.stringify(gen.theory), row.id],
            )
            okCount++
            retriedCount++
          } catch (err2) {
            failed.push({ level: row.level, slug: row.slug, error: String(err2?.message ?? err2) })
            console.error(`  [FAILED] ${row.level}/${row.slug}:`, err2?.message ?? err2)
          }
        }
      }),
    )

    const done = Math.min(rows.length, i + concurrency)
    if (done % 10 === 0 || done === rows.length) {
      console.log(`Progress: ${done}/${rows.length} (ok=${okCount}, retried=${retriedCount}, failed=${failed.length})`)
    }

    const elapsed = Date.now() - batchStart
    if (i + concurrency < rows.length && elapsed < minBatchIntervalMs) {
      await sleep(minBatchIntervalMs - elapsed)
    }
  }

  console.log("\n=== FINAL VERIFICATION ===")
  const stats = await pool.query(`
    SELECT
      count(*)::int AS total_topics,
      count(*) FILTER (WHERE theory IS NOT NULL)::int AS populated_theory,
      count(*) FILTER (WHERE theory IS NULL)::int AS null_theory,
      count(*) FILTER (WHERE theory::text ILIKE '%Ejemplo contextualizado%' OR theory::text ILIKE '%Practise %with everyday English%')::int AS placeholder_count
    FROM topics
  `)
  console.log("Stats:", stats.rows[0])

  const samples = await pool.query(`
    SELECT level, slug, title, theory->>'concept' AS concept, theory->'examples'->0 AS ex0
    FROM topics
    WHERE (level = 'pre-a1-starters' AND slug = 'present-simple-to-be')
       OR (level = 'a2-flyers' AND slug LIKE '%get%')
       OR (level = 'b2-first')
    ORDER BY level, sort_order
    LIMIT 4
  `)
  console.log("Samples:", JSON.stringify(samples.rows, null, 2))
  if (failed.length > 0) {
    console.log("Failed topics:", failed)
  }

  await pool.end()
}

main().catch((err) => {
  console.error("populate-topics-theory failed:", err)
  process.exit(1)
})
