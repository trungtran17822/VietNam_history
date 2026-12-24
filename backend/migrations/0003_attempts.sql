-- The first answer each anonymous device gives to each question during a class session. The teacher's
-- dashboard reads the totals ("Nội dung lớp cần củng cố"); nothing here identifies a student.
-- No column may hold a name, email, IP address, user agent or free text. node_id is `<lessonId>:<questionId>`.

CREATE TABLE IF NOT EXISTS attempts (
  session_code TEXT NOT NULL REFERENCES sessions (code) ON DELETE CASCADE,
  client_id    TEXT NOT NULL,
  node_id      TEXT NOT NULL,
  correct      INTEGER NOT NULL,
  latency_ms   INTEGER NOT NULL,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (session_code, client_id, node_id)
);
