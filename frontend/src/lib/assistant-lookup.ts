// The assistant's on-device lesson lookup: the semantic index of the compiled lessons + Atlas, behind the Q&A funnel's
// guardrail. Loaded on demand (`import('./assistant-lookup')`), so neither the Edge-AI worker client nor the funnel is in
// the initial bundle. It only adapts `packages/qa-gateway` and `packages/edge-ai` to the UI-free types of `assistant-router`.
import { workerClient } from '@packages/edge-ai/workerClient';
import type { SemanticHit, SemanticIndexData } from '@packages/edge-ai/hybridScorer';
import { evaluateRefusalGuardrail, LocalJsonCacheStore } from '@packages/qa-gateway/index';
import type { LookupHit, LookupResult } from './assistant-router';

// Same cache and threshold as the Q&A funnel (`askQaFunnel`); its own tier 1 is skipped because the router needs the raw hits.
const verifiedFaq = new LocalJsonCacheStore(0.88);

let configured = false;
function configure() {
  if (configured) return;
  configured = true;
  workerClient.configure({ indexUrl: `${import.meta.env.BASE_URL}compiled/semantic-index.json` });
}

export const toLookupHit = (h: SemanticHit): LookupHit => ({
  id: h.id,
  kind: h.kind,
  nodeType: h.nodeType,
  title: h.title,
  snippet: h.snippet,
  score: h.score,
  target: { type: h.deepLink.targetType, id: h.deepLink.id, sceneId: h.deepLink.sceneId }
});

/** The top lesson/Atlas hits for a question (no answer text): grounding for the online AI. */
export async function searchLessons(question: string, topK = 4, injectedIndex?: SemanticIndexData): Promise<LookupHit[]> {
  configure();
  const res = await workerClient.querySemantic(question, topK, injectedIndex);
  return res.hits.map(toLookupHit);
}

/** The funnel's guardrail → verified FAQ → semantic hits. The router decides whether the hits are on topic. */
export async function lookupLessons(question: string, injectedIndex?: SemanticIndexData): Promise<LookupResult> {
  configure();
  const blocked = evaluateRefusalGuardrail(question);
  if (blocked) return { refusal: blocked.answer, hits: [] };
  const cached = await verifiedFaq.lookup(question);
  if (cached) {
    return { verified: { answer: cached.entry.answer, citations: cached.entry.citations.map((c) => ({ label: c.label, target: { type: c.deepLink.targetType, id: c.deepLink.id, sceneId: c.deepLink.sceneId } })) }, hits: [] };
  }
  return { hits: await searchLessons(question, 4, injectedIndex) };
}
