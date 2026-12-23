import fs from "node:fs"
import path from "node:path"
import { loadEnvFile } from "node:process"
import pg from "pg"

const { Pool } = pg

const envPath = path.join(process.cwd(), ".env.local")
if (fs.existsSync(envPath)) {
  loadEnvFile(envPath)
}

if (!process.env.DATABASE_URL) {
  console.error("Missing DATABASE_URL")
  process.exit(1)
}

const BUSINESS_REGEX =
  /\b(invoice|invoices|warehouse|office|offices|meeting|meetings|supplier|suppliers|client|clients|factory|factories|manager|managers|company|companies|employee|employees|colleague|colleagues|salary|contract|spreadsheet|agenda|printer|photocopier|whiteboard|department|shipping|purchase order|bank details|break room|canteen|boss|deadline|presentation|slides|report|database|resume|visa|customer|customers|budget|discount|headquarters|branch|receptionist|conference|corporate|business card|sales|marketing|shipment|delivery|parcel|laptop|workplace|project|schedule|staff|director|assistant|intern|finance|accountant)\b/i

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL })
  const client = await pool.connect()

  try {
    await client.query("BEGIN")

    await client.query(
      `ALTER TABLE exercises ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '["general"]'::jsonb;`
    )
    await client.query(
      `CREATE INDEX IF NOT EXISTS idx_exercises_tags ON exercises USING GIN (tags);`
    )

    const { rows } = await client.query(
      `SELECT id, topic_slug, prompt, expected_answer, word, payload
       FROM exercises
       WHERE level = 'pre-a1-starters'`
    )

    const businessIds = []
    const kidsIds = []
    const topicStats = new Map()

    for (const row of rows) {
      const text = [
        row.prompt || "",
        row.expected_answer || "",
        row.word || "",
        row.payload ? JSON.stringify(row.payload) : "",
      ]
        .join(" ")
        .toLowerCase()

      const isBusiness = BUSINESS_REGEX.test(text)
      if (!topicStats.has(row.topic_slug)) {
        topicStats.set(row.topic_slug, { kids: 0, business: 0 })
      }
      const stat = topicStats.get(row.topic_slug)
      if (isBusiness) {
        businessIds.push(row.id)
        stat.business += 1
      } else {
        kidsIds.push(row.id)
        stat.kids += 1
      }
    }

    if (businessIds.length > 0) {
      await client.query(
        `UPDATE exercises SET tags = '["business"]'::jsonb WHERE id = ANY($1::uuid[])`,
        [businessIds]
      )
    }

    if (kidsIds.length > 0) {
      await client.query(
        `UPDATE exercises SET tags = '["kids"]'::jsonb WHERE id = ANY($1::uuid[])`,
        [kidsIds]
      )
    }

    await client.query("COMMIT")

    console.log(`\n=== Migration & Classification Summary (pre-a1-starters) ===`)
    console.log(`Total classified: ${rows.length}`)
    console.log(`  - kids: ${kidsIds.length} (${((kidsIds.length / Math.max(1, rows.length)) * 100).toFixed(1)}%)`)
    console.log(`  - business: ${businessIds.length} (${((businessIds.length / Math.max(1, rows.length)) * 100).toFixed(1)}%)`)
    console.log("\nBreakdown by topic:")
    for (const [slug, stat] of Array.from(topicStats.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
      console.log(`  - ${slug}: kids=${stat.kids}, business=${stat.business}`)
    }
  } catch (err) {
    await client.query("ROLLBACK")
    throw err
  } finally {
    client.release()
    await pool.end()
  }
}

main().catch((err) => {
  console.error("Migration failed:", err)
  process.exit(1)
})
