# HTTP contract: class session API (`backend/`)

Base URL: `APP_CONFIG.apiBase` (e.g. `https://sv-class-api.<account>.workers.dev`). All paths start
with `/api`. JSON in and out (`Content-Type: application/json; charset=utf-8`) except the CSV export.

Common rules

- Request body ≤ 4096 bytes (a sent lesson: ≤ 512 KB), else `413`.
- Errors: `{ "error": "<code>", "message": "<Vietnamese text for the UI>" }`.
- Teacher-only endpoints need header `X-Teacher-Key: <32 hex>`; wrong or missing → `403 forbidden`.
- CORS: `Access-Control-Allow-Origin` echoes the request origin only if it is in `ALLOWED_ORIGINS`
  (comma-separated; `*` allowed in dev). Preflight `OPTIONS` → `204`.
- `Cache-Control: no-store` on every response.
- CORS allows request headers `Content-Type, X-Teacher-Key, X-Teacher-Code, If-None-Match` and exposes
  `Content-Disposition, ETag`.

| Error code | HTTP | Message |
|---|---|---|
| `bad_request` | 400 | Dữ liệu gửi lên không hợp lệ. |
| `forbidden` | 403 | Không có quyền xem phiên này. |
| `not_found` | 404 | Mã phiên không đúng hoặc đã hết hạn. |
| `closed` | 410 | Mã phiên không đúng hoặc đã hết hạn. |
| `full` | 409 | Phiên đã đủ số lượng. |
| `too_large` | 413 | Dữ liệu gửi lên quá lớn. |
| `server_error` | 500 | Máy chủ lớp học đang gặp sự cố. |
| `rate_limited` | 429 | Bạn thao tác quá nhanh. Chờ một lát rồi thử lại. |
| `no_lesson` | 404 | Lớp này dùng bài có sẵn trong ứng dụng. |
| `private_fields` | 400 | Bài gửi cho lớp không được kèm tên giáo viên, tên lớp hay ghi chú riêng. |
| `teacher_code` | 403 | Mã giáo viên không đúng hoặc đã đổi. |
| `contact_info` | 400 | Bỏ email và số điện thoại ra khỏi góp ý rồi gửi lại. Góp ý là ẩn danh. |

## GET /api/health

`200 { "ok": true }`; a deployed Worker adds `"build": "<commit>"` (`wrangler deploy --var BUILD:<commit>`), which the
smoke test waits for.

## GET /api/teacher/lock, POST /api/teacher/unlock — the teacher role lock

`GET /api/teacher/lock` → `200 { "locked": false }`. Locked when the Worker has the secret `TEACHER_CODES`
(comma-separated codes; spaces, hyphens and case do not matter).
`POST /api/teacher/unlock` with `{ "code": "K7M2-QXAB" }` → `200 { "ok": true }`, or `403 teacher_code`.
A code shorter than 8 characters never matches (and the role stays locked), so guessing is hopeless at the
general request budget. This keeps students out of the teacher screens; it is not account security.

## POST /api/sessions — open a class session (teacher)

Body `{ "lessonId": "ngoc-hoi-ha-hoi-1789" }`. While the role is locked, header `X-Teacher-Code` is required (`403 teacher_code`).

`201 { "code": "K7M2QX", "teacherKey": "9f…(32 hex)", "lessonId": "…", "expiresAt": 1762200000000 }`

## GET /api/sessions/:code — check a code before joining (anyone)

`200 { "code": "K7M2QX", "lessonId": "…", "expiresAt": 1762…, "open": true, "lessonSentAt": null }`; `404` if unknown.
Never returns answers or counts. `lessonSentAt` is `null` while the class uses the lesson built into the app, else
the time the teacher last sent their own version.

## PUT /api/sessions/:code/lesson — send the teacher's version of the lesson (teacher)

Body: the lesson JSON (schema v2, ≤ 512 KB). `200 { "ok": true, "lessonSentAt": 1762… }`; sending again replaces it.
Refused: another lesson's id or a broken shape (`400`), any of `teacher`, `class`, `privateNotes`, `sourceReview`,
`aiEditPrompt` with a value (`400 private_fields`), an expired session (`410`), more than 60 sends in 10 minutes from
one address (`429`). The client sends only lessons that pass the publishing gate and differ from the bundled one
(`frontend/src/lib/class-lesson.ts`).

## GET /api/sessions/:code/lesson — the sent lesson (anyone with the code)

`200` with the JSON exactly as sent; `404 no_lesson` if none; `410` once the session has expired. The client
validates it again (schema, sovereignty names) and drops every address outside the app except HTTPS source links.

## PUT /api/sessions/:code/answers/:clientId — submit or update an anonymous answer

Body (every field optional, at least one required):

```json
{ "choices": { "direction": "frontal_allout", "timing": "dawn_tet5" },
  "durationSec": 412,
  "ratings": { "interest": 5, "visualize": 4, "again": 5 } }
```

`200 { "ok": true }`. Merges with the existing answer for the same `clientId`.

`choices` keys are variable ids, or (lessons without a simulation) multiple-choice question ids, at most 10. The server only checks the id format, so the contract is unchanged; `choices` is replaced as a whole, so the client always sends its full answer map. The summary's `distribution` is then keyed by question id.
`404/410` if the session is unknown/expired; `409 full` if this is a new `clientId` and 60 answers exist.
The cap is checked in the same statement as the insert, so a burst of new devices never exceeds it.

## GET /api/sessions/:code/summary — class distribution (teacher)

```json
{ "code": "K7M2QX", "lessonId": "…", "expiresAt": 1762…, "open": true,
  "count": 23,
  "distribution": { "direction": { "flanking_multidirectional": 12, "frontal_allout": 8, "siege_starvation": 3 } },
  "ratings": { "interest": { "n": 10, "avg": 4.3 }, "visualize": { "n": 9, "avg": 3.9 }, "again": { "n": 10, "avg": 4.6 } },
  "updatedAt": 1762… }
```

Response header `ETag: "v<version>-<open 1|0>"`. A request with a matching `If-None-Match` gets
`304` with no body (the teacher key is still required). The version changes on every answer write,
so a 304 means nothing changed; the client keeps showing its last summary.

## POST /api/sessions/:code/attempts/:clientId — first answers to review questions (anyone in the session)

Body: 1 to 20 items, each with exactly these three keys (any other key, such as a name, is refused with `400`):

```json
{ "attempts": [ { "nodeId": "bai-1-lien-xo:q1", "correct": false, "latencyMs": 8400 } ] }
```

- `nodeId` is `<lessonId>:<questionId>` (`^[a-z0-9-]{1,64}:[A-Za-z0-9_-]{1,64}$`), `correct` a boolean,
  `latencyMs` an integer ≥ 0 (clamped to 600000).
- Only the first answer of a device to a question is kept (`INSERT OR IGNORE`, primary key
  `(session_code, client_id, node_id)`); later answers are ignored, so a student retrying a question
  does not hide that the class got it wrong.
- `200 { "ok": true, "stored": <rows added> }`. Past a cap (60 devices per session, 400 answers per
  device) the answer is still `200` with `stored: 0`, so the client never retries and learns nothing
  about the other devices. `404/410` if the session is unknown/expired.
- Stored: session code, the device's random `clientId`, question id, right/wrong, latency, time. No
  name, IP or free text (migration `0003_attempts.sql`).

## GET /api/sessions/:code/weakness — questions the class gets wrong (teacher)

```json
{ "code": "K7M2QX", "lessonId": "bai-1-lien-xo", "devices": 3, "attempts": 7,
  "nodes": [ { "nodeId": "bai-1-lien-xo:q1", "attempts": 3, "wrong": 2, "avgLatencyMs": 7300, "errorRate": 66.7 } ] }
```

At most 50 nodes, sorted by `errorRate` (percent, one decimal), then more wrong answers, then the
slower average, then `nodeId`. Readable after the session closes, until it is deleted or purged.
The teacher card (`TeacherWeaknessCard`) merges the reports of the teacher's recent sessions and
shows questions with at least 3 answers and at least one wrong.

## GET /api/sessions/:code/export.csv — anonymous trial data (teacher)

`200 text/csv; charset=utf-8`, UTF-8 BOM, `Content-Disposition: attachment; filename="phien-K7M2QX.csv"`.
Columns: `session_code, lesson_id, anonymous_id, <one column per variable id, sorted>, duration_sec,
rating_interest, rating_visualize, rating_again, updated_at_iso`. `anonymous_id` is `A01, A02…` in
first-seen order (the stored `clientId` is not exported). Cells are CSV-escaped; a cell starting with
`= + - @` is prefixed with `'` (spreadsheet formula injection).

## DELETE /api/sessions/:code — delete session, answers and review attempts (teacher)

`204`.

## Scheduled (cron `0 3 * * *`)

Deletes the sent lessons of expired sessions; sessions with `created_at < now − 180 days`, their answers and their
review attempts; and feedback older than 180 days.

## POST /api/feedback — "Báo lỗi, góp ý" (anyone)

```json
{ "role": "teacher", "kind": "wrong_fact", "lessonId": "bai-1-lien-xo", "message": "Đoạn 2 ghi sai năm.", "detail": "/lesson/bai-1-lien-xo" }
```

- `role`: `teacher` or `student`. `kind`: `wrong_fact`, `typo`, `media`, `confusing`, `broken`, `idea`, `other`.
- `message` (≤ 500 characters) only from a teacher: students pick a kind and never type. `detail` (≤ 400) is the
  technical line shown to the sender before sending. Either one with an email address or a phone number → `400 contact_info`.
- Any other key → `400`. `201 { "ok": true }`. At most 120 in 10 minutes per address. There is no endpoint that reads
  feedback: the deployer runs `npm run feedback`.
