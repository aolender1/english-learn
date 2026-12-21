import { loadEnvFile } from "node:process"
import { Pool } from "pg"

loadEnvFile(".env.local")

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
})

async function main() {
  // 1. Remove any duplicate (teacher_user_id, student_user_id) rows, keeping row with tags or earliest created_at
  const dedupeRes = await pool.query(`
    DELETE FROM teacher_students a
    USING (
      SELECT ctid,
             row_number() OVER (
               PARTITION BY teacher_user_id, student_user_id
               ORDER BY (CASE WHEN jsonb_array_length(COALESCE(tags, '[]'::jsonb)) > 0 THEN 0 ELSE 1 END),
                        created_at ASC,
                        ctid ASC
             ) AS rn
      FROM teacher_students
    ) b
    WHERE a.ctid = b.ctid AND b.rn > 1;
  `)
  console.log("Removed duplicate teacher_students rows:", dedupeRes.rowCount ?? 0)

  // 2. Add unique constraint on (teacher_user_id, student_user_id) if missing
  await pool.query(`
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'teacher_students_teacher_student_key'
      ) THEN
        ALTER TABLE teacher_students
          ADD CONSTRAINT teacher_students_teacher_student_key
          UNIQUE (teacher_user_id, student_user_id);
      END IF;
    END $$;
  `)

  // 3. Reconcile all pending invitations whose email already belongs to an existing student
  const pendingMatches = await pool.query(`
    SELECT si.id, si.teacher_user_id, si.email, up.user_id AS student_user_id
    FROM student_invitations si
    JOIN user_profiles up
      ON lower(up.email) = lower(si.email)
     AND up.role = 'student'
    WHERE si.status = 'pending';
  `)

  console.log("Pending invitations matching existing students:", pendingMatches.rows)

  for (const row of pendingMatches.rows) {
    await pool.query(
      `INSERT INTO teacher_students (teacher_user_id, student_user_id)
       VALUES ($1, $2)
       ON CONFLICT (teacher_user_id, student_user_id) DO NOTHING`,
      [row.teacher_user_id, row.student_user_id],
    )
    await pool.query(
      `UPDATE student_invitations
       SET status = 'accepted',
           accepted_by_user_id = $1,
           accepted_at = NOW()
       WHERE id = $2`,
      [row.student_user_id, row.id],
    )
  }

  // 4. Verify laritachristie@gmail.com state
  const laritaInv = await pool.query(`
    SELECT id, teacher_user_id, email, status, accepted_by_user_id, accepted_at
    FROM student_invitations
    WHERE lower(email) = 'laritachristie@gmail.com'
    ORDER BY created_at ASC
  `)
  const laritaLinks = await pool.query(`
    SELECT ts.teacher_user_id, t.email AS teacher_email, ts.student_user_id, ts.tags
    FROM teacher_students ts
    LEFT JOIN user_profiles t ON t.user_id = ts.teacher_user_id
    JOIN user_profiles s ON s.user_id = ts.student_user_id
    WHERE lower(s.email) = 'laritachristie@gmail.com'
  `)

  console.log("laritachristie invitations:", laritaInv.rows)
  console.log("laritachristie teacher links:", laritaLinks.rows)

  await pool.end()
}

main().catch((err) => {
  console.error("Migration failed:", err)
  process.exit(1)
})
