import { loadEnvFile } from "node:process"
import { Pool } from "pg"

loadEnvFile(".env.local")

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
})

async function main() {
  await pool.query(`
    ALTER TABLE teacher_students
      ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '[]'::jsonb;
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_teacher_students_teacher
      ON teacher_students (teacher_user_id);
  `)

  const check = await pool.query(`
    SELECT column_name, data_type, column_default
    FROM information_schema.columns
    WHERE table_name = 'teacher_students' AND column_name = 'tags';
  `)
  console.log("Migration check (teacher_students.tags):", check.rows)
  if (check.rows.length === 0) {
    throw new Error("Failed to verify teacher_students.tags column.")
  }
  await pool.end()
}

main().catch((err) => {
  console.error("Migration failed:", err)
  process.exit(1)
})
