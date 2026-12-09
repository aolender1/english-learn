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
  console.log("Running idempotent migration for Phase 4 (exams, exam_assignments, exam_submissions)...")

  await pool.query(`
    CREATE TABLE IF NOT EXISTS exams (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code text NOT NULL UNIQUE,
      teacher_user_id uuid NOT NULL,
      title text NOT NULL,
      description text,
      teacher_notes text,
      blueprint jsonb NOT NULL DEFAULT '[]'::jsonb,
      questions jsonb NOT NULL DEFAULT '[]'::jsonb,
      total_points integer NOT NULL DEFAULT 0,
      duration_minutes integer NOT NULL DEFAULT 45,
      opens_at timestamptz,
      closes_at timestamptz,
      pass_percent integer NOT NULL DEFAULT 60,
      promotion_percent integer NOT NULL DEFAULT 80,
      anti_cheat_config jsonb NOT NULL DEFAULT '{}'::jsonb,
      status text NOT NULL DEFAULT 'draft',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT exams_status_check CHECK (status IN ('draft', 'published', 'closed'))
    );

    CREATE INDEX IF NOT EXISTS idx_exams_teacher ON exams (teacher_user_id, created_at);

    CREATE TABLE IF NOT EXISTS exam_assignments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      student_user_id uuid NOT NULL,
      assigned_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT exam_assignments_exam_student_key UNIQUE (exam_id, student_user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_exam_assignments_student ON exam_assignments (student_user_id, assigned_at);

    CREATE TABLE IF NOT EXISTS exam_submissions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      student_user_id uuid NOT NULL,
      status text NOT NULL DEFAULT 'in_progress',
      answers jsonb NOT NULL DEFAULT '{}'::jsonb,
      earned_points integer NOT NULL DEFAULT 0,
      total_points integer NOT NULL DEFAULT 0,
      percentage integer NOT NULL DEFAULT 0,
      grade_status text NOT NULL DEFAULT 'failed',
      proctor_events jsonb NOT NULL DEFAULT '[]'::jsonb,
      violations_count integer NOT NULL DEFAULT 0,
      teacher_feedback text,
      started_at timestamptz NOT NULL DEFAULT now(),
      server_deadline_at timestamptz,
      submitted_at timestamptz,
      CONSTRAINT exam_submissions_status_check CHECK (status IN ('in_progress', 'submitted', 'auto_submitted', 'graded')),
      CONSTRAINT exam_submissions_exam_student_key UNIQUE (exam_id, student_user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_exam_submissions_student ON exam_submissions (student_user_id, started_at);
  `)

  const tables = await pool.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN ('exams', 'exam_assignments', 'exam_submissions')
    ORDER BY table_name
  `)

  console.log("Verified exam tables:", tables.rows.map((r) => r.table_name).join(", "))
  await pool.end()
}

main().catch((err) => {
  console.error("Phase 4 migration failed:", err)
  process.exit(1)
})
