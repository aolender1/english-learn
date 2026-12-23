import { boolean, check, doublePrecision, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"

export const userProfiles = pgTable("user_profiles", {
  userId: uuid("user_id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name"),
  role: text("role").notNull(),
  status: text("status").notNull().default("active"),
  onboardingComplete: boolean("onboarding_complete").notNull().default(false),
  settings: jsonb("settings"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("user_profiles_role_check", sql`${table.role} in ('teacher', 'student')`),
  check("user_profiles_status_check", sql`${table.status} in ('active', 'paused')`),
])

export const teacherStudents = pgTable("teacher_students", {
  teacherUserId: uuid("teacher_user_id").notNull(),
  studentUserId: uuid("student_user_id").notNull(),
  tags: jsonb("tags").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("teacher_students_teacher_student_key").on(table.teacherUserId, table.studentUserId),
  index("idx_teacher_students_student").on(table.studentUserId),
  index("idx_teacher_students_teacher").on(table.teacherUserId),
])

export const studentInvitations = pgTable("student_invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  teacherUserId: uuid("teacher_user_id").notNull(),
  status: text("status").notNull().default("pending"),
  acceptedByUserId: uuid("accepted_by_user_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
}, (table) => [
  check("student_invitations_status_check", sql`${table.status} in ('pending', 'accepted', 'revoked')`),
  unique("student_invitations_email_teacher_user_id_key").on(table.email, table.teacherUserId),
  index("idx_student_invitations_teacher").on(table.teacherUserId),
])

export const topics = pgTable("topics", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull(),
  level: text("level").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  focus: text("focus"),
  theory: jsonb("theory"),
  enabled: boolean("enabled").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("topics_slug_level_key").on(table.slug, table.level),
  index("idx_topics_level").on(table.level),
])

export const mediaAssets = pgTable("media_assets", {
  id: uuid("id").primaryKey().defaultRandom(),
  conceptKey: text("concept_key").notNull().unique(),
  provider: text("provider").notNull(),
  mediaType: text("media_type").notNull(),
  externalId: text("external_id"),
  url: text("url").notNull(),
  previewUrl: text("preview_url"),
  mp4Url: text("mp4_url"),
  title: text("title"),
  altText: text("alt_text"),
  width: integer("width"),
  height: integer("height"),
  decisionScore: integer("decision_score"),
  decisionMeta: jsonb("decision_meta"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("media_assets_provider_check", sql`${table.provider} in ('klipy', 'noto_emoji', 'custom')`),
  index("idx_media_assets_provider").on(table.provider),
])

export const exercises = pgTable("exercises", {
  id: uuid("id").primaryKey().defaultRandom(),
  topicSlug: text("topic_slug").notNull(),
  level: text("level").notNull(),
  exerciseType: text("exercise_type").notNull().default("multiple_choice"),
  prompt: text("prompt").notNull(),
  options: jsonb("options").notNull().default(sql`'[]'::jsonb`),
  correctAnswerIndex: integer("correct_answer_index").notNull().default(0),
  expectedAnswer: text("expected_answer"),
  acceptableAnswers: jsonb("acceptable_answers"),
  hint: text("hint"),
  payload: jsonb("payload"),
  mediaAssetId: uuid("media_asset_id").references(() => mediaAssets.id, { onDelete: "set null" }),
  explanation: text("explanation").notNull(),
  word: text("word"),
  phonetic: text("phonetic"),
  spanishTranslation: text("spanish_translation"),
  tags: jsonb("tags").$type<string[]>().notNull().default(sql`'["general"]'::jsonb`),
  difficulty: text("difficulty").notNull().default("medium"),
  createdBy: text("created_by").notNull().default("system"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check(
    "exercises_exercise_type_check",
    sql`${table.exerciseType} in ('multiple_choice', 'open_response', 'flashcard', 'match_pairs', 'word_scramble', 'pronunciation', 'cambridge_reading', 'cambridge_listening', 'cambridge_speaking', 'cambridge_writing')`,
  ),
  index("idx_exercises_topic_level").on(table.topicSlug, table.level),
  index("idx_exercises_word").on(table.word),
  index("idx_exercises_type").on(table.exerciseType),
  index("idx_exercises_media_asset").on(table.mediaAssetId),
  index("idx_exercises_tags").using("gin", table.tags),
])

export const exerciseCache = pgTable("exercise_cache", {
  id: uuid("id").primaryKey().defaultRandom(),
  cacheKey: text("cache_key").notNull().unique(),
  level: text("level").notNull(),
  topicSlug: text("topic_slug").notNull(),
  word: text("word").notNull(),
  exercise: jsonb("exercise").notNull(),
  promptVersion: text("prompt_version").notNull(),
  model: text("model").notNull(),
  quality: text("quality").notNull().default("ok"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_exercise_cache_topic_level").on(table.topicSlug, table.level),
  index("idx_exercise_cache_word").on(table.word),
])

export const practiceRounds = pgTable("practice_rounds", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  topicSlug: text("topic_slug").notNull(),
  level: text("level").notNull(),
  status: text("status").notNull().default("active"),
  exerciseIds: jsonb("exercise_ids").notNull(),
  score: integer("score"),
  total: integer("total").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => [
  check("practice_rounds_status_check", sql`${table.status} in ('active', 'completed', 'abandoned')`),
  index("idx_practice_rounds_user").on(table.userId, table.startedAt),
])

export const practiceAttempts = pgTable("practice_attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  roundId: uuid("round_id").notNull(),
  exerciseId: uuid("exercise_id").notNull(),
  selectedAnswer: text("selected_answer").notNull(),
  correctAnswer: text("correct_answer").notNull(),
  isCorrect: boolean("is_correct").notNull(),
  evaluation: jsonb("evaluation"),
  responseTimeMs: integer("response_time_ms"),
  answeredAt: timestamp("answered_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("exercise_attempts_round_id_exercise_id_key").on(table.roundId, table.exerciseId),
  index("idx_exercise_attempts_user").on(table.userId, table.answeredAt),
])

export const speakingSessions = pgTable("speaking_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  level: text("level").notNull(),
  topicSlug: text("topic_slug").notNull(),
  missionTitle: text("mission_title").notNull(),
  missionGoal: text("mission_goal").notNull(),
  voiceName: text("voice_name").notNull().default("Aoede"),
  status: text("status").notNull().default("active"),
  durationSec: integer("duration_sec").notNull().default(0),
  turnCount: integer("turn_count").notNull().default(0),
  transcript: jsonb("transcript").notNull().default(sql`'[]'::jsonb`),
  checklist: jsonb("checklist").notNull().default(sql`'[]'::jsonb`),
  evaluation: jsonb("evaluation"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => [
  check("speaking_sessions_status_check", sql`${table.status} in ('active', 'completed', 'abandoned')`),
  index("idx_speaking_sessions_user").on(table.userId, table.startedAt),
  index("idx_speaking_sessions_topic").on(table.topicSlug, table.level),
])

export const uploadedAssets = pgTable("uploaded_assets", {
  id: uuid("id").primaryKey().defaultRandom(),
  uploadedBy: uuid("uploaded_by").notNull(),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  storageProvider: text("storage_provider").notNull().default("neon_db"),
  url: text("url").notNull(),
  dataBase64: text("data_base64"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("idx_uploaded_assets_uploader").on(table.uploadedBy, table.createdAt),
])

export const exams = pgTable("exams", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  teacherUserId: uuid("teacher_user_id").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  teacherNotes: text("teacher_notes"),
  blueprint: jsonb("blueprint").notNull().default(sql`'[]'::jsonb`),
  questions: jsonb("questions").notNull().default(sql`'[]'::jsonb`),
  totalPoints: doublePrecision("total_points").notNull().default(0),
  durationMinutes: integer("duration_minutes").notNull().default(45),
  opensAt: timestamp("opens_at", { withTimezone: true }),
  closesAt: timestamp("closes_at", { withTimezone: true }),
  passPercent: integer("pass_percent").notNull().default(60),
  promotionPercent: integer("promotion_percent").notNull().default(80),
  antiCheatConfig: jsonb("anti_cheat_config").notNull().default(sql`'{}'::jsonb`),
  status: text("status").notNull().default("draft"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("exams_status_check", sql`${table.status} in ('draft', 'published', 'closed')`),
  index("idx_exams_teacher").on(table.teacherUserId, table.createdAt),
])

export const examAssignments = pgTable("exam_assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  examId: uuid("exam_id").notNull().references(() => exams.id, { onDelete: "cascade" }),
  studentUserId: uuid("student_user_id").notNull(),
  assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("exam_assignments_exam_student_key").on(table.examId, table.studentUserId),
  index("idx_exam_assignments_student").on(table.studentUserId, table.assignedAt),
])

export const examSubmissions = pgTable("exam_submissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  examId: uuid("exam_id").notNull().references(() => exams.id, { onDelete: "cascade" }),
  studentUserId: uuid("student_user_id").notNull(),
  status: text("status").notNull().default("in_progress"),
  answers: jsonb("answers").notNull().default(sql`'{}'::jsonb`),
  earnedPoints: doublePrecision("earned_points").notNull().default(0),
  totalPoints: doublePrecision("total_points").notNull().default(0),
  percentage: integer("percentage").notNull().default(0),
  gradeStatus: text("grade_status").notNull().default("failed"),
  proctorEvents: jsonb("proctor_events").notNull().default(sql`'[]'::jsonb`),
  violationsCount: integer("violations_count").notNull().default(0),
  teacherFeedback: text("teacher_feedback"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  serverDeadlineAt: timestamp("server_deadline_at", { withTimezone: true }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
}, (table) => [
  check(
    "exam_submissions_status_check",
    sql`${table.status} in ('in_progress', 'submitted', 'auto_submitted', 'graded')`,
  ),
  unique("exam_submissions_exam_student_key").on(table.examId, table.studentUserId),
  index("idx_exam_submissions_student").on(table.studentUserId, table.startedAt),
])
