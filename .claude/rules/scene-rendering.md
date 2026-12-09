---
paths:
  - "frontend/src/scene/**"
  - "frontend/src/components/Player.tsx"
---

# Silk-map scene

- `src/scene/silk-map.ts` (`SilkMapScene`) is the renderer. It consumes `plan.ts` (what to place, pure), `terrain.ts` (ground height, pure), `era.ts` (which kit), `kit.ts` (model geometry), `look.ts` (lights, table, water, arrows) and `labels.ts` (HTML labels, legend, popover); `artwork.ts` paints the map (no three.js, also used for thumbnails). Everything lesson-specific comes from `simulation.scene` in the lesson JSON: terrain preset, features, labels, routes, formations, special units, `kit`.
- Colors come from CSS variables in `src/styles.css` (`--scene-<tone>`, read through `palette()`) or from the lesson's `factions`; never hard-code a hex value or a model of one era (tanks, rivers, Stalingrad props) in `silk-map.ts`.
- Nothing random: seed from the lesson id (`plan.ts`) or use `seededRandom`.
- Never draw Vietnamese text in canvas or geometry. Use the HTML label overlays (`.lesson-scene-label`).
- Models are procedural geometry in `kit.ts`; `scene/sprites/` is no longer read.
- Mount scenes through `SceneView`/`Player` (`components/Player.tsx`); they call `destroy()` on unmount. Anything else that creates a `SilkMapScene` must destroy it too.
- Weak devices: `lib/device.ts` gives the profile (`setProfile`: quality, density, pixel ratio, shadows) and `silk-map.ts` lowers the render budget itself when it cannot hold 30 FPS. Never raise the user's quality choice behind their back; `applyDensity` keeps whole formations (the first N of each batch).
