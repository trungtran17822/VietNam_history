// The heroes of the resistance wars (against France 1945–1954, against the United States 1954–1975) shown in the
// login page's photo reel. The data lives in content/heroes/login-heroes.json; this module validates it once and
// gives the UI typed records, labels and photo URLs. Every fact cites its source and every photo its licence.
import { z } from 'zod';
import raw from '../content/heroes/login-heroes.json';

const https = z.string().regex(/^https:\/\/\S+$/, 'Cần một đường dẫn HTTPS');

const PhotoSchema = z.object({
  caption: z.string().min(1),
  author: z.string().min(1),
  license: z.string().min(1),
  licenseUrl: https.optional(),
  source: https
});

const HeroSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  honorific: z.string().min(1).optional(),
  name: z.string().min(1),
  life: z.string().regex(/^\d{4}–\d{4}$/),
  war: z.enum(['chong-phap', 'chong-my']),
  year: z.number().int().min(1945).max(1975),
  deed: z.string().min(1).max(110),
  factSource: https,
  photo: PhotoSchema
});

export const LoginHeroesSchema = z.object({
  status: z.literal('draft_needs_hitl'),
  verifiedByHitl: z.boolean(),
  note: z.string(),
  heroes: z.array(HeroSchema).min(1)
});

export type LoginHero = z.infer<typeof HeroSchema>;
export type HeroWar = LoginHero['war'];

export const WAR_LABELS: Record<HeroWar, string> = {
  'chong-phap': 'Kháng chiến chống Pháp',
  'chong-my': 'Kháng chiến chống Mỹ'
};

/** The heroes in the order of the event each card recalls (oldest first). */
export const LOGIN_HEROES: readonly LoginHero[] = [...LoginHeroesSchema.parse(raw).heroes].sort((a, b) => a.year - b.year);

/** Served from frontend/public/assets/heroes/ (420 × 560 WebP, cropped 3:4). */
export const heroPhotoUrl = (id: string) => `./assets/heroes/${id}.webp`;

/** "Đại tướng Võ Nguyên Giáp" when the record has a title, else the bare name. */
export const heroFullName = (hero: Pick<LoginHero, 'honorific' | 'name'>) => (hero.honorific ? `${hero.honorific} ${hero.name}` : hero.name);
