# Spec: Interactive 3D History Lesson Simulation (Ngọc Hồi - Hạ Hồi demo)

| | |
|---|---|
| Status | Draft 2, 2026-11-01. Timeline cut from 17 weeks to **12 weeks (maximum 15)**. A Vietnamese version is in [SPEC.vi.md](SPEC.vi.md) |
| Sources | PRD `docs/prd/PRD và lộ trình demo Mô phỏng lịch sử 3D.docx` (timeline updated on 2026-11-01 to match §11 of this spec), and the prototype code in `frontend/` as of commit `cba3e58` |
| Product name | Not decided (PRD open question) |
| UI language | Vietnamese. Everything a student or teacher sees is Vietnamese; this spec quotes UI strings verbatim. |

How to read this: sections 1-6 say **what the product must do**. Section 7 says **what exists today** against each requirement, checked in the code. Sections 8-10 are the as-built technical contract. Section 11 is the schedule (12 weeks, maximum 15). Section 12 lists **places where the PRD, the README and the code disagree**; read it before planning work.

---

## 1. Problem and purpose

Students find history dull because it is text and lecture, and a battle is hard to picture. The PM also believes weak history teaching erodes young people's patriotism. **Both are the PM's hypotheses, not findings**; only the first is tested by the class trial (PRD Part 2, §2).

The product turns a textbook history lesson into a 3D simulation grounded in textbooks and state-recognised sources. At the end, a historical figure (for the pilot: Emperor Quang Trung) asks the students what they would do differently, simulates their alternative, compares the numbers with what the ancestors did, and explains the difference. The aim is to widen students' thinking, **not to grade them right or wrong**.

Whether a similar product exists abroad but not in Vietnam is the PM's assessment and is unverified.

## 2. Goals and non-goals (demo)

**Goals** (each is a hypothesis the demo must produce evidence for):

| # | Goal | Measured by (thresholds are set in plan step 1, before building) |
|---|---|---|
| G1 | Students are more interested than in a normal lesson | Short survey vs. a normal class |
| G2 | Students picture and remember the battle better | Short pre- and post-test |
| G3 | The "character asks, student tries another way, compare numbers" loop widens thinking | Count of students who pick and explain a non-original option; interviews |
| G4 | Content is faithful to the sources | Expert review; error/fabrication rate on the character test set |
| G5 | Teachers want to reuse it | Teacher interviews |

**Non-goals** (explicitly out of the demo):

- Selling, or covering the whole textbook.
- Free-text student ideas turned into simulations by AI (later phase, once the basic version is stable).
- VR, a native phone app, real user accounts, payments.
- Any claim that simulated numbers are historical fact.

## 3. Users

| User | Needs | Note |
|---|---|---|
| Student | Understand the lesson, enjoy it, give their own view without fear of being wrong | Level (THCS or THPT) is undecided |
| History teacher | Project it in class, fits one period, follows the textbook | Decides whether it is used |
| History expert / advisor | Make sure content and assumptions do not teach wrong history | Approves; not an end user |
| School | Trustworthy, easy to deploy on existing devices | Potential buyer, unidentified |

**User stories (P0)**

- As a teacher, I want to play, pause, rewind and change the camera on the original battle so that I can stop on any moment and explain it.
- As a student, I want to open the source behind each narration note so that I know where the information comes from.
- As a student, I want to choose a different tactic from a short list so that I can see what would have happened without typing anything.
- As a student, I want the comparison to say clearly that it is a simulation, and to show its assumptions, so that I do not mistake it for history.
- As a student, I want the Emperor to respond encouragingly, never calling me wrong, so that I keep wanting to try again.

## 4. Scope of the demo

**In scope:** one lesson (Ngọc Hồi - Hạ Hồi); 3D simulation of the original course from an approved data set; the Emperor asks 1-2 end-of-lesson questions; 3-5 student-changeable variables chosen from a fixed list; a comparison screen (original vs. new) with a "this is a simulation" notice and the assumption list; runs in a web browser on computer and phone.

**Out of scope:** other lessons; free-text input; VR; native apps; accounts; payments.

## 5. Lesson flow

The PRD describes a 15-20 minute session; the prototype wraps it in a 45-minute lesson plan (§12, item 7).

PRD flow:

1. Teacher opens the lesson and projects the original 3D simulation with narration and sourced notes.
2. Teacher can pause, rewind, change camera.
3. The Emperor appears and asks about the content just covered.
4. The Emperor asks: "if you were us, what would you do differently?" A student (or the class) picks one option per variable.
5. The system simulates the student's plan in 3D.
6. The comparison screen shows original vs. new numbers, a notice that this is a simulation, and the assumptions.
7. The Emperor explains the difference and the real conditions of the time, invites further questions, and **never criticises or declares the student wrong**.

Prototype stages (as built, `frontend/README.md`): Khởi động 5' → Khám phá 3D gốc 10' → Câu hỏi của vua 8' → Thử cách khác 7' → So sánh 8' → Giải thích & Củng cố 7' = 45'.

## 6. Requirements

P0 = required in the demo. P1 = should have if time allows. Acceptance criteria are the PRD's, tightened where the PRD was ambiguous.

| ID | Requirement | Pri | Acceptance criteria |
|---|---|---|---|
| F1 | 3D simulation of the original Ngọc Hồi - Hạ Hồi course | P0 | Course, timestamps and forces match the approved data set; the history advisor signs off |
| F2 | Playback: play, pause, rewind/seek, change camera | P0 | Teacher can stop at any moment |
| F3 | Narration and notes alongside, with sources | P0 | Every key event has a note; clicking shows its source |
| F4 | The Emperor asks 1-2 end-of-lesson questions | P0 | 1-2 questions tied to the lesson |
| F5 | Student picks alternatives from a list of variables | P0 | 3-5 variables, each with ≥2 historically grounded options |
| F6 | Simulation engine runs the student's plan | P0 | Same input always gives the same numbers; every assumption can be viewed |
| F7 | Comparison screen, original vs. new | P0 | Shows the numbers, the notice "this is a simulation" and the assumption list, and the notice cannot be missed on this screen |
| F8 | The Emperor explains the difference, encouragingly | P0 | States context and real conditions; gives no absolute right/wrong verdict |
| F9 | Free Q&A with the character, answers only from the approved data | P1 | Says "tài liệu không ghi lại" when the data has nothing; meets the test-set threshold. **Cut from the demo if not passing at T7.** |
| F10 | Teacher mode: project to class, see the class's choice distribution | P1 | Teacher sees the distribution of student choices in the session |
| F11 | Anonymous trial data: choices, time used, survey results | P1 | Export for the step 9 report; no personal data. Fallback: paper forms |

**Non-functional requirements**

| Area | Requirement |
|---|---|
| Content correctness | Every displayed fact has a source. Content not approved by an expert must not reach students; until then the UI labels it "Nội dung minh họa, chưa được chuyên gia duyệt" and **that label must be kept** |
| Explainability | Every comparison number traces back to engine assumptions and parameters |
| Performance | Runs in a browser on low-end school machines and phones. Concrete thresholds are **not yet set**; set them after testing on real devices (plan checkpoint T5) |
| Language | UI and character in Vietnamese; text normalised to NFC |
| Privacy | Students are minors: collect anonymous data only, no personal information; consent forms from school and parents before the trial |
| Reuse | Engine, asset set and character system are separate from per-lesson content |

## 7. Current status against the requirements (verified 2026-11-03; frontend rebuilt as v2 on 2026-11-07, same behaviour)

Status key: **Built** = works in the prototype; **Partial**; **Not built**. "Built" never means "approved": all lesson content is illustrative and unreviewed.

| ID | Status | Evidence and caveats |
|---|---|---|
| F1 | Built (illustrative) | Silk-map 2.5D scene, 4 camera presets, 4 timeline chapters ([silk-map.ts](../../frontend/src/scene/silk-map.ts), [ngoc-hoi-ha-hoi-1789.json](../../frontend/src/content/lessons/ngoc-hoi-ha-hoi-1789.json)). Not expert-confirmed, so the acceptance criterion is **not met** |
| F2 | Built | Play/pause toggle, rewind, timeline slider and camera presets in the lesson page and in the 6-stage screens ([Player.tsx](../../frontend/src/components/Player.tsx)) |
| F3 | Built (unverified sources) | Each chapter has narration, caption, time label and a "Xem nguồn" button ([LessonPage.tsx](../../frontend/src/components/LessonPage.tsx)). Sources are inline `{book, chapter, quote, note}` strings (e.g. *Hoàng Lê nhất thống chí*, *Đại Nam chính biên liệt truyện*); nothing in the repo checks them against a catalogue (see §12 item 1) |
| F4 | Built | `question.character` speech plus question `q-3` flagged `isEmperorQuestion` |
| F5 | Built | 4 variables × 4 options = 256 combinations (§9.2; the pilot lesson has a 4th option per variable and per multiple-choice question, `revision` 2). Options exceed the PRD's minimum of 2; their historical grounding is unreviewed |
| F6 | Built, verified | All 256 combinations run twice through `calculate` give identical output (Vitest, [domain.test.ts](../../frontend/src/lib/domain.test.ts)). The engine has no randomness. Visual jitter of units in the scene uses `Math.random` ([silk-map.ts](../../frontend/src/scene/silk-map.ts)); it does not change any number |
| F7 | Built | Notice "ĐÂY LÀ MÔ PHỎNG DỰA TRÊN Ý KIẾN CỦA HỌC SINH VÀ SỰ KIỆN THỰC TẾ, KHÔNG PHẢI SỰ THẬT LỊCH SỬ." shown first on the comparison screen (`SIMULATION_NOTICE` in [ui.tsx](../../frontend/src/components/ui.tsx), used by [StageLoop.tsx](../../frontend/src/components/StageLoop.tsx); `scripts/check.sh` fails if it disappears); under it the line "* Chỉ số là giả định sư phạm minh hoạ, không phải kết luận của sách giáo khoa." (`SIMULATION_NOTICE_NOTE`, also checked); assumptions rendered from `appliedAssumptions` |
| F8 | Built | `generateExplanation` picks the scripted `variableFeedbacks[variable][option]` text plus an intro and an encouraging conclusion ([engine.ts](../../frontend/src/lib/engine.ts), [StageLoop.tsx](../../frontend/src/components/StageLoop.tsx)). Scripted, no LLM |
| F9 | **Not built** | No LLM, no server, by design of the prototype |
| F10 | Built (minimal) | Class session on stage 3: the teacher opens a 6-character code, students join on their own devices, the teacher sees answer count and per-option bars (polling every 4 s). Backend: Cloudflare Worker + D1 in `backend/`; frontend: [class-session.ts](../../frontend/src/lib/class-session.ts), [ClassPanel.tsx](../../frontend/src/components/ClassPanel.tsx). Spec: `specs/001-classroom-sim-demo/` |
| F11 | Built (minimal) | Per device in a class session: choices, time used and an optional 3-question survey (1-5) on stage 6. The teacher downloads a CSV with anonymous ids (A01…) and no identity columns, and can delete the session. Sessions expire after 12 h; data is purged after 180 days. Paper forms stay the fallback |

**Classroom extras on top of the PRD** (post-S5, ported from the v1 feedback round): (1) **Word / PDF export** in the editor ([docx-export.ts](../../frontend/src/lib/docx-export.ts): a hand-built OOXML package in a store-only ZIP, and a print page for "Save as PDF"; both carry the label "Nội dung minh họa, chưa được chuyên gia duyệt" and export the unsaved draft); (2) **opinion summary**: a lesson without a simulation (a blank lesson, or a timeline-mode lesson: Bài 1, 2, 3; rule `usesOpinionSummary` in [lesson-schema.ts](../../frontend/src/lib/lesson-schema.ts)) asks its multiple-choice questions in stage 3 ([QuizQuestions.tsx](../../frontend/src/components/QuizQuestions.tsx)) and opens stage 5 as "Tổng kết ý kiến" ([OpinionSummary.tsx](../../frontend/src/components/OpinionSummary.tsx)) instead of a comparison; stages 4 and 6 stay closed. A student sees their own picks (`saveQuizAnswer` / `getQuizAnswers` in [storage.ts](../../frontend/src/lib/storage.ts), no names); when joined to a class session the picks are also sent anonymously as `choices` keyed by question id (`quizChoicesPayload`, at most 10) and the teacher's screen shows the class counts from `/summary`. The teacher's student-preview records nothing; (3) **label popover**: a scene label with an optional `info` text is clickable and opens a small card (Esc, × or a press outside closes it), editable per label in the editor; (4) the scene compiles its shaders once at start so the first Play does not stall; (5) **motion pass**: page changes run as view transitions (header and login curtain hold, content fades and rises; changes into or out of `#/atlas` swap at once, since capturing the relief map takes seconds without GPU raster, and on low graphics no page change animates: `pageTransitionTypes` in [route-transition.ts](../../frontend/src/lib/route-transition.ts)), a loading bar appears for route loads over 150 ms, stages of the 6-stage loop ease in, menus, modals and the class toast animate in, and controls give press feedback; all of it collapses under reduced motion (DESIGN.md "Motion").

**Ten bundled lessons.** Six run the 6 stages in full (v2 session S2, below). Four more are Trung's SGK lessons (v2 session S5, ported from `origin/Process`): Bài 1 Nước Nga và Liên Xô, Bài 2 Châu Âu và nước Mỹ, Bài 3 Châu Á (timeline mode, no 3D table) and Bài 4 Chiến tranh thế giới thứ hai (3D table with a schematic Stalingrad scene). They keep 1 variable × 2 options in the data (not played for Bài 1-3, see opinion summary above), review flags for the teacher and no atlas links; their text is audited against the textbook extracts in `history_data/` (`scripts/check-lesson-grounding.mjs`, part of `npm run check`). Details: `specs/002-v2-tanstack-atlas/notes/s5-trung-sgk.md`.

**The six full lessons run the 6 stages** (v2 session S2): Ngọc Hồi (4 chapters, 4 variables), Rạch Gầm – Xoài Mút 1785 (5, 3), Chi Lăng – Xương Giang 1427 (6, 4), Kháng chiến chống Mông – Nguyên 1285 – 1288 (6, 3), Điện Biên Phủ 1954 (5, 4) and Chiến dịch Hồ Chí Minh 1975 (5, 3). The two new lessons quote the SGK *Lịch sử và Địa lí 9 – Chân trời sáng tạo* (Bài 16, Bài 18) with page numbers; the three older ones were rewritten from *Việt Nam sử lược* (Wikisource). One chapter (Rạch Gầm, troop layout) has no verbatim quote yet and says so. A Vitest check holds every lesson to the contract (schema, ≥ 4 sourced chapters, outcomes, every combination in range, no grading words); an E2E plays Điện Biên Phủ through all stages on desktop and phone. A teacher can still add variables to any lesson in the editor tab "Biến số & hệ số" (§8).

## 8. Architecture (as built)

Two folders. `frontend/`: single-page app built with Vite (React 19, TypeScript strict, TanStack Router with hash history, TanStack Query for the class API only, Tailwind v4, zod, three.js from npm) into `frontend/dist`, deployed as static files to Vercel ([vercel.json](../../vercel.json)). `backend/`: a small Cloudflare Worker + D1 (SQLite) API used only by the class session (F10/F11); the lesson runs fully without it. Full design: [docs/architecture/SYSTEM_DESIGN.md](../architecture/SYSTEM_DESIGN.md); SRS: [docs/srs/SRS.md](../srs/SRS.md); design system: [DESIGN.md](../../DESIGN.md) (including the decor: a Đông Sơn drum debossed into every page, on the login's lacquer panel and in the 0 of the 404 page, in `frontend/public/assets/decor/`).

```
frontend/
  index.html          Vite entry
  src/routes/         one file per route (TanStack Router); routeTree.gen.ts is generated
  src/components/     screens: lesson page, 6-stage loop, editor + variables form, player, class panel
  src/lib/            UI-free domain modules with Vitest tests
  src/content/lessons one JSON per lesson, loaded lazily
  src/scene/          silk-map.ts (the only three.js import, lazy chunk), artwork.ts, sprites/
  src/styles.css      Tailwind theme tokens and component classes
  public/             local woff2 fonts (Lora, Be Vietnam Pro, Source Serif 4), logo
  data/sources.json   source catalogue (not loaded by code)
```

| Module | Responsibility |
|---|---|
| `lib/lesson-schema.ts` | zod schema of a lesson; used by the build check and by every save in the editor |
| `lib/storage.ts` | Lessons in `localStorage` (seeded from the bundled JSON, one-time v1 migration, `revision` updates), student visibility rule, one saved student run per lesson |
| `lib/engine.ts` | `calculate`, explanation |
| `lib/text.ts` | NFC normalisation at the input and import boundaries |
| `lib/auth.ts` | **Client-side demo login only** (`sessionStorage`); `admin` / `123` for both teacher and student. It is not security |
| `lib/audio.ts` | Procedural Web Audio battle sound |
| `lib/class-session.ts` | Class session API client: open/join/submit/summary/CSV/delete, teacher key and student id in `localStorage`; API origin per environment (`localhost` → `:8787`; deployed → `DEPLOYED_API_BASE` or `VITE_API_BASE`, empty turns class features off) |
| `scene/silk-map.ts` | `SilkMapScene`: three.js silk-map renderer driven by `simulation.scene`; `InstancedMesh` sprites; 4 camera presets; HTML overlays for terrain labels (never text in canvas/geometry); PNGs in `src/scene/sprites/` override procedural sprites |
| `lib/docx-export.ts` | Lesson → Word (.docx, hand-built OOXML in a store-only ZIP) and a print page for PDF; dependency-free, unit-tested |
| `components/OpinionSummary.tsx`, `components/QuizQuestions.tsx` | Stage 5 of a lesson without a simulation: the student's own answers, and for the teacher the class counts from the class session; `QuizQuestions` is the question list used on the lesson page and in stage 3 |
| `components/StageLoop.tsx` | 6-stage loop |
| `components/Editor.tsx`, `VariablesEditor.tsx` | Teacher editor with undo/redo; tab "Biến số & hệ số" edits baseline, character, variables and options (exactly one original, 3 coefficients, assumptions, stage-6 feedback) with a live try-out |
| `components/ClassPanel.tsx` | Stage 3 teacher panel / student join card and stage 6 survey |

**Routes** (hash history): `#/` (login, `?role=student` preselects the role), `#/teacher`, `#/student`, `#/lesson/<id>`, `#/lesson/<id>/edit`, `#/lesson/<id>/preview`, `#/lesson/<id>/interactive` (6-stage loop, both roles, `?step=n`), `#/atlas?place=&kind=&q=` (Atlas Việt Nam, §15; linked from the header nav and both dashboards), `#/fonttest` (Vietnamese glyph check, no login); anything else is the 404 page.

**Scene lifecycle rule:** each surface (editor preview, lesson page, original/custom stage) mounts one `SilkMapScene` through `SceneView`/`Player`, which call `destroy()` on unmount so renderers do not accumulate.

**Persistence**

| Key | Content |
|---|---|
| `history_sim_lessons_db_v2` | All lessons. Seeded from the bundled JSON; a bundled lesson with a higher `revision` replaces the stored content but keeps the teacher's plan fields (date, class, status) |
| `history_sim_student_runs` | `{ [lessonId]: {choices, results…, timestamp} }`, last run only |

**Student visibility rule** ([storage.ts](../../frontend/src/lib/storage.ts)): students see a lesson only if `status === 'Đã dạy'` **and** `date <= today`. Statuses: `'Nháp' | 'Đã lên lịch' | 'Đã dạy'` (the UI shows `Đã dạy` as "Đã phát hành").

## 9. Data and simulation contract

### 9.1 Lesson object (one file in `frontend/src/content/lessons/`, validated by [lesson-schema.ts](../../frontend/src/lib/lesson-schema.ts))

| Field group | Fields |
|---|---|
| Identity and plan | `id`, `title`, `subtitle`, `commander`, `opponent`, `year`, `teacher`, `class`, `date`, `subject`, `grade`, `period`, `objectives`, `focusQuestion`, `status`, `isPilot` |
| Labels | `disclaimer` ("Nội dung minh họa, chưa được chuyên gia duyệt"), `simulationDisclaimer`, `introSummary` |
| Chapters | `sections[]`: `id`, `title`, `narration`, `caption`, `timelineRange` (0-1), `timeLabel`, `source {book, chapter, quote, note}` |
| Questions | `questions[]`: `id`, `text`, `type` (`multiple_choice` or `open_discussion`), `sectionId`, `isEmperorQuestion`, `isExplanationReleased`, `options[] {id, text, isCorrect, explanation}` or `guide` |
| Teacher-only | `privateNotes` (hidden in student mode) |
| Baseline | `baseline {durationHours, casualties, positionScore, ratingText, minDurationHours?, minCasualties?}` |
| Versioning | `schemaVersion`, `revision` (bump it when a bundled lesson changes so stored copies update) |
| Exploration mode | `explorationMode?`: absent or ending in `_3d` = 3D sand table; any other value (`ussr_charts`, `depression_charts`, `asia_map`, ...) = timeline mode (stepped timeline player, no three.js, `simulation` and `factions` optional). `isTimelineMode(lesson)` in `lesson-schema.ts` |
| Timeline lessons | `timeline?[{year, event}]` (steps of the timeline player; without it the sections are the steps), `sourceCitation?`, `reviewFlags?[]` (shown verbatim to the teacher in the editor), `comparisonMetrics?[{id?, label, unit?, origFormatted?}]` (up to 3; relabel duration, casualties and score on the comparison screen, e.g. "Sản lượng công nghiệp nặng: 90 / 100") |
| Factions | `factions? {a {name, color}, b {name, color}}` (required for 3D lessons) |
| Scene | `simulation? {schematicNotice?, propsConfig, unitCounts, keyframes[{time, preset}], outcomes, scene {terrain, features[], labels[] {text, at, info?}, routes[], formations, aSpecialKind, bSpecialKind}}`; feature types river, hill, fort, village, forest, road, marsh, airfield, camp, stakes; routes are drawn on the table as the timeline reaches them; camera presets are fixed in the renderer (overview, follow_troops, close_up, top_down) |
| The character's question | `question {character {name, dynasty, greeting, speech?}, originalLabel?, variables[]}` |
| Variables | `variables[] {id, title, options[] {id, name, shortName, desc, isOriginal, timeDelta, casualtyDelta, positionScoreDelta, assumptions}}` |
| Explanation | `explanations {intro, variableFeedbacks[varId][optId], encouragingConclusion}` |

Rule from the PRD: **tune the model by editing coefficients in lesson data, never in engine code.** The coefficients are the assumption list shown to students. A 3D lesson (no timeline mode) must have `simulation` and `factions`; the schema rejects it otherwise. Lessons whose baseline numbers are scores out of 100 set `baseline.minDurationHours` and `minCasualties` to 0, because the defaults (12 h, 500) would clamp them.

### 9.2 Engine ([engine.ts](../../frontend/src/lib/engine.ts))

For each variable, take the chosen option (falling back to the first option, then to a zero-delta default), and sum the deltas:

```
student.durationHours = max(baseline.minDurationHours ?? 12,  baseline.durationHours + Σ timeDelta)
student.casualties    = max(baseline.minCasualties ?? 500,   baseline.casualties    + Σ casualtyDelta)
student.positionScore = clamp(baseline.positionScore + Σ positionScoreDelta, 10, 100)
isIdenticalToOriginal = every chosen option has isOriginal === true
```

Outcome tone from `student.positionScore`: identical to original → `perfect`; ≥75 → `positive`; ≥55 → `moderate`; otherwise `challenging`. It returns `original`, `student`, `choiceDetails[]` and `appliedAssumptions[]` (variable, choice, three deltas, explanation text).

**Ngọc Hồi seed data** (all numbers illustrative, none sourced): baseline 36 h, 1,800 casualties, position score 95.

| Variable | Original option | Alternatives (Δtime h / Δcasualties / Δscore) |
|---|---|---|
| 1. Hướng tiến công | `flanking_multidirectional` | `frontal_allout` +8/+950/-18; `siege_starvation` +72/-400/-35 |
| 2. Thời điểm mở màn | `dawn_tet5` | `midday_light` +12/+600/-14; `after_fullmoon` +120/+1100/-40 |
| 3. Che chắn | `wet_straw_shields` | `standard_wood_shields` -4/+850/-15; `dispersed_rush` -6/+1400/-28 |
| 4. Voi chiến | `elephants_vanguard` | `elephants_reserve` +6/+550/-12; `cavalry_instead` -2/+1200/-24 |

**Measured over all 256 combinations:** deterministic (two runs identical); exactly 1 combination equals the original; duration 28-254 h; casualties 1,400-6,450; score 10-95. Tone counts: `perfect` 1, `positive` 10, `moderate` 55, **`challenging` 190**.

> Design concern, not a bug: 63 of the 80 alternative plans (79%) end in the `challenging` tone. Combined with the explanation texts, a student who changes almost anything is told the plan fared badly. That sits uneasily with the PRD rule that the character must not make students feel graded. Decide with the history advisor whether coefficients should be rebalanced so plausible alternatives are not nearly all "challenging". Do it in the data, not the engine.

### 9.3 Labelling rules (must be preserved)

- Footer on every page and a strip at the top of every page: "Nội dung minh họa, chưa được chuyên gia duyệt" (`PROTOTYPE_NOTICE` in [ui.tsx](../../frontend/src/components/ui.tsx), rendered by [__root.tsx](../../frontend/src/routes/__root.tsx)).
- The comparison screen always shows the simulation notice (§7, F7).
- Never present a simulated number as history. Do not invent specific historical figures in lesson content; label illustrative numbers as such.
- Terrain labels are HTML overlays; never put Vietnamese text in canvas or geometry (glyph and NFC problems).
- CS-02: the Verification Gate (`frontend/src/lib/verification.ts`) blocks publishing while a stage has no cited source (warning by default, error when sources are required), a source link is not HTTPS, a quote is empty without the "Cần bổ sung trích dẫn nguyên văn" note, a year/date is not in the lesson's own sources (error for an intake draft, warning for a bundled lesson), or a sovereignty name (Hoàng Sa, Trường Sa) is written wrong.

## 10. Verification

Automated, all run in CI on every push (`npm test` locally):

- `bash scripts/check.sh` (also `/check`): `tsc` (strict) on `frontend/src`; every lesson JSON passes the zod schema; the mandatory labels are still in the source; every source file is NFC; local references in `index.html` exist; `node --check` on the backend sources.
- Unit (`npm run test:unit`: Vitest for `frontend/src/lib`, `node:test` for the backend): lesson schema, v1 data migration, engine determinism over all 256 combinations × 2, exactly one combination equals the original, every number traces to coefficients, no grading words, student visibility rule; backend API (validation, merge/replace, 60-answer cap, expiry, teacher key, CSV, purge, CORS).
- Atlas (`npm run atlas:test`, `node:test`): 34 units, the two archipelagos, landmarks inside their provinces, ids, NFC, size budget, search scoring, every `atlasPlaceIds` value resolving to a real place (a lesson may omit the field; world-history lessons do), and the illustration's spots (`tests/atlas/illustration.test.mjs`: ids resolve, boxes inside the image, pointer → id, crop CSS). Vitest `features/atlas/places.test.ts`: every id opens a card.
- Grounding audit (`node scripts/check-lesson-grounding.mjs`, also step 7 of `check.sh`): the years, dates, transliterated names and decimals in the four SGK lessons all occur in `history_data/*.md`, and no term known to be outside the source appears.
- Build + `npm run budget`: the JS of a first visit (entry + modulepreloads) ≤ 200 KB gzip; three.js and the atlas only in lazy chunks (since S6 the atlas chunk has no three.js).
- Service worker (`public/sw.js`, production only): caches the app shell (cache-first only for hashed build files, a miss goes to the network, a 404 is never cached; images and fonts from `public/` keep their names when they change, so they are network-first like `/compiled/*.json`); navigations are network-first and the HTML is never cached, so a new deploy is seen at once (the first version cached HTML and served a deleted chunk, which broke lazy routes: "Failed to fetch dynamically imported module"); a new worker deletes every old cache. `main.tsx` reloads once on a stale-chunk error, guarded by a session flag.
- E2E (`npm run test:e2e`, Playwright, desktop 1280×720 and phone 360×800): the atlas (the illustration, hotspots → card with crop, lightbox, any id including a picture-less one and Trường Sa, search and chips lighting hotspots, keyboard selection, URL state through a reload, place → lesson → place, a student sees only published lessons, AI caption and OSM credit, no canvas and no three.js), stage 2 controls and sources, the full loop twice with identical numbers, a lesson without variables, a class session with a teacher and two students (bars, replace on resubmit, survey, CSV, delete), wrong code, backend down, content intake, the authoring form (a blank lesson gets a variable, is published and runs all 6 stages with its coefficients, undo/redo), no horizontal scroll at 360 px.
- After CI: Vercel (frontend) and Cloudflare (backend) deploy from `Staging` (preview/staging) and `main` (production); each job skips with a notice if its secrets are missing ([docs/devops/DEPLOY.md](../devops/DEPLOY.md)).
- Manual: `npm run dev:frontend` (Vite, port 8080), then walk the 6 stages as teacher and as student; check `#/fonttest`.

**Acceptance checklist for the demo (to be run by T9, before the class trial)**

1. All 6 stages complete without console errors, in teacher and student mode, on a real low-end school machine and a phone.
2. Comparison screen shows the simulation notice and the assumption list for every one of the 256 combinations.
3. Same choices give the same numbers across reloads (automated: `frontend/src/lib/domain.test.ts`, `tests/e2e/lesson-flow.spec.js`).
4. Student mode never shows `privateNotes`, and never shows a lesson that is not `Đã dạy` with `date <= today`.
5. Every displayed event has a source the advisor has approved; no content reaches students unapproved.
6. F11 export (or paper-form fallback) contains no personal data.
7. Character test set (if F9 is kept): error/fabrication rate under the team's threshold.

## 11. Schedule

Revised 2026-11-01 (Draft 2): **12 weeks planned, hard maximum 15 weeks.** This replaces the earlier 17-week plan of Draft 1 and of the PRD document, which now carries the same 12-week plan (see §12 item 11). Week 1 (T1) is **not yet anchored to a date**. Weeks are 1-based and inclusive.

**Structure:** T1-T12 is the committed plan. T13-T15 is a **contingency reserve**, used only when a gate below is missed; it is not planned work. If the work is not done by the end of T15, **cut scope, do not extend the schedule.**

| Step | Weeks | Output / gate | Owner |
|---|---|---|---|
| 0. Prototype v1.0 | **Done**, 24-28/10/2026 | Runnable prototype, illustrative content (F1-F8 built, §7) | Team |
| 1. Lock scope | T1 | One-page scope; success thresholds; **T1 date fixed from the school calendar**; THCS vs. THPT; people, budget, devices | PM |
| 2. Expert partners | T1-3 | ≥1 teacher and ≥1 advisor agree; trial class(es) identified; **school/date commitment due T5** | PM, Content |
| 3. Approved data set | T2-4 | Sourced, labelled data; **advisor approval at end of T4** | Content, Advisor |
| 4. Lesson script | T3-4 | 15-20 min script; 3-5 variables; Emperor's questions and per-option explanations (F4, F8) | PM, Content |
| 5. Engine | T4-7 | Replace placeholder coefficients with sourced ones in lesson data; rebalance the "challenging" skew (§9.2); original run matches the sources; assumptions to advisor at **T6** | AI/Backend |
| 6. 3D scene | T4-7 | Original run follows the approved data; smooth on weak machines; test on a real school device from **T5** | 3D/Frontend |
| 7. AI character | T5-7 | P0 scripted part is already built and needs no LLM. P1 F9 (LLM + RAG) **cut at end of T7 if below threshold** | AI/Backend |
| 8. Integrate and prepare | T8-9 | **T9: runs end to end, no blockers.** Teacher rehearsal; consent forms; survey and pre/post test ready; F11 export or paper fallback ready | Whole team |
| 9. Class trial | T10-11 | 1-2 classes; collect data against a normal class | PM, Content |
| 10. Evaluate | T12 | Report with numbers; decision: expand to next lesson or rework | PM |
| Contingency | T13-15 | Absorbs slips only. Nothing is scheduled here | PM |

**Why 12 is possible.** The prototype already runs the whole loop (F1-F8). Steps 5 and 6 are therefore content and tuning work on existing code, not a build from scratch, and the engine is already deterministic (§9.2).

**What 12 costs** (compared with the 17-week plan):

- Advisor approval is due at the end of **T4**, not T6, so it is the critical path. Everything in steps 5-8 uses the approved data.
- The buffer week is no longer inside the plan; it moved to the contingency reserve.
- Steps 5, 6 and 7 end at T7 and step 8 cannot start before they do. Step 8 is 2 weeks, not 3.
- The trial is 2 weeks (T10-11) and the report 1 week (T12).
- F9 is expected to be cut unless it clearly passes at T7. F10 and F11 should be treated as minimal (paper-form fallback is acceptable for F11).
- This needs **4-5 people full-time**. With part-time staffing, expect to use the reserve and plan for the 15-week maximum.

**Gates that trigger the reserve:**

| Gate | If missed |
|---|---|
| T4: advisor approves the data set | Each week of delay pushes steps 5-9 by one week; the trial moves into the reserve |
| T5: school and trial date committed | The trial cannot be fixed; escalate, find a second school |
| T9: end-to-end with no blockers | Use reserve weeks before the trial starts, not during it |
| T7: F9 below threshold | Cut F9 (no extension) |

Known pressure point: **T4** carries the advisor sign-off, the script finishing and steps 5-6 starting, so it is the most likely slip.

**Calendar.** The trial (T10-11) must not land on exams or the Tết Đinh Mùi school break (Tết day 1 = Saturday 6 Feb 2027; the school's break dates are unconfirmed). Example: if T1 is Monday 16 Nov 2026, T10-11 is 18-31 Jan 2027, T12 is 1-7 Feb 2027, and the reserve (T13-15) falls inside the Tết break, so it would not be usable. A later T1 pushes the trial into Tết. Fix the T1 date in step 1, and confirm the trial dates with the school by T5.

## 12. Discrepancies and gaps (decide or fix before relying on the docs)

1. **`frontend/data/sources.json` is partly connected.** It now lists the textbook pages behind Điện Biên Phủ and the 1975 campaign (Bài 16, 18), *Việt Nam sử lược* (tier B) for Rạch Gầm, Chi Lăng and Mông – Nguyên, and a Wikipedia pointer (tier C). Nothing supports Ngọc Hồi - Hạ Hồi, whose inline quotes were never checked. No historian has reviewed any of it, so the PRD's "approved data set" (plan step 3) **does not exist yet**.
2. **Grade level.** The seed lesson says `grade: 'Khối 11'` (THPT). The only textbook in the repo is *Lịch sử và Địa lí 9* (THCS). The PRD leaves THCS-vs-THPT open. Settle it in step 1; it decides which textbook is the reference and the vocabulary level.
3. **README overclaimed F10. Fixed.** `frontend/README.md` described a class-survey chart ("38/40") that no code implemented. F10 is now built as a minimal class session (§7).
4. **Accounts.** The PRD puts "tài khoản người dùng" out of scope. The prototype has a demo login and a teacher dashboard/editor with Word/PDF export (the JSON import/export buttons were removed as poor UX) beyond what the PRD asks for. Keep the login labelled demo-only; it protects nothing. Decide whether the editor is in scope for the demo or a bonus that costs maintenance.
5. **F11. Fixed (minimal).** The class session collects choices, time used and a 3-question survey per device and exports an anonymous CSV for the step 9 report. Consent forms and the pre/post test remain on paper.
6. **PRD said single-file + `lesson.json`.** Since v2 every lesson is one JSON file in `frontend/src/content/lessons/`, validated by a zod schema; the browser copy in `localStorage` holds teacher edits. The real content pipeline (step 3 → 4) still has to decide whether approved content lives in these files or on a server.
7. **Session length.** PRD: 15-20 min. Prototype lesson plan: 45 min (6 stages 5/10/8/7/8/7). They fit together only if the PRD's 15-20 min is the simulation core inside a 45-minute period; confirm with the teacher partner.
8. **Hard-coded vs. data-driven notice.** Resolved in v2: the mandatory notice is the constant `SIMULATION_NOTICE` and always comes first on the comparison screen; the per-lesson `simulationDisclaimer` is shown under it (without repeating the notice) and on the lesson page.
9. **Unreviewed numbers.** Baseline (36 h, 1,800 casualties, 95) and all deltas are placeholders. The seed text also states figures such as "100 voi chiến" and "29 vạn quân" that are not tied to an approved source. They must go through step 3 before any student sees them.
10. **Scene randomness.** The scene's unit placement is randomised on every load; two projections of the same lesson look slightly different. Acceptable for the demo; matters only if screenshots must be reproducible.

11. **Timeline conflict. Fixed.** The PRD document (`docs/prd/…`) was updated on 2026-11-01 to the same 12-week plan (maximum 15), including its Gantt chart, step weeks, milestones and risks. It does not yet contain the "12 weeks is too tight" risk row or the two new open questions from §13 (team size, advisor).
12. **Wording mismatch. Fixed.** The UI says "Nội dung minh họa, chưa được chuyên gia duyệt" (header strip and footer); `frontend/README.md`, the root `CLAUDE.md` and `.claude/rules/content-labeling.md` now say the same. The unloaded `data/lesson.root-copy.json` that carried an old "Dữ liệu minh họa" note was removed with the v1 code.

## 13. Open questions

| Question | Owner | Blocks |
|---|---|---|
| Date of T1; school calendar, breaks and exams of the trial school | PM | Step 1 (blocking) |
| Is the team 4-5 people full-time? The 12-week plan assumes yes | PM | Step 1 (blocking) |
| Who is the history advisor? Approval is due end of T4 | PM | Step 3 (blocking) |
| THCS or THPT? Which textbook edition is the standard, and who signs off? | PM, Advisor | Steps 1, 3 (blocking) |
| Whole class with a teacher, or self-study at home? | PM | Step 1 (blocking) |
| Team size, budget, trial devices | PM | Step 1 |
| Where do 3D assets and images come from, and under what licence? | PM | Step 6 |
| Is the teacher editor in scope for the demo? | PM, Dev | Maintenance cost |
| Rebalance the coefficients so alternatives are not 79% "challenging"? | Advisor, Content | Step 5 |
| Product name; who is the buyer (school, teacher, parent)? | PM | Not blocking the demo |
| Fixed choice list (recommended) or free input for the demo? | PM | Already leaning to a fixed list; confirm |

## 14. Risks

| Risk | Mitigation |
|---|---|
| No history advisor or teacher found | Start contact in week 1; use prototype v1.0 as the pitch |
| The AI character says something wrong or invented | RAG over the approved set only, "tài liệu không ghi lại" when unknown, trap-question test set; cut F9 at T7 if it fails |
| Simulated numbers read as fact | Notice on every comparison, visible assumptions, simple explainable model |
| 3D costs too much time or money | Prefer clear over beautiful; reuse assets |
| Weak school devices | Web, light 3D, low-quality mode, test on real machines from T5 |
| Students feel graded | Encouraging character voice; teacher reads the script; review the 79% "challenging" skew |
| Trial lands on a school break or exam period | Fix T1 from the school calendar; confirm the trial date with the school by T5; the 15-week maximum leaves no room to move step 9 past Tết if T1 is late (§11) |
| School or parents refuse data collection from minors | Consent forms ready by T9; anonymous data only; paper-survey fallback |
| 12 weeks is too tight (advisor approval slips, part-time staffing) | Gates and reserve in §11; cut F9, F10 and F11 first; never extend past T15 |

## 15. Atlas Việt Nam (v2, built in S3, wired into the app in S4; illustration atlas in S6)

The atlas of Viet Nam for finding lessons by place. Route `#/atlas?place=<id>&kind=<kind,…>&q=<text>`
(login required, both roles); the URL state makes any view shareable. Content is illustrative and
not expert-reviewed, like the lessons; every landmark carries `illustrative: true` and its sources.

**Current (S6, 2026-11-21): the atlas page is an AI illustration; the 3D map is on hold ("tạm thời").** By decision of the owner the page shows
one AI picture of Viet Nam (`public/atlas/illustration-v2.webp`, 1024 × 1535, made by the owner with an AI tool, not expert-reviewed, not to
geographic scale) instead of the 3D map. `scene.ts`, `AtlasView.tsx` and `public/atlas/terrain.png` stay on disk, unrouted and not imported
by any route, so three.js is no longer loaded. The data (34 units, 2 archipelagos, 127 landmarks), the search, the URL contract and the lesson
links are unchanged.

| Requirement | Status |
|---|---|
| The page shows the illustration with a hotspot (a real button, name on hover/focus, `aria-label`) on each of the 17 places the picture shows: 8 clearly recognisable (`ro`) and 9 guessed (`doan`, marked "?" until confirmed); Hoàng Sa and Trường Sa are on the picture and in the list | Built; E2E |
| Mandatory labels: the caption "Ảnh minh hoạ do AI tạo, chưa kiểm duyệt: hình dạng lãnh thổ và vị trí công trình không theo tỉ lệ địa lý." under the picture, the content notice, the OSM credit (province and landmark data are ODbL) | Built; `scripts/check.sh` (caption and credit); E2E |
| ANY id opens a card (127 landmarks, 34 units, Hoàng Sa, Trường Sa; `?place=<id>`, search, list, chips, strip, hotspot). A place the picture shows gets its crop (cut from the one image by id, `illustration-v2.json`, never above ~3× the source) and its hotspot lit; any other place gets the card without a picture and the note "Địa danh này chưa có trong ảnh minh hoạ" (images to be added later; no crop is invented for the other 110 landmarks) | Built; Vitest `places.test.ts`; `tests/atlas/illustration.test.mjs`; E2E |
| Search and kind chips filter the list and light the matching hotspots (strong matches) and dim the others; "Phóng to" and each crop open in a lightbox (with "Ảnh gốc độ phân giải thấp" when enlarged more than 2×) | Built; E2E |
| Place card, lesson links both ways, student visibility, province card with its landmarks, keyboard combobox: as in the 3D version (shared `AtlasParts.tsx`) | Built; E2E |
| Phone layout: the picture full width on top, the panel under it; hotspots 30 px | Built; E2E on phone-360 |
| No three.js, no canvas on `#/atlas`; initial JS ≤ 200 KB gzip | `npm run budget`; E2E checks no canvas and no three.js request |
| Relief map on low graphics (software rasteriser or weak GPU by default, or "thấp" in the header menu; the device profile, `useDeviceProfile`, so a software-rendered device stays low even with a saved "Cao"): no vector clip mask on the rasters, no shadow copies under the land and no micro-relief grain, so a frame does not take seconds without GPU raster; high graphics keeps the full-territory clip. `.aw-map[data-quality]` shows the mode | Built; Vitest `atlas-territory-clip.test.ts` |
| Relief map gestures (wheel, trackpad pinch, drag, two-finger pinch, the zoom buttons) move the picture already drawn: a compositor transform on the two `.aw-world` layers, and the marks move by CSS variables so labels keep their size; React commits the camera once when the gesture ends (`ReliefMap.tsx` `applyGesture` / `commit`, pure maths `relief.ts` `cameraAfter`, `gestureBetween`). Below 2× the coast and borders are drawn simplified to 0.5 grid units (`vector-paths-lite.json`, ~5.5k points instead of 18.6k, made by `scripts/atlas/vector-lod.mjs`); the full lines are a lazy chunk loaded past 1.5×, so the first atlas chunk fell from 427 KB to 208 KB. The results list renders the deferred query (`useDeferredValue`) and skips off-screen rows (`content-visibility`). Measured without GPU (Chrome `--disable-gpu`, CPU ×4, 1280×720), before → after: 10 wheel steps 7–11 s → 0.8–1.7 s of raster, 20–39 → 54–57 fps, worst frame 230–350 → 50–83 ms; typing in the search 24–41 → 54 fps | Built; Vitest `relief.test.ts`, `atlas-tiles.test.ts`; `tests/atlas/vector-lod.test.mjs`; E2E |

**Open (S6)**: the 9 guessed spots need the owner's confirmation (`illustration-v2.json`, `confidence: "doan"`); the source picture is only 1024 px wide, so crops are soft (a ≥ 2048 px original would fix it); images for the 110 landmarks and the provinces the picture does not show will be added by the owner.

### 3D map (S3/S4): on hold since S6

**Requirements and status (2026-11-08, after S4)**

| Requirement | Status |
|---|---|
| 34 province-level units in force since 1/7/2025 (25 tỉnh + 9 thành phố as of 20/9/2026), Hoàng Sa in Đà Nẵng, Trường Sa in Khánh Hòa | Built; unit tests |
| Boundary data ≤ 400 KB gzip; terrain ≤ 2 MB | 37 KB gzip; `terrain.png` 1 MB |
| Landmarks: UNESCO sites, special national relics, scenic sites, battlefields and capitals, with the 13 lesson-critical ids; CS-06B: at least 120 and every province-level unit covered | 127 landmarks in all 34 units (9 World Heritage sites incl. Yên Tử 2025), each with a local WebP photo set (224 photos, ≤ 80 KB each) and `verifiedImage` (false until a person checks it); unit tests |
| Every landmark inside its province (coastal points within 10 km), ids unique kebab-case and disjoint from province ids, all strings NFC | Unit tests |
| Diacritic-insensitive search, GeoGnos-style scoring, Levenshtein ≤ 2, kind filter, URL codec | Built; unit tests |
| Renderer API `VietnamAtlasScene(container, { quality, onSelect })`: `setQuality`, `focusPlace(id \| null)`, `setFilter`, `setViewInsets`, `destroy` | Built |
| HTML labels only, palette from CSS variables, `InstancedMesh` markers, low-quality mode for phones, `destroy()` on unmount | Built |
| Place card: summary, era, province, sources with licences, "Mở bài giảng" links (landmark `lessonIds` ∪ lessons whose `atlasPlaceIds` name the place; students see only visible lessons); a province card lists the lessons of the places inside it | Built; E2E |
| Lessons link back: the lesson page lists its `atlasPlaceIds` as chips to `#/atlas?place=`; the header nav and both dashboards link to the atlas; every `atlasPlaceIds` value resolves to a landmark, unit or archipelago | Built; `npm run atlas:test`; E2E |
| Keyboard: combobox (arrows, Enter, Escape), chips and lists are buttons, map canvas takes arrow keys | Built |
| Phone layout: bottom sheet (opens when `?place=` changes); the camera centres above it; OSM credit in the sheet | Built; screenshots 360×800; E2E on phone-360 |
| Three.js and atlas in a lazy route chunk; initial JS ≤ 200 KB gzip | Initial JS 138.4 KB gzip (entry 111.4 + preloaded 27.0; `npm run budget`, in CI). Atlas chunk 58 KB gzip + landmarks 12 KB (shared with the lesson page) + three.js 136 KB, lazy |
| ≥ 55 FPS desktop, ≥ 30 FPS phone | Met on a laptop iGPU (Intel Iris Xe, headless Chromium with ANGLE GL): 60 FPS (vsync cap) while flying between places, desktop 1280×720 and phone viewport 360×800 at DPR 2.75, both quality levels. **Not measured on a real phone or school PC.** Software rendering (SwiftShader): 5.5 (high) / 13.8 (low) desktop, 5.5 / 22 phone |
| E2E for `#/atlas` | `tests/e2e/atlas.spec.js`, desktop and phone-360 (4 tests) |

**Rendering choice.** Three ways to draw borders were measured in the harness (`npm run atlas:shoot`):
borders baked into the mask texture (blur and thicken when zoomed in), flat province slabs (lose the
relief and the borders) and border line segments draped over the relief (crisp at every zoom, same
speed). The draped lines shipped; the numbers are in `specs/002-v2-tanstack-atlas/notes/s3.md`.

**Data and licences**: see [SOURCES.md](../../frontend/src/content/atlas/SOURCES.md). The boundary
file is an ODbL derivative of OpenStreetMap, so "© OpenStreetMap contributors" must stay visible on
the map. No analytics, no user geolocation, nothing taken from GeoGnos.

**Open**: FPS on a real phone and a school PC; landmarks that lessons could use but the atlas lacks
(`van-don`, `him-lam`, `doi-a1`, `buon-ma-thuot`, `phuoc-long`; see `notes/s2.md`). Details in
`specs/002-v2-tanstack-atlas/notes/s4.md`.

### Public homepage and classroom entry

The public history exhibition is served at `/` and links to role-based demo sign-in at `/classroom.html`. The classroom shows the role permissions before sign-in and provides a button to fill the sample credentials. Existing lesson and atlas hash links keep their route and query when forwarded to the classroom.

Since 2026-12-23 the sign-in is a split page adapted from the "Keylight" template ([LoginScreen.tsx](../../frontend/src/components/login/LoginScreen.tsx)): a lacquer panel with the headline and a scrolling reel of nine heroes of the resistance wars against France and the United States (Hồ Chí Minh, Trần Văn Ơn, La Văn Cầu, Võ Thị Sáu, Bế Văn Đàn, Võ Nguyên Giáp, Nguyễn Thị Định, Nguyễn Văn Trỗi, Đặng Thùy Trâm), and a paper form (role segment, fields with Vietnamese messages, sample account). Each card shows the year, the name, the lifespan and one deed; the data is [login-heroes.json](../../frontend/src/content/heroes/login-heroes.json) (`draft_needs_hitl`: facts checked against the Vietnamese Wikipedia intros, tier C), photos are Wikimedia Commons files (public domain or CC, credited in the "Nguồn ảnh và tư liệu" dialog; rebuilt by `scripts/login-heroes/photos.mjs`). The reel pauses on hover, focus or its button and is a still, swipeable row under reduced motion. TanStack Router: the role lives in the URL (`#/?role=student`, shareable), and the chosen role's dashboard chunk is preloaded (`router.loadRouteChunk`) while the form is filled.

Not found: any unknown hash route renders the root `notFoundComponent` ([NotFoundPage.tsx](../../frontend/src/components/not-found/NotFoundPage.tsx), its own lazy chunk), adapted from the "fun 404" template (two tall 4s, the Đông Sơn drum turning in the 0). Lesson routes throw `notFound()` for an id that matches no lesson (`lessonOr404` in [guards.ts](../../frontend/src/lib/guards.ts)); the page then suggests similarly named lessons (`suggestLessons` in [not-found.ts](../../frontend/src/lib/not-found.ts), only lessons the reader may open), offers the way home and, when there is history, back. A lesson a student may not see yet still shows "Bài học chưa mở". Paths outside the app get the static [404.html](../../frontend/public/404.html), which Vercel serves for any missing file (absolute URLs, no JS bundle).

### Update 2026-12-17 (teacher UX, sa bàn orbit, NamMinh voice)
- One font system: `--font-heading` (Lora), `--font-body` (Be Vietnam Pro), `--font-article`/`--font-content` (Source Serif 4); see DESIGN.md Typography.
- The main bar is sticky and no longer overflows while scrolling; the atlas no longer has the "Toàn đồ" lightbox (the OSM credit stays).
- Sa bàn: left-drag orbits 360° and tilts, wheel/pinch zooms, right-drag or Shift-drag pans; buttons for turn left/right, auto-orbit, zoom and "Về góc nhìn gốc" (original view).
- Teacher assistant: a chatbot popup (`TeacherAssistant`, opened from a slim rail on the right edge) that streams its answers from an AI service through the Worker (`/api/agent/chat`, `docs/AGENT_HARNESS.md`) and falls back to deterministic offline rules when the service is off; it answers "what does this button do", opens lessons, the atlas and the exam tool; `#/guide` is the teacher manual (one topic per button/area, shared with the agent).
- Narration: Edge TTS `vi-VN-NamMinhNeural`, pre-recorded for the bundled lessons (see CLAUDE.md Gotchas for the budget reason); other lessons use the browser voice.

### Update 2026-12-21 (VieNeu-TTS narration, narration-synced timeline)
- All lesson narration is recorded with VieNeu-TTS v3 Turbo (preset `Thanh Bình`, Apache-2.0), OPUS 12 kbps, for the 31 compiled lessons: Cinema POV in both its 40-minute and "Nhanh" pacing, the timeline in quick and 40-minute mode (1,418 tracks). The browser voice is only the fallback for a missing track.
- A track plays only when it says exactly the line being narrated (text hash): the Cinema POV "Nhanh" mode used to play the full-length recording.
- The teacher assistant no longer reads its answers aloud ("Đọc to" button and `/doc` command removed); voice input stays.
- `dist/` budget: warn above 100 MB, fail above 110 MB.
- The timeline and Cinema POV players no longer cut the narrator off: a scene moves on only once its narration has ended (and its minimum time has passed); pause/resume keeps the position in the line (`lib/narration-sync.ts`).
- Fixed: the service worker served `/compiled/*.json` cache-first and never refreshed it, so a browser that had visited before kept the old narration manifest (81 lines) and read the other lines with the browser voice. It is now network-first; the stored copy answers only when the network fails, returns an error or takes over 4 s.
- Fixed: the TTS manifest listed only the bundled lessons' timeline lines, so 226 recorded lines were never played.

### Update 2026-12-23 (landing: real photos, generals in the hero ribbon)
- Fixed: the service worker served every `.webp/.png/.jpg/.svg/.woff2` cache-first, and the landing photos had been swapped from AI pictures to real photos under the same file names, so a browser that had opened the page before kept showing the AI pictures. Unhashed media is now network-first (the stored copy answers only when the network fails, errors or takes over 4 s), only `/assets/<name>-<hash>.*` stays cache-first, and the shell cache moved to `cham-su-shell-v4` so the old copies are deleted on activation.
- The hero ribbon shows the generals, oldest first, each a real photo (statues, one archival portrait) with its licence in the photo credits: Hai Bà Trưng, Ngô Quyền, Lý Thường Kiệt, Trần Hưng Đạo, Lê Lợi, Quang Trung, Hoàng Hoa Thám, Võ Nguyên Giáp. The first six land in the grid; each card shows the name and opens its era in the timeline.

### Update 2026-12-23 (one main action per screen, fewer words)
- Login: one tap per role ("Giáo viên" / "Học sinh", demo accounts) and a "Mã lớp" field; a student who types the code the teacher projects lands on step 3 of that lesson, logged in, without looking for the lesson. The account form is folded under "Đăng nhập bằng tài khoản". A class code also opens a lesson that is not yet visible to students (the teacher is teaching it now).
- Teacher dashboard "Bài giảng": a "Tiết tiếp theo" card (today's lesson, else the next scheduled one, else the pilot) with "Bắt đầu dạy" straight into the 6 steps; shortcuts to Trợ lý soạn bài, Atlas and Ôn luyện; one library (search, status chips, type and chapter selects). Each card shows "Vào bài" and "Soạn thảo"; the rest (Dạy 6 bước, Xem như học sinh, Nhân bản, Xuất Word, Xuất PDF, Xoá) moved into a "⋯" menu. The class-weakness card shows only when there is data.
- Student dashboard "Bài học": the class-code card next to "Học tiếp" (the last lesson opened, else the pilot), then Ôn nhanh 5 phút, Luyện đề, Atlas, then the library.
- Lesson page: a short hero (title, era, mode, status), one primary button ("Dạy 6 bước" / "Bắt đầu học"), "Soạn thảo" and a "⋯" menu (Xem như học sinh, Lưu học ngoại tuyến). It is read-only: the quick-edit tab and the Lưu nháp/Lên lịch/Phát hành bar are gone, all edits go through the editor (teacher notes link to the editor's notes tab). Fewer, shorter labels (Sa bàn, Diễn biến, Địa danh, Câu hỏi / Luyện tập, Thử cách khác).
- 6-step loop (teacher): PageDown/PageUp (a presentation clicker) move to the next/previous open step; students keep PageDown for scrolling; the teacher's "Chiếu" button toggles projector mode.
- Header: Bài giảng / Bài học, Atlas, Ôn luyện, Trợ lý soạn bài, Hướng dẫn. The guide and the offline assistant's help topics follow the new labels; the online assistant's route labels in `backend/src/agent.js` are unchanged (that needs a prompt-version bump and a Worker deploy).

### Update 2026-12-24 (one narrator voice, livelier interactions)
- Narration is one voice only: VieNeu-TTS `Thanh Bình`. The browser voice (Web Speech) and the unused Piper tier are gone from `ttsEngine.ts`; a line without a recording stays silent while its subtitle and the scene clock carry on. A failed track load is retried once; the next line's track is prefetched.
- Why lessons sounded like two narrators: a browser that had stored a lesson before its text changed (without a `revision` bump) kept the old wording, which had no recording, so those lines fell back to the browser voice. Stored bundled lessons now also refresh when their compiled file's checksum changes (`history_sim_seed_sha`), keeping the plan fields. On plain-http LAN pages (no `crypto.subtle`) lines are found with a JS SHA-256.
- Interaction motion (DESIGN.md "Motion"): a press ripple on buttons, chips, tabs and choice tiles; a one-shot pop when a choice becomes selected; folded sections (`<details>`) rise in when opened; lesson and dashboard sections rise in as they scroll into view (CSS scroll timeline); lesson covers fade in when loaded; the 6-step stepper fills the connector to a finished step; busy buttons show a small spinner. Only transform and opacity animate; reduced motion turns all of it off, and low graphics (`data-motion="lite"`) drops the ripple, the pop and the scroll reveal.

### Update 2026-12-24 (lesson answers feed the review)
- A student's answer to a lesson question (stage 3 of a lesson without a simulation, and the "Luyện tập" tab) now updates the same FSRS schedule as "Ôn luyện": the first pick only (later picks come after the right/wrong feedback), right = Good, wrong = Again (never Easy: the reading time is unknown). A missed question is due again after about 6 hours, a right one after about 3 days, and the quick review then puts the missed one first ("Từng sai 1 lần"); the mastery heatmap and the study streak count it too. Only multiple-choice checkpoints of bundled lessons are scheduled; teacher previews record nothing. Device only (IndexedDB), no identity; `enableAdaptiveReview` turns it off.
- Not yet (done 2026-12-25, see below): the teacher's "Ba nội dung lớp cần củng cố" card reads only the device's own queue, because the class API has no telemetry endpoint; students' lesson answers do not reach it.

### Update 2026-12-24 (curriculum map)

- New contract `schemas/curriculum.schema.ts` and data `content/compiled/curriculum.json`: the Ministry's history programmes for grades 6–12 (topics, contents, required outcomes) and the lesson catalogue of the three textbook series (series, grade, book, chapter, number, title; no lesson text). `loadCompiledCurriculum()` loads it lazily; no screen shows it yet (the `#/curriculum` page came on 2026-12-25).
- Programme version: TT 32/2018 (THCS) and the History programme of TT 13/2022 (THPT), with the history amendments of TT 17/2025 applied. The THCS base text was read from a non-government copy of the Ministry's PDF.
- Cánh diều (hoc10.vn) and Chân trời sáng tạo 9 (the book itself) are verified from official sources; Kết nối tri thức and the other Chân trời sáng tạo books are `secondary` and still need checking against the publisher.
- App lessons are linked only to CTST Lịch sử và Địa lí 9. Rebuild: `npm run curriculum:build`.

### Update 2026-12-24 (steadier narrator voice, unused POV player removed)
- All narration was re-recorded at temperature 0.3 with a seed taken from each line's text (was the SDK default 0.8, unseeded), so a rebuild gives the same recording. Voice id `vieneu-v3-turbo:Thanh Bình@t0.3`. Measured on the same lines, old vs new: pitch spread across lines sd 5.2 → 4.8 Hz (p5–p95 17.8 → 15.0 Hz, median 168.4 Hz both); similarity to the preset's speaker embedding (98 lines, OPUS) mean 0.691 → 0.702, minimum 0.590 → 0.613. The average pitch of each lesson was already within 4.9 Hz (under a semitone) before and after, so the "two narrators" heard before came from the browser-voice fallback (removed earlier the same day), not from the recordings.
- The Procedural POV player (unmounted since 2026-12-19) and its recordings are gone: 325 scene tracks and 315 lines only it said (640 files). `TimelinePlayer` is the only narrator; 778 tracks cover every line it says in both modes, none missing. The manifest (schema 2.0.0) maps text hashes to tracks only, and a full `generate-tts-audio.mjs` run now deletes recordings no line says any more. Audio: 44 MB (was about 65 MB).
- Removed stale files: eight root logs and reports of finished agent runs, and four images nothing referenced (`hero-portrait.webp`, the old login flag and drum art).

### Update 2026-12-25 (class weakness card, curriculum page, three-source textbook check)
- The teacher's "Nội dung lớp cần củng cố" card now shows the class, not the teacher's device. When a student has joined a class session, their first pick on a lesson question and their review answers are sent anonymously to `POST /api/sessions/:code/attempts/:clientId`. Only the question id, right/wrong and the time to answer are sent: no name, IP or free text, and the server refuses any other field. The card merges `GET /api/sessions/:code/weakness` over the teacher's recent sessions on that device (up to 8, last 30 days) and lists the three questions the class misses most, each with its error rate, its lesson and question, the average time to answer and a link to the lesson. A question needs at least 3 answers to count. In a LAN classroom (`tools/lan-relay`) the same answers go to the relay instead. The old device-local fallback, which looked like class data, is gone. New D1 table `attempts` (migration 0003, applied on the next deploy); the D1 SQL is now unit-tested on SQLite (`backend/test/store-contract.test.js`).
- New teacher page `#/curriculum` ("Chương trình & SGK" tile on the teacher home): by programme (topics, contents, required outcomes, the matching lessons of each series, links to the app's lessons) or by textbook (chapters and lessons, with a badge saying whether the table of contents is from an official source). It has grade and series filters and a search that ignores diacritics. Catalogue and programme text only.
- Textbook titles from study sites are now checked against a third site (thi247.com, a copy of each book's contents page) for nine books. Where two sites agree against the first, their title is used: KNTT Lịch sử và Địa lí 6 Bài 9 "Trung Quốc từ thời cổ đại đến thế kỉ VII" and KNTT Lịch sử 11 Bài 8, which gains "(từ thế kỉ III trước Công nguyên đến cuối thế kỉ XIX)". The third site confirms the current titles of KNTT 6 Bài 15 and 19 and CTST 11 Bài 5 and 10. Still unsettled: CTST 12 Bài 13, KNTT 7 Bài 4–6 and KNTT 10 Bài 8. The books stay `secondary`, because the publisher's e-book catalogue needs a sign-in.
- The OpenStreetMap credit is visible on the atlas map itself (relief map and illustration, desktop and phone), so CLAUDE.md no longer lists it as an open issue.

### Update 2026-12-26 (adaptive learning: review what was studied, help at the moment of a mistake)
- The review schedule uses the published FSRS-5 formulas and weights instead of the earlier compact version: answering one question right many times in a day no longer stretches its interval (before: 10 times in 10 minutes gave 268 days). Wrong: asked again after about 10 hours; right: about 3 days. A fast answer is no longer rated Easy.
- The quick review asks due questions first, then new ones only from lessons the student has studied (one Atlas question at most when both subjects are on), and says "Hôm nay em ôn xong rồi" when nothing is worth asking. Each question has one line saying why it is asked. A missed question is asked once more at the end of the session (not scored, not sent to the teacher); a right answer has an "Em đoán câu này" button that brings it back sooner. The order of the options changes at every review and in practice exams.
- In a lesson, a wrong answer has a button that opens the part of the lesson it is about; once every multiple-choice question is answered, the student sees the score and the parts to look at again.
- Practice exams update the schedule (answered multiple-choice questions only). "Vững" needs right answers on at least two different days. The due count on the student home and on the review tab now comes from one function.
- Options considered, why they were rejected, measurements and next steps: `docs/design/ADAPTIVE_LEARNING.md`. Open: in 144 of 174 multiple-choice questions the right answer is the longest one; the distractors need rewriting by someone who knows the subject.

### Update 2026-12-26 (into classrooms: lessons travel with the code, error reports, teacher role lock)
- A lesson the teacher edited or wrote now reaches the students: opening a class session sends that version with the code, and joining opens it. An unchanged lesson sends nothing. Before, students saw the original, or "chưa có trên máy em".
- Sending to a class is publishing, so it passes the same gate (sources, chronology, Hoàng Sa and Trường Sa names); a refusal lists the reasons and links to the editor. The teacher's name, class name and private notes never leave the machine.
- After an edit during a session the class panel says the class has the old version and offers "Gửi bài cho lớp". Students type the code again to get it.
- A student's device keeps up to 5 class versions apart from the lesson library (a machine shared with the teacher is not overwritten), labelled "chưa được chuyên gia duyệt", with a way back to the built-in lesson. A received lesson is validated again and loses every address outside the app except HTTPS source links.
- "Báo lỗi, góp ý" in the footer and the account menu: anonymous; students only pick a kind, teachers may add a sentence (email addresses and phone numbers are refused). A crashed screen now says so in Vietnamese and offers to report it.
- The teacher role can be locked with codes (optional secret `TEACHER_CODES`): asked once per device, forgotten on sign-out. Offline, on a device that never heard of the lock, the role stays open so a lesson is not stopped. Lesson files are public, so the lock only keeps students from tapping their way to the answers.
- "Đã gửi lựa chọn tới lớp" now stays for five seconds the student can see, even while a slow device builds the sand table.

### Update 2026-12-26 (3-minute warm-up from the class's most-missed questions)
- Stage 1 of the 6-step loop shows the teacher a "Khởi động 3 phút" button when their recent class sessions hold questions the class often missed (at least 3 answers, 20% wrong). It asks up to three of them on the projector: the question, a moment to think, a show of hands, then the answer and its explanation. Students need no device, and nothing new is sent or stored on the server. A presentation clicker drives it (PageDown / PageUp).
- Questions of the lesson about to be taught are never asked, because the class has not studied it. Every class that gets the same lesson gets the same warm-up; the next lesson brings other questions, and one used before rests for 14 days unless there are too few.
- Limit: sessions carry no class name, so the numbers cover all the classes the teacher opened sessions for on that device in the last 30 days, not one class.
- The chronology gate no longer reads a period after an event's name as its year: "thành lập Đảng Cộng sản Việt Nam (1918 – 1930)" blocked publishing any edit of Bài 6. A period that does not contain the right year is still refused.
- The atlas map reads its size when it opens instead of waiting for the first drawn frame, so its pins, Hoàng Sa and Trường Sa included, appear together with the place panel on devices that draw slowly. Before, they could come about 10 seconds late on an emulated GPU.

### Update 2026-12-29 (grade picker, lessons follow Kết nối tri thức)

- The teacher home has a "Chọn khối" picker (grades 6–12, flag `enableCurriculumPreview`). Choosing a grade turns the library, in place and with no popup, into that grade's Kết nối tri thức (KNTT) book: every lesson and chủ đề (grades 10–12 also the chuyên đề book) in book order, one section per chapter or chủ đề. A textbook lesson the teacher has a lesson for shows that lesson's card (KNTT number on the cover, KNTT chapter in the meta line); any other shows a "Chưa soạn" card whose "Soạn bài" button saves a blank draft with the textbook title and grade ("Khối N", "Lớp N", nothing else filled in) and opens the editor; the draft then takes that card's place. The status chips gain "Chưa soạn"; the chapter filter lists the book's chapters; search and filters reset when the grade changes. "Tất cả khối" brings back the whole library and the overview sections. Design: `docs/design/curriculum/BAN_GIAO_CLAUDE.md`.
- The curriculum map now links the app's lessons to KNTT: the 27 grade 9 lessons to KNTT Lịch sử và Địa lí 9 (KNTT merges some CTST lessons, so Bài 12, 15, 17, 18 and 20 each cover two app lessons) and the four battle lessons (grade 11) to KNTT Lịch sử 11 Bài 7–8. The CTST 9 links stay. A lesson of the grade the book does not place comes last, under "Bài khác".
- Limit: only the structure follows KNTT. Lesson bodies still quote the CTST grade 9 extracts in `history_data/`; the KNTT tables of contents are from study sites (`verifiedBy: "secondary"`) until checked against the publisher.
