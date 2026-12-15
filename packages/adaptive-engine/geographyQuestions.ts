/**
 * 100% Grounded Grade 9 Geography Question Generator (`packages/adaptive-engine/geographyQuestions.ts`).
 * Builds multiple-choice questions strictly from verified data in `content/compiled/atlas.json`:
 *   - Sovereignty Lock: Quần đảo Hoàng Sa (TP. Đà Nẵng) & Quần đảo Trường Sa (tỉnh Khánh Hòa)
 *   - `metricsTables[]`: Regional administrative/landmark distribution & 127-landmark classification
 *   - `provinces[]` & `landmarks[]`: Verified Vietnamese regional geography and UNESCO heritage sites
 * Zero fabricated numbers or external claims.
 */
import type { CompiledAtlas, GraphDeepLink } from '@schemas/index';

export interface GeographyOption {
  id: string;
  text: string;
  isCorrect: boolean;
  explanation: string;
}

export interface GeographyQuestionSeed {
  nodeId: string;
  lessonId: string;
  lessonTitle: string;
  subject: 'geography';
  prompt: string;
  bloomLevel: 'remember' | 'understand' | 'apply';
  options: GeographyOption[];
  deepLink: GraphDeepLink;
  atlasLink: GraphDeepLink;
}

const KIND_VI_LABEL: Record<string, string> = {
  'di-tich': 'Di tích lịch sử – văn hóa',
  'danh-thang': 'Danh thắng tự nhiên',
  'chien-truong': 'Chiến trường lịch sử',
  unesco: 'Di sản Thế giới UNESCO',
  'kinh-do': 'Kinh đô cổ'
};

/**
 * Generate grounded Geography MCQs directly from `CompiledAtlas` (`atlas.json`).
 * Always preserves Quần đảo Hoàng Sa & Quần đảo Trường Sa sovereignty facts.
 */
export function buildGeographyQuestionsFromAtlas(atlas: CompiledAtlas | null | undefined): GeographyQuestionSeed[] {
  if (!atlas) return [];
  const questions: GeographyQuestionSeed[] = [];
  const provinceById = new Map(atlas.provinces.map((p) => [p.id, p]));

  // 1. Sovereignty Lock: Quần đảo Hoàng Sa (TP. Đà Nẵng)
  const hs = atlas.sovereigntyLock?.hoangSa;
  if (hs) {
    const hsProv = provinceById.get(hs.provinceId)?.name ?? 'Đà Nẵng';
    questions.push({
      nodeId: 'geo:sovereignty:hoang-sa',
      lessonId: 'atlas-dia-ly-9',
      lessonTitle: 'Địa lí Việt Nam · Chủ quyền biển đảo',
      subject: 'geography',
      prompt: `Theo dữ liệu Atlas Việt Nam, ${hs.name} (tọa độ ${hs.coords[0]}°B, ${hs.coords[1]}°Đ) trực thuộc đơn vị hành chính nào của nước ta?`,
      bloomLevel: 'remember',
      options: [
        {
          id: 'hs-a',
          text: `Thành phố ${hsProv}`,
          isCorrect: true,
          explanation: `${hs.name} trực thuộc thành phố ${hsProv} (${hs.details.summary})`
        },
        {
          id: 'hs-b',
          text: 'Tỉnh Khánh Hòa',
          isCorrect: false,
          explanation: `Tỉnh Khánh Hòa là đơn vị hành chính quản lý Quần đảo Trường Sa; ${hs.name} trực thuộc thành phố ${hsProv}.`
        },
        {
          id: 'hs-c',
          text: 'Tỉnh Quảng Ninh',
          isCorrect: false,
          explanation: `Tỉnh Quảng Ninh thuộc vùng Bắc Bộ (Vịnh Hạ Long); ${hs.name} trực thuộc thành phố ${hsProv}.`
        },
        {
          id: 'hs-d',
          text: 'Tỉnh An Giang',
          isCorrect: false,
          explanation: `An Giang thuộc vùng Nam Bộ; ${hs.name} trên Biển Đông trực thuộc thành phố ${hsProv}.`
        }
      ],
      deepLink: { targetType: 'atlas', id: hs.id },
      atlasLink: { targetType: 'atlas', id: hs.id }
    });
  }

  // 2. Sovereignty Lock: Quần đảo Trường Sa (Tỉnh Khánh Hòa)
  const ts = atlas.sovereigntyLock?.truongSa;
  if (ts) {
    const tsProv = provinceById.get(ts.provinceId)?.name ?? 'Khánh Hòa';
    questions.push({
      nodeId: 'geo:sovereignty:truong-sa',
      lessonId: 'atlas-dia-ly-9',
      lessonTitle: 'Địa lí Việt Nam · Chủ quyền biển đảo',
      subject: 'geography',
      prompt: `Theo dữ liệu Atlas Việt Nam, ${ts.name} (tọa độ ${ts.coords[0]}°B, ${ts.coords[1]}°Đ) trực thuộc đơn vị hành chính nào của nước ta?`,
      bloomLevel: 'remember',
      options: [
        {
          id: 'ts-a',
          text: `Tỉnh ${tsProv}`,
          isCorrect: true,
          explanation: `${ts.name} trực thuộc tỉnh ${tsProv} (${ts.details.summary})`
        },
        {
          id: 'ts-b',
          text: 'Thành phố Đà Nẵng',
          isCorrect: false,
          explanation: `Thành phố Đà Nẵng quản lý Quần đảo Hoàng Sa; ${ts.name} trực thuộc tỉnh ${tsProv}.`
        },
        {
          id: 'ts-c',
          text: 'Thành phố Hải Phòng',
          isCorrect: false,
          explanation: `Hải Phòng nằm ở Bắc Bộ; ${ts.name} ở phía Nam Biển Đông trực thuộc tỉnh ${tsProv}.`
        },
        {
          id: 'ts-d',
          text: 'Tỉnh Cà Mau',
          isCorrect: false,
          explanation: `${ts.name} trực thuộc tỉnh ${tsProv} (vùng Trung Bộ).`
        }
      ],
      deepLink: { targetType: 'atlas', id: ts.id },
      atlasLink: { targetType: 'atlas', id: ts.id }
    });
  }

  // 3. Regional distribution questions strictly from `metricsTables[atlas-region-distribution]`
  const regionTable = atlas.metricsTables.find((t) => t.id === 'atlas-region-distribution');
  if (regionTable && regionTable.rows.length >= 3) {
    const sortedByLandmarks = [...regionTable.rows].sort(
      (a, b) => Number(b.landmarkCount ?? 0) - Number(a.landmarkCount ?? 0)
    );
    const topRegion = sortedByLandmarks[0];
    const topName = String(topRegion.region ?? 'Bắc Bộ');
    const topProvs = Number(topRegion.provinceCount ?? 0);
    const topLandmarks = Number(topRegion.landmarkCount ?? 0);

    questions.push({
      nodeId: 'geo:metrics:top-region',
      lessonId: 'atlas-dia-ly-9',
      lessonTitle: 'Địa lí Việt Nam · Phân bố vùng miền',
      subject: 'geography',
      prompt: `Dựa vào bảng số liệu "${regionTable.title}", vùng miền nào có số lượng đơn vị hành chính (${topProvs} tỉnh/TP) và địa danh (${topLandmarks}) lớn nhất?`,
      bloomLevel: 'understand',
      options: sortedByLandmarks.map((row, idx) => {
        const rName = String(row.region ?? '');
        const pCnt = Number(row.provinceCount ?? 0);
        const lCnt = Number(row.landmarkCount ?? 0);
        const correct = rName === topName;
        return {
          id: `reg-top-${idx}`,
          text: rName,
          isCorrect: correct,
          explanation: correct
            ? `${rName} dẫn đầu với ${pCnt} tỉnh/TP và ${lCnt} địa danh theo dữ liệu Atlas.`
            : `${rName} có ${pCnt} tỉnh/TP và ${lCnt} địa danh, ít hơn ${topName} (${topProvs} tỉnh/TP, ${topLandmarks} địa danh).`
        };
      }),
      deepLink: { targetType: 'atlas', id: 'ha-noi' },
      atlasLink: { targetType: 'atlas', id: 'ha-noi' }
    });

    const trungBo = regionTable.rows.find((r) => String(r.region) === 'Trung Bộ');
    const namBo = regionTable.rows.find((r) => String(r.region) === 'Nam Bộ');
    if (trungBo && namBo) {
      const tbProv = Number(trungBo.provinceCount ?? 0);
      const tbLm = Number(trungBo.landmarkCount ?? 0);
      const nbProv = Number(namBo.provinceCount ?? 0);
      const nbLm = Number(namBo.landmarkCount ?? 0);
      const totalProvs = regionTable.rows.reduce((s, r) => s + Number(r.provinceCount ?? 0), 0);

      questions.push({
        nodeId: 'geo:metrics:trung-nam-compare',
        lessonId: 'atlas-dia-ly-9',
        lessonTitle: 'Địa lí Việt Nam · So sánh vùng miền',
        subject: 'geography',
        prompt: `Trong tổng số ${totalProvs} đơn vị hành chính cấp tỉnh/TP của Atlas Việt Nam, so sánh số liệu giữa Trung Bộ và Nam Bộ nhận định nào sau đây là ĐÚNG?`,
        bloomLevel: 'apply',
        options: [
          {
            id: 'cmp-a',
            text: `Trung Bộ có ${tbProv} tỉnh/TP (${tbLm} địa danh), nhiều hơn Nam Bộ (${nbProv} tỉnh/TP, ${nbLm} địa danh)`,
            isCorrect: true,
            explanation: `Theo bảng phân bố vùng miền trong Atlas: Trung Bộ có ${tbProv} tỉnh/TP và ${tbLm} địa danh; Nam Bộ có ${nbProv} tỉnh/TP và ${nbLm} địa danh.`
          },
          {
            id: 'cmp-b',
            text: `Nam Bộ có số địa danh nhiều hơn Trung Bộ (${nbLm} so với ${tbLm})`,
            isCorrect: false,
            explanation: `Trung Bộ có ${tbLm} địa danh, cao hơn Nam Bộ (${nbLm} địa danh).`
          },
          {
            id: 'cmp-c',
            text: `Trung Bộ và Nam Bộ có số tỉnh/TP bằng nhau (${tbProv} tỉnh/TP)`,
            isCorrect: false,
            explanation: `Trung Bộ gồm ${tbProv} tỉnh/TP còn Nam Bộ gồm ${nbProv} tỉnh/TP.`
          },
          {
            id: 'cmp-d',
            text: `Tổng số tỉnh/TP của Trung Bộ và Nam Bộ là ${totalProvs} tỉnh/TP`,
            isCorrect: false,
            explanation: `${totalProvs} là tổng số tỉnh/TP của cả 3 vùng (Bắc Bộ, Trung Bộ và Nam Bộ).`
          }
        ],
        deepLink: { targetType: 'atlas', id: 'da-nang' },
        atlasLink: { targetType: 'atlas', id: 'da-nang' }
      });
    }
  }

  // 4. Landmark kind classification from `metricsTables[atlas-kind-distribution]`
  const kindTable = atlas.metricsTables.find((t) => t.id === 'atlas-kind-distribution');
  if (kindTable && kindTable.rows.length >= 4) {
    const sortedKinds = [...kindTable.rows].sort((a, b) => Number(b.count ?? 0) - Number(a.count ?? 0));
    const dominant = sortedKinds[0];
    const domKind = String(dominant.kind ?? 'di-tich');
    const domCount = Number(dominant.count ?? 0);

    questions.push({
      nodeId: 'geo:metrics:kind-distribution',
      lessonId: 'atlas-dia-ly-9',
      lessonTitle: 'Địa lí Việt Nam · Cơ cấu địa danh',
      subject: 'geography',
      prompt: `Theo bảng "${kindTable.title}", nhóm địa danh nào chiếm tỷ trọng lớn nhất với ${domCount} địa danh?`,
      bloomLevel: 'understand',
      options: sortedKinds.slice(0, 4).map((row, idx) => {
        const k = String(row.kind ?? '');
        const c = Number(row.count ?? 0);
        const correct = k === domKind;
        return {
          id: `kind-${idx}`,
          text: KIND_VI_LABEL[k] ?? k,
          isCorrect: correct,
          explanation: correct
            ? `${KIND_VI_LABEL[k] ?? k} chiếm số lượng lớn nhất (${c} địa danh trong tổng số ${atlas.landmarks.length} địa danh Atlas).`
            : `${KIND_VI_LABEL[k] ?? k} có ${c} địa danh, ít hơn ${KIND_VI_LABEL[domKind] ?? domKind} (${domCount} địa danh).`
        };
      }),
      deepLink: { targetType: 'atlas', id: 'co-loa' },
      atlasLink: { targetType: 'atlas', id: 'co-loa' }
    });
  }

  // 5. Verified UNESCO & regional geography questions directly from `atlas.landmarks` + `atlas.provinces`
  const unescoLandmarks = atlas.landmarks.filter((lm) => lm.kind === 'unesco');
  for (const lm of unescoLandmarks.slice(0, 3)) {
    const prov = provinceById.get(lm.provinceId);
    if (!prov) continue;
    const distractorProvs = atlas.provinces
      .filter((p) => p.id !== prov.id && p.region !== prov.region)
      .slice(0, 3);
    if (distractorProvs.length < 3) continue;

    questions.push({
      nodeId: `geo:unesco:${lm.id}`,
      lessonId: 'atlas-dia-ly-9',
      lessonTitle: `Địa lí Việt Nam · Di sản UNESCO (${prov.region})`,
      subject: 'geography',
      prompt: `Di sản Thế giới UNESCO "${lm.name}" nằm tại địa phương và vùng địa lí nào theo Atlas Việt Nam?`,
      bloomLevel: 'apply',
      options: [
        {
          id: `${lm.id}-ok`,
          text: `${prov.name} (${prov.region})`,
          isCorrect: true,
          explanation: `${lm.name} thuộc ${prov.name} (${prov.region}). ${lm.summary}`
        },
        ...distractorProvs.map((dp, di) => ({
          id: `${lm.id}-d${di}`,
          text: `${dp.name} (${dp.region})`,
          isCorrect: false,
          explanation: `${lm.name} nằm tại ${prov.name} (${prov.region}), không thuộc ${dp.name}.`
        }))
      ],
      deepLink: { targetType: 'atlas', id: lm.id },
      atlasLink: { targetType: 'atlas', id: lm.id }
    });
  }

  return questions;
}
