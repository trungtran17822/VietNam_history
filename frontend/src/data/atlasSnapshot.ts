import { loadCompiledAtlas } from './contentLoader';

// Only imported inside the lazy Atlas route. Share the loader's cached dataset
// with the metrics panel and its offline fallback instead of bundling it twice.
export const COMPILED_ATLAS = await loadCompiledAtlas();
