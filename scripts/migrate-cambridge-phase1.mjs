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
  console.log("Running idempotent migration for Cambridge Trainer Phase 1 (4 skills + uploaded_assets + teacher settings)...")

  await pool.query(`
    ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS settings jsonb;

    CREATE TABLE IF NOT EXISTS uploaded_assets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      uploaded_by uuid NOT NULL,
      file_name text NOT NULL,
      mime_type text NOT NULL,
      size_bytes integer NOT NULL,
      storage_provider text NOT NULL DEFAULT 'neon_db',
      url text NOT NULL,
      data_base64 text,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS idx_uploaded_assets_uploader ON uploaded_assets (uploaded_by, created_at);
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
            'pronunciation',
            'cambridge_reading',
            'cambridge_listening',
            'cambridge_speaking',
            'cambridge_writing'
          )
        );
    END $$;
  `)

  const counts = await pool.query(
    `SELECT exercise_type, count(*)::int AS total FROM exercises GROUP BY exercise_type ORDER BY exercise_type`,
  )
  const tables = await pool.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('uploaded_assets', 'exercises', 'user_profiles') ORDER BY table_name`,
  )

  console.log("Exercises breakdown:", counts.rows)
  console.log("Verified tables:", tables.rows.map((r) => r.table_name).join(", "))

  await pool.end()
}

main().catch((err) => {
  console.error("Migration failed:", err)
  process.exit(1)
})
