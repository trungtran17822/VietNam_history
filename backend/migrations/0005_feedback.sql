-- Error reports and suggestions from the app's "Báo lỗi, góp ý" dialog. No name, email, IP address, user agent
-- or device id. `message` is free text and only teachers may send it (students pick a kind); the handler refuses
-- text that contains an email address or a phone number. `detail` is the technical line the dialog shows the
-- sender before it goes out (error message and screen). Rows are deleted after 180 days.

CREATE TABLE IF NOT EXISTS feedback (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  role       TEXT NOT NULL,
  kind       TEXT NOT NULL,
  lesson_id  TEXT,
  message    TEXT,
  detail     TEXT
);

CREATE INDEX IF NOT EXISTS idx_feedback_created_at ON feedback (created_at);
