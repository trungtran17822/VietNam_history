import { z } from 'zod';

export const LatLonSchema = z.tuple([
  z.number().min(-90).max(90),
  z.number().min(-180).max(180)
]);
export type LatLon = z.infer<typeof LatLonSchema>;

export const AtlasSourceSchema = z.object({
  title: z.string().min(1),
  url: z.string().min(1),
  license: z.string().min(1)
});
export type AtlasSource = z.infer<typeof AtlasSourceSchema>;

export const AtlasBattleEventSchema = z.object({
  period: z.string().min(1),
  name: z.string().min(1),
  detail: z.string().min(1)
});
export type AtlasBattleEvent = z.infer<typeof AtlasBattleEventSchema>;

export const LandmarkKindSchema = z.enum([
  'chien-truong',
  'kinh-do',
  'unesco',
  'di-tich',
  'danh-thang'
]);
export type LandmarkKind = z.infer<typeof LandmarkKindSchema>;

export const AtlasLandmarkSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  kind: LandmarkKindSchema,
  aliases: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  provinceId: z.string().min(1),
  coords: LatLonSchema,
  era: z.string().optional(),
  summary: z.string().min(1),
  qid: z.string().optional(),
  lessonIds: z.array(z.string()).optional(),
  sources: z.array(AtlasSourceSchema).min(1),
  illustrative: z.boolean().optional(),
  heritageYear: z.string().optional(),
  battles: z.array(AtlasBattleEventSchema).optional(),
  realPhotos: z.array(z.string()).optional(),
  priority: z.number().int().min(1).max(5),
  clusterGroup: z.string().min(1)
});
export type AtlasLandmark = z.infer<typeof AtlasLandmarkSchema>;

export const AtlasProvinceSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  type: z.enum(['tinh', 'thanh-pho']),
  region: z.enum(['Bắc Bộ', 'Trung Bộ', 'Nam Bộ']),
  label: LatLonSchema.optional()
});
export type AtlasProvince = z.infer<typeof AtlasProvinceSchema>;

export const IslandPointSchema = z.object({
  qid: z.string().optional(),
  name: z.string().min(1),
  coords: LatLonSchema
});
export type IslandPoint = z.infer<typeof IslandPointSchema>;

export const SovereigntyArchipelagoDetailSchema = z.object({
  summary: z.string().min(1),
  heritageYear: z.string().min(1),
  battles: z.array(AtlasBattleEventSchema).min(1),
  sources: z.array(AtlasSourceSchema).min(1),
  realPhotos: z.array(z.string())
});

export const HoangSaLockSchema = z.object({
  id: z.literal('hoang-sa'),
  name: z.literal('Quần đảo Hoàng Sa'),
  provinceId: z.literal('da-nang'),
  coords: z.tuple([
    z.number().min(15.5).max(17.5),
    z.number().min(111.0).max(113.0)
  ]),
  islands: z.array(IslandPointSchema).min(1),
  details: SovereigntyArchipelagoDetailSchema
});

export const TruongSaLockSchema = z.object({
  id: z.literal('truong-sa'),
  name: z.literal('Quần đảo Trường Sa'),
  provinceId: z.literal('khanh-hoa'),
  coords: z.tuple([
    z.number().min(6.0).max(12.5),
    z.number().min(111.0).max(117.5)
  ]),
  islands: z.array(IslandPointSchema).min(1),
  details: SovereigntyArchipelagoDetailSchema
});

/**
 * Mandatory Sovereignty Lock: Quần đảo Hoàng Sa & Quần đảo Trường Sa MUST exist
 * with exact Vietnamese NFC names, province jurisdiction, and verified coordinates.
 */
export const SovereigntyLockSchema = z.object({
  enforced: z.literal(true),
  hoangSa: HoangSaLockSchema,
  truongSa: TruongSaLockSchema
});
export type SovereigntyLock = z.infer<typeof SovereigntyLockSchema>;

export const AtlasGeoLayerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  sourcePath: z.string().min(1),
  format: z.enum(['topojson', 'geojson', 'raster_webp', 'illustration_manifest']),
  attribution: z.string().min(1)
});
export type AtlasGeoLayer = z.infer<typeof AtlasGeoLayerSchema>;

export const AtlasMetricsTableSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  columns: z.array(z.string().min(1)).min(2),
  rows: z.array(z.record(z.string(), z.union([z.string(), z.number()]))),
  source: z.string().min(1),
  status: z.enum(['verified', 'draft_needs_hitl']).default('verified')
});
export type AtlasMetricsTable = z.infer<typeof AtlasMetricsTableSchema>;

export const AtlasSchema = z.object({
  schemaVersion: z.literal('1.0.0').default('1.0.0'),
  generatedFrom: z.string().min(1),
  attribution: z.string().includes('OpenStreetMap'),
  provinces: z.array(AtlasProvinceSchema).min(34),
  landmarks: z.array(AtlasLandmarkSchema).min(70),
  geoLayers: z.array(AtlasGeoLayerSchema).optional(),
  metricsTables: z.array(AtlasMetricsTableSchema),
  sovereigntyLock: SovereigntyLockSchema
});

export type CompiledAtlas = z.infer<typeof AtlasSchema>;
