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
  console.log("Running idempotent migration for interactive exercise formats (payload + exercise_type)...")

  await pool.query(`
    ALTER TABLE exercises ADD COLUMN IF NOT EXISTS payload jsonb;
    ALTER TABLE exercises ALTER COLUMN options SET DEFAULT '[]'::jsonb;
  `)

  await pool.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'exercises_exercise_type_check'
      ) THEN
        ALTER TABLE exercises DROP CONSTRAINT exercises_exercise_type_check;
      END IF;

      ALTER TABLE exercises
        ADD CONSTRAINT exercises_exercise_type_check
        CHECK (
          exercise_type in (
            'multiple_choice',
            'open_response',
            'flashcard',
            'match_pairs',
            'word_scramble',
            'pronunciation'
          )
        );
    END $$;
  `)

  const counts = await pool.query(
    `SELECT exercise_type, count(*)::int AS total FROM exercises GROUP BY exercise_type ORDER BY exercise_type`,
  )
  const exCols = await pool.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'exercises' ORDER BY ordinal_position`,
  )

  console.log("Exercises breakdown:", counts.rows)
  console.log("Exercises columns:", exCols.rows.map((r) => r.column_name).join(", "))

  await pool.end()
}

main().catch((err) => {
  console.error("Migration failed:", err)
  process.exit(1)
})
