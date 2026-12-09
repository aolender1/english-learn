import { loadEnvFile } from "node:process"
import { Pool } from "pg"

loadEnvFile(".env.local")

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not configured in .env.local")
  process.exit(1)
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
})

async function main() {
  console.log("Running idempotent migration for decimal exam points (double precision)...")

  await pool.query(`
    ALTER TABLE exams
      ALTER COLUMN total_points TYPE double precision USING total_points::double precision;

    ALTER TABLE exam_submissions
      ALTER COLUMN earned_points TYPE double precision USING earned_points::double precision,
      ALTER COLUMN total_points TYPE double precision USING total_points::double precision;
  `)

  const cols = await pool.query(`
    SELECT table_name, column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (
        (table_name = 'exams' AND column_name = 'total_points')
        OR (table_name = 'exam_submissions' AND column_name IN ('earned_points', 'total_points'))
      )
    ORDER BY table_name, column_name
  `)

  console.log(
    "Verified decimal point columns:",
    cols.rows.map((r) => `${r.table_name}.${r.column_name}:${r.data_type}`).join(", "),
  )
  await pool.end()
}

main().catch((err) => {
  console.error("Decimal points migration failed:", err)
  process.exit(1)
})
