// Vitest runs on Node, but the frontend compiles without @types/node. Tests that must read a stylesheet
// from disk (Vitest turns `?raw` CSS imports into '') need only this one function.
declare module 'node:fs' {
  export function readFileSync(path: URL | string, encoding: 'utf8'): string;
  export function readdirSync(path: URL | string): string[];
}
