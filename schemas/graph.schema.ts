import { z } from 'zod';

export const GraphNodeTypeSchema = z.enum([
  'event',
  'person',
  'location',
  'metric',
  'concept'
]);
export type GraphNodeType = z.infer<typeof GraphNodeTypeSchema>;

export const GraphDeepLinkSchema = z.object({
  targetType: z.enum(['lesson', 'atlas']),
  id: z.string().min(1),
  sceneId: z.string().min(1).optional()
});
export type GraphDeepLink = z.infer<typeof GraphDeepLinkSchema>;

export const KnowledgeGraphNodeSchema = z.object({
  id: z.string().regex(/^[a-z0-9:_-]+$/),
  type: GraphNodeTypeSchema,
  label: z.string().min(1),
  summary: z.string().optional(),
  year: z.string().optional(),
  deepLink: GraphDeepLinkSchema,
  tags: z.array(z.string()).optional(),
  status: z.enum(['verified', 'draft_needs_hitl']).optional()
});
export type KnowledgeGraphNode = z.infer<typeof KnowledgeGraphNodeSchema>;

export const GraphEdgeRelationSchema = z.enum([
  'caused_by',
  'happened_at',
  'involves',
  'relates_to'
]);
export type GraphEdgeRelation = z.infer<typeof GraphEdgeRelationSchema>;

export const KnowledgeGraphEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  relation: GraphEdgeRelationSchema,
  weight: z.number().min(0).max(1).default(1),
  note: z.string().optional()
});
export type KnowledgeGraphEdge = z.infer<typeof KnowledgeGraphEdgeSchema>;

export const KnowledgeGraphSchema = z
  .object({
    schemaVersion: z.literal('1.0.0').default('1.0.0'),
    generatedAt: z.string().min(1),
    nodes: z.array(KnowledgeGraphNodeSchema),
    edges: z.array(KnowledgeGraphEdgeSchema)
  })
  .superRefine((graph, ctx) => {
    const nodeIds = new Set<string>();
    for (let i = 0; i < graph.nodes.length; i++) {
      const id = graph.nodes[i].id;
      if (nodeIds.has(id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['nodes', i, 'id'],
          message: `Duplicate knowledge graph node id: ${id}`
        });
      }
      nodeIds.add(id);
    }
    for (let i = 0; i < graph.edges.length; i++) {
      const edge = graph.edges[i];
      if (!nodeIds.has(edge.source)) {
        ctx.addIssue({
          code: 'custom',
          path: ['edges', i, 'source'],
          message: `Edge source node not found: ${edge.source}`
        });
      }
      if (!nodeIds.has(edge.target)) {
        ctx.addIssue({
          code: 'custom',
          path: ['edges', i, 'target'],
          message: `Edge target node not found: ${edge.target}`
        });
      }
    }
  });

export type KnowledgeGraph = z.infer<typeof KnowledgeGraphSchema>;
