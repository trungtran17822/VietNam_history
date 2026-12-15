import compiledAtlasJson from '@content/compiled/atlas.json';
import type { CompiledAtlas } from '@schemas/index';

/**
 * Synchronous snapshot of the compiled Atlas JSON for use strictly inside the lazy
 * Atlas route chunk (`features/atlas/`). Kept separate from `contentLoader.ts` so
 * initial classroom/landing bundles never pull Atlas data into initial JS.
 */
export const COMPILED_ATLAS = compiledAtlasJson as unknown as CompiledAtlas;
