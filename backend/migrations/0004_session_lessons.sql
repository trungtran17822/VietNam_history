-- The teacher's own version of a lesson, sent with the class code so every student opens the same one.
-- One row per session at most, deleted by the daily cron once the session has expired.
-- `body` is lesson content only: the handler refuses a lesson that still carries the teacher's name, the class
-- name or the private notes. sessions.lesson_sent_at is NULL while the class uses the lesson built into the app.

ALTER TABLE sessions ADD COLUMN lesson_sent_at INTEGER;

CREATE TABLE IF NOT EXISTS session_lessons (
  session_code TEXT PRIMARY KEY REFERENCES sessions (code) ON DELETE CASCADE,
  body         TEXT NOT NULL,
  updated_at   INTEGER NOT NULL
);
