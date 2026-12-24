---
name: Chạm Sử
description: History lessons on a silk-painting tabletop map, sized for a classroom projector.
colors:
  lacquer: "#1f4037"
  lacquer-deep: "#173129"
  page-ivory: "#f4eedd"
  card-paper: "#fbf7ec"
  silk: "#efe5cd"
  ink: "#2a2622"
  ink-muted: "#6b6256"
  rule-straw: "#cdbf9f"
  vermilion-action: "#8e2b22"
  vermilion-action-deep: "#76241e"
  faction-a-vermilion: "#a8412f"
  faction-b-indigo: "#3e5c76"
  moss-ok: "#345743"
  amber-warn: "#7a4a12"
  notice-straw: "#e9dcbc"
  notice-ink: "#4d3a20"
  simulation-notice: "#f3e1c9"
  simulation-notice-rule: "#c99a63"
  simulation-notice-ink: "#4d2c12"
  warn-deep: "#5b3410"
  paper-field: "#fffdf7"
  ok-tint: "#dde9d8"
  ok-wash: "#f1f5ee"
  action-tint: "#fbf0e8"
  action-wash: "#fff6f2"
  danger-rule: "#d9a99c"
  danger-tint: "#f6e4dc"
  scheduled-tint: "#f0e3bd"
  scheduled-ink: "#72531e"
  draft-tint: "#e8e1d2"
  draft-ink: "#665d53"
  track: "#e8dcc4"
  highlight: "#e7c9a8"
  gold-rule: "#c9b27c"
  scrollbar: "#b9aa86"
typography:
  display:
    fontFamily: "Lora, Georgia, serif"
    fontSize: "clamp(1.728rem, 1.2rem + 1.6vw, 2.074rem)"
    fontWeight: 700
    lineHeight: 1.25
  headline:
    fontFamily: "Lora, Georgia, serif"
    fontSize: "1.44rem"
    fontWeight: 600
    lineHeight: 1.25
  title:
    fontFamily: "Lora, Georgia, serif"
    fontSize: "1.2rem"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  content:
    fontFamily: "Source Serif 4, Lora, Georgia, serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  control:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.2
  label:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
  caption:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.4
  metric:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "1.44rem"
    fontWeight: 700
    fontFeature: "tnum"
  class-code:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "clamp(2rem, 1.4rem + 2vw, 2.75rem)"
    fontWeight: 400
    fontFeature: "tnum"
rounded:
  sm: "4px"
  md: "8px"
  lg: "10px"
  xl: "12px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.vermilion-action}"
    textColor: "{colors.card-paper}"
    rounded: "{rounded.md}"
    padding: "10px 18px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.vermilion-action-deep}"
  button-secondary:
    backgroundColor: "{colors.card-paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "10px 18px"
    height: "44px"
  field:
    backgroundColor: "{colors.paper-field}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "9px 12px"
    height: "44px"
  card:
    backgroundColor: "{colors.card-paper}"
    rounded: "{rounded.xl}"
  header:
    backgroundColor: "{colors.lacquer}"
    textColor: "{colors.page-ivory}"
    height: "64px"
  chip-active:
    backgroundColor: "{colors.lacquer}"
    textColor: "{colors.page-ivory}"
    rounded: "{rounded.pill}"
  status-published:
    backgroundColor: "{colors.ok-tint}"
    textColor: "{colors.moss-ok}"
    rounded: "{rounded.pill}"
  status-scheduled:
    backgroundColor: "{colors.scheduled-tint}"
    textColor: "{colors.scheduled-ink}"
    rounded: "{rounded.pill}"
  status-draft:
    backgroundColor: "{colors.draft-tint}"
    textColor: "{colors.draft-ink}"
    rounded: "{rounded.pill}"
---

# Design System: Chạm Sử

## Overview

**Creative North Star: "The Lacquered Lesson Plan"**

A teacher's lesson plan bound in a lacquered cover: a dark green lacquer band frames the work, and everything inside is flat ivory paper ruled with thin straw-coloured lines. The silk-painting map is the one rich, textured object on the page, so it reads as the thing to look at from the back of a classroom. Everything around it stays quiet, legible and orderly.

Light only: the page keeps its ivory paper under a dark OS setting (`color-scheme: light` in `styles.css`, so native controls stay light too). It is projected in lit classrooms and the silk map is painted for paper; v2 has no dark theme.

The primary user is a teacher driving a projector, so the system favours large hit areas (44 px minimum), high contrast and a calm hierarchy over decoration. Students use the same screens on phones at 360 px; nothing scrolls sideways. Depth comes from tonal paper layers and 1 px rules, not from shadows. The only brand commitments are the name Chạm Sử and the seal logo (PRODUCT.md); the rest of the identity is the silk palette inherited from the v1 renderer.

**Key Characteristics:**
- Lacquer-green header, ivory paper page, cards one tone lighter, straw rules.
- One action colour (vermilion lacquer) for the primary action per area.
- Lora for headings, Source Serif 4 for long reading passages, Be Vietnam Pro for controls, labels, class codes and results. All three are local files.
- Mandatory labels are part of the layout, never hidden: the prototype strip at the top, the footer line, and the simulation notice first on the comparison screen.

## Colors

A warm, low-chroma silk palette with one lacquer green and one vermilion; faction colours live only on the map and in data.

### Primary
- **Vermilion Lacquer** (#8e2b22): primary buttons, selected choice borders, the active stepper number, focus rings on paper. White text on it is 9.5:1.
- **Lacquer Green** (#1f4037): the header band, active chips and camera pills, the class code, the login curtain (#173129). Ivory on it is above 10:1.

### Secondary
- **Faction A Vermilion** (#a8412f) and **Faction B Indigo** (#3e5c76): default colours of the two sides on the map and in the class distribution bars. A lesson may override them in `factions`.

### Neutral
- **Page Ivory** (#f4eedd): page background.
- **Card Paper** (#fbf7ec): cards, panels, inputs sit one step lighter (#fffdf7).
- **Silk** (#efe5cd): the map table colour; hover fill for list rows.
- **Ink** (#2a2622): body text. **Ink Muted** (#6b6256): secondary text, 5.1:1 on the page.
- **Straw Rule** (#cdbf9f): 1 px borders and dividers.
- **Moss** (#345743) for confirmations and the "original" badge; **Amber** (#7a4a12) for warnings that are not errors.

### Named Rules
**The Map Is The Colour Rule.** Saturated pigment belongs on the silk map. UI chrome stays ivory, ink and lacquer; vermilion is reserved for the one primary action in each area.

**The Pigments Live In CSS Rule.** The scene reads `--silk-ivory`, `--vermilion`, `--scene-*` and friends from `frontend/src/styles.css` at runtime. Add a token there, never a hex value in `src/scene/`.

## Typography

Ba vai trò (Lora, Be Vietnam Pro, Source Serif 4) dùng chung cho trang giới thiệu và lớp học, khai báo trong `frontend/src/typography.css`.

- **Heading** dùng Lora 600/700 (`--font-heading`, `font-heading`) cho tiêu đề trang, mục, thẻ và hộp thoại.
- **Body/UI** dùng Be Vietnam Pro 400/500/600 (`--font-body`, `font-body`) cho điều hướng, nút, nhãn, số liệu và biểu mẫu.
- **Content** dùng Source Serif 4 400/600 (`--font-article` và bí danh `--font-content`, `font-article`/`font-content`) cho lời dẫn, trích dẫn và đoạn đọc dài trong bài học.

Chỉ tải các tệp Latin và tiếng Việt từ `frontend/public/fonts`. Kiểm tra dấu tiếng Việt ở `#/fonttest` với các độ đậm 400, 600 và 700.

### Hierarchy
- **Display** (700, clamp 1.73–2.07 rem, 1.25): page titles.
- **Headline** (600, 1.44 rem): stage titles, section heads, modal titles.
- **Title** (600, 1.2 rem): card titles, variable names.
- **Body** (400, 1 rem, 1.6): interface text and short copy.
- **Content** (400, 1 rem, 1.6) for narration and long reading passages up to about 75ch wide.
- **Label** (600, 0.875 rem): field labels, chips, stepper names.
- **Metric** (700 sans-serif, 1.44 rem, tabular numbers): comparison numbers, class counts.

### Named Rules
**The No Kicker Rule.** No small uppercase eyebrow above a heading. Context goes in a muted meta line after the title.

## Layout

A centred container (max 90 rem, 16 px gutters). Lesson screens use a two-column grid on desktop, the map or main content first and a 22 rem side column (chapters, class panel, quick-try panel); on phones the side column stacks, with the class join card placed above the choices. The 6-stage stepper is a horizontal strip that scrolls on phones and shows only the active step's name. Spacing follows 4/8/16/24/32 px.

## Elevation & Depth

Flat paper with tonal layers: page → card (one step lighter) → field (lighter still), separated by 1 px straw rules. Shadows exist only for things that float above the page.

### Shadow Vocabulary
- **Overlay** (`box-shadow: 0 18px 48px rgb(43 41 38 / 0.18)`): modals, menus, the class toast.
- **Map frame** (`box-shadow: 0 6px 20px rgb(43 41 38 / 0.12)`): the player frame, so the map reads as an object on the table.

### Named Rules
**The Flat Paper Rule.** Cards at rest never carry a shadow. If something needs to stand out, give it a tone or a rule; the only lift is the small hover rise of a card you can open (`.card-lift`, Motion).

## Shapes

Soft rectangles: 8 px for controls, 10–12 px for cards and panels, pills only for chips, camera presets, status chips and rating dots. No coloured side stripes on callouts; notices use a full tinted background instead.

## Components

- **Buttons**: primary (vermilion), secondary (paper with a straw rule), quiet (text only), danger (paper with vermilion text). All 44 px tall (36 px for the small toolbar size). Icons are the authored 24 px stroke set in `components/ui.tsx`; never emoji.
- **Choice tiles** (`.variable-option`): the whole tile is the hit area; the checked tile gets a vermilion border and a faint warm fill. The original option carries a moss "original" badge whose text comes from the lesson.
- **Stepper** (`.lesson-stepper`): numbered circles, a check mark for completed steps, the active one filled vermilion; steps 4–6 are disabled for lessons without variables.
- **Player**: map, camera pills over the map (top right), a paper control bar below (timeline, readout, rewind, play, speed).
- **Class panel**: paper card; the class code in large spaced sans-serif on an ivory well; live bars in faction indigo (moss for the original option).
- **Decor** (`frontend/public/assets/decor/`): the Đông Sơn drum is debossed into the page on every screen (`body::before`, a grey relief blended with `soft-light`, fixed at the right edge, hidden in print); opaque cards, the sand table and the atlas cover it, so it lives in the margins. On the sign-in page the drum turns slowly in the empty bottom corner of the lacquer panel (`soft-light`), and on the 404 page it is the 0 between the two 4s, multiplied into an ivory oval. The sign-in's photo reel shows the heroes of the resistance wars in one archive tone (grey + sepia; colour returns on hover), credited in a dialog.
- **Notices**: the prototype strip (straw band), the simulation notice (warm sand panel with a warning glyph), the scene caveat (small label in the map corner).

## Motion

Calm and quick: motion confirms what the teacher did, it never performs. Tokens live on `:root` in `styles.css` (`--dur-press` 120 ms, `--dur-state` 160 ms, `--dur-enter` 280 ms, `--dur-exit` 140 ms, `--ease`, `--ease-in`, `--press-scale` 0.97).

- **Page changes**: TanStack Router wraps each path change in `document.startViewTransition` (`defaultViewTransition` in `main.tsx`). The header and the login curtain hold still. The transition carries a direction type (`pageTransitionTypes` in `lib/route-transition.ts`): going deeper (dashboard → lesson → 6 stages) the new page slides in 26 px from the right while the old one fades out 14 px to the left; coming back mirrors it; same-level moves keep the plain 10 px rise. Names (`app-header`, `page`, `curtain`) are set only under `html:active-view-transition`, so `main` is never a stacking context that would trap a modal under the sticky header. Search-only changes and changes into or out of the atlas skip the transition so the map never freezes. Browsers without view transitions change pages instantly.
- **Loading**: a 3 px vermilion bar with a soft glow at the top while a route chunk or loader is pending, shown only after 120 ms so local navigations never flash it. (While a view transition is capturing a heavy page the browser freezes the frame, so the bar cannot move then.)
- **Sliding indicator**: rows of choices (lesson tabs, editor tabs, the 6-stage stepper, the lesson anchor pills, the 3D / POV switch, header nav, the study-hub tabs) carry `ind-host` + `ind-pill` (a pill behind the active item) or `ind-underline` (a rule under it) and the `useIndicator` ref (`lib/use-motion.ts`). The hook writes `--ind-x/y/w/h` and the indicator glides there in 260 ms; before it is placed the items keep their own active style.
- **Panels and stages**: the content under a tab bar or stepper is remounted by a key and carries `data-dir` from `useDirection`: forward, the content comes from the right; back, from the left (16 px + fade, 260 ms). The 3D / POV switch only fades, so a canvas is never translated.
- **Entrances**: `.stagger` lists (the dashboard lesson cards) rise in one after another, at most 100 ms of delay and 200 ms per item. The "Diễn biến" item that becomes current grows an accent bar and flashes once.
- **Overlays**: menus, the scene popover and modals pop in from their anchor (180 ms) and leave with an exit (140–160 ms, `usePresence`, `data-state="closing"` / `.closing`; they ignore the pointer while leaving). With reduced motion they unmount at once. The class toast rises from the bottom.
- **Press**: buttons, chips, pills, tabs, header tools, menu items, stepper nodes and rating dots shrink to 0.97 in 80 ms on press via the `scale` property (composes with any transform) and spring back with `--ease-spring` (a hair of overshoot, no bounce); choice tiles and chapter cards use 0.99. All of it is one rule in `motion.css`.
- **Hover**: a tone or a rule changes (sepia border, silk fill). Cards you can open (`.card-lift`: dashboard lesson cards, the atlas card) also rise 2 px with a soft shadow on pointer devices. The focus ring grows in from the control instead of snapping on.

- **Press ripple** grows from the pointer over 450 ms. Enabled controls share a passive listener and clip at most two ink circles each.
- **Selection** confirms a checked choice with a 260 ms pop. The study-hub check scales in as it appears.
- **Disclosure** fades and raises the opened content of account, editor and guide details by 6 px over 200 ms.
- **Scroll reveal** uses a CSS view timeline for the lesson knowledge and atlas sections and dashboard library heading. The reveal finishes at 35% of entry.
- **Lesson covers** fade in over 200 ms inside their reserved frame. Cached covers appear immediately.
- **Stepper** fills the incoming connector from the left as a step becomes complete and pops the completed node once.
- **Busy buttons** show a small rotating border while `aria-busy="true"`.

These effects follow `enableMotionOptimization` and the reader's reduced-motion preference. Low graphics skips ripples, selection pops and scroll reveals.

`motion.css` holds the whole system (unlayered, imported after `classroom.css`); the pure rules (direction, depth, stagger, exit timing, indicator vars) are in `lib/motion.ts` with Vitest tests.

### Named Rules
**The Explicit Transition Rule.** Never `transition: all`; list the properties. Enter animations use `animation-fill-mode: backwards`, so no transform lingers after they end (a lingering transform would make a containing block for a modal inside).

## Do's and Don'ts

- **Do** keep every mandatory label verbatim (`.claude/rules/content-labeling.md`).
- **Do** keep 44 px targets and visible focus rings (3 px, vermilion on paper, ivory on lacquer).
- **Do** honour reduced motion: transitions collapse, the camera jumps instead of gliding, overlays leave at once, the indicator jumps, the login curtain lasts 250 ms.
- **Don't** put text inside the 3D scene; labels are HTML overlays.
- **Don't** grade students in copy: results are "differences from the original", never right or wrong.
- **Don't** put text, controls or labels over the flag or the drum, or use the flag as a repeating pattern; it stays a single, whole image.
- **Don't** add gradient text, glassy cards, hard offset shadows or a second accent colour.
