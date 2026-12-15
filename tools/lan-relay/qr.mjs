/**
 * Zero-dependency ISO/IEC 18004 QR Code Generator (Byte Mode, Versions 1–10, EC Level M).
 * Generates 100% offline, projector-ready SVG QR codes for Chạm Sử LAN Classroom Relay.
 */

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecLen) {
  let poly = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

// ISO/IEC 18004 Table 9 specs for Versions 1..10 at Error Correction Level M
const VERSION_SPECS_M = [
  null,
  { version: 1, totalData: 16, ecPerBlock: 10, groups: [[1, 16]], align: [] },
  { version: 2, totalData: 28, ecPerBlock: 16, groups: [[1, 28]], align: [6, 18] },
  { version: 3, totalData: 44, ecPerBlock: 26, groups: [[1, 44]], align: [6, 22] },
  { version: 4, totalData: 64, ecPerBlock: 18, groups: [[2, 32]], align: [6, 26] },
  { version: 5, totalData: 86, ecPerBlock: 24, groups: [[2, 43]], align: [6, 30] },
  { version: 6, totalData: 108, ecPerBlock: 16, groups: [[4, 27]], align: [6, 34] },
  { version: 7, totalData: 124, ecPerBlock: 18, groups: [[4, 31]], align: [6, 22, 38] },
  { version: 8, totalData: 154, ecPerBlock: 22, groups: [[2, 38], [2, 39]], align: [6, 24, 42] },
  { version: 9, totalData: 182, ecPerBlock: 22, groups: [[3, 36], [2, 37]], align: [6, 26, 46] },
  { version: 10, totalData: 216, ecPerBlock: 26, groups: [[4, 43], [1, 44]], align: [6, 28, 50] }
];

function selectVersion(byteLength) {
  for (let v = 1; v < VERSION_SPECS_M.length; v++) {
    const spec = VERSION_SPECS_M[v];
    const headerBits = 4 + (v <= 9 ? 8 : 16);
    const maxBytes = Math.floor((spec.totalData * 8 - headerBits) / 8);
    if (byteLength <= maxBytes) return spec;
  }
  throw new Error(`QR payload too long (${byteLength} bytes; max 213 bytes for V10-M)`);
}

function encodeDataCodewords(bytes, spec) {
  const bits = [];
  const pushBits = (val, count) => {
    for (let i = count - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  // Byte mode indicator (0100) + character count
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);

  const totalBits = spec.totalData * 8;
  const termLen = Math.min(4, totalBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i + b];
    codewords.push(byte);
  }

  let padToggle = 0;
  while (codewords.length < spec.totalData) {
    codewords.push(padToggle === 0 ? 0xec : 0x11);
    padToggle ^= 1;
  }
  return codewords;
}

function interleaveCodewords(dataCodewords, spec) {
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [blockCount, dataPerBlock] of spec.groups) {
    for (let b = 0; b < blockCount; b++) {
      const slice = dataCodewords.slice(offset, offset + dataPerBlock);
      offset += dataPerBlock;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
    }
  }

  const out = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const blk of ecBlocks) {
      out.push(blk[i]);
    }
  }
  return out;
}

function computeFormatBits(mask) {
  // EC Level M = 0b00
  const data = (0b00 << 3) | (mask & 0x7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

function maskCondition(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function placeFormatInfo(grid, size, mask) {
  const fmt = computeFormatBits(mask);
  const bit = (i) => ((fmt >>> i) & 1) === 1;

  // Copy 1: around top-left finder
  const tlCoords = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
  ];
  for (let idx = 0; idx < 15; idx++) {
    const [r, c] = tlCoords[idx];
    grid[r][c] = bit(14 - idx);
  }

  // Copy 2: bottom-left vertical (bits 14..8) + top-right horizontal (bits 7..0)
  for (let idx = 0; idx < 7; idx++) {
    grid[size - 1 - idx][8] = bit(14 - idx);
  }
  for (let idx = 0; idx < 8; idx++) {
    grid[8][size - 8 + idx] = bit(7 - idx);
  }
}

function evaluatePenalty(grid, size) {
  let penalty = 0;

  // Rule 1: 5+ consecutive same-color modules in rows & cols
  for (let r = 0; r < size; r++) {
    let runColor = grid[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (grid[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = grid[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = grid[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (grid[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = grid[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = grid[r][c];
      if (grid[r][c + 1] === v && grid[r + 1][c] === v && grid[r + 1][c + 1] === v) {
        penalty += 3;
      }
    }
  }

  // Rule 3: Finder-like 1:1:3:1:1 patterns with 4 light modules on either side
  const isPat = (arr, start) => {
    const a =
      arr[start] && !arr[start + 1] && arr[start + 2] && arr[start + 3] && arr[start + 4] &&
      !arr[start + 5] && arr[start + 6] && !arr[start + 7] && !arr[start + 8] && !arr[start + 9] && !arr[start + 10];
    const b =
      !arr[start] && !arr[start + 1] && !arr[start + 2] && !arr[start + 3] && arr[start + 4] &&
      !arr[start + 5] && arr[start + 6] && arr[start + 7] && arr[start + 8] && !arr[start + 9] && arr[start + 10];
    return a || b;
  };
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      if (isPat(grid[r], c)) penalty += 40;
    }
  }
  const colBuf = new Array(size);
  for (let c = 0; c < size; c++) {
    for (let r = 0; r < size; r++) colBuf[r] = grid[r][c];
    for (let r = 0; r <= size - 11; r++) {
      if (isPat(colBuf, r)) penalty += 40;
    }
  }

  // Rule 4: Balance of dark modules vs 50%
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c]) dark++;
    }
  }
  const pct = (dark * 100) / (size * size);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;
  return penalty;
}

/**
 * Generate a standard ISO/IEC 18004 QR boolean matrix for a UTF-8 string.
 * @param {string} text
 * @returns {{ version: number, size: number, mask: number, modules: boolean[][] }}
 */
export function generateQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text));
  const spec = selectVersion(bytes.length);
  const size = 17 + 4 * spec.version;

  const base = Array.from({ length: size }, () => new Array(size).fill(false));
  const isFunc = Array.from({ length: size }, () => new Array(size).fill(false));

  const setFunc = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    base[r][c] = dark;
    isFunc[r][c] = true;
  };

  // 1. Finder patterns (7x7) + 1-module white separators
  const drawFinder = (topR, topC) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = topC + dc;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inOuter &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // 2. Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // 3. Alignment patterns (V2..V10)
  for (const ar of spec.align) {
    for (const ac of spec.align) {
      if (isFunc[ar][ac]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunc(ar + dr, ac + dc, dark);
        }
      }
    }
  }

  // 4. Reserve format information modules & set mandatory Dark Module
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = size - 8; i < size; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  setFunc(4 * spec.version + 9, 8, true);

  // 5. Version information blocks (V7..V10)
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  // 6. Encode + interleave codewords and place data bits in zig-zag order
  const dataCodewords = encodeDataCodewords(bytes, spec);
  const allCodewords = interleaveCodewords(dataCodewords, spec);
  let bitIndex = 0;
  const totalPayloadBits = allCodewords.length * 8;
  let upward = true;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // Skip vertical timing column
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunc[r][c]) continue;
        let dark = false;
        if (bitIndex < totalPayloadBits) {
          const cw = allCodewords[bitIndex >>> 3];
          dark = ((cw >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex++;
        }
        base[r][c] = dark;
      }
    }
    upward = !upward;
  }

  // 7. Evaluate all 8 ISO masks and pick the lowest-penalty pattern
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestGrid = null;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = base.map((row, r) =>
      row.map((val, c) => (!isFunc[r][c] && maskCondition(mask, r, c) ? !val : val))
    );
    placeFormatInfo(candidate, size, mask);
    const penalty = evaluatePenalty(candidate, size);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestGrid = candidate;
    }
  }

  return { version: spec.version, size, mask: bestMask, modules: bestGrid };
}

/**
 * Render a crisp standalone SVG QR Code with a 4-module quiet zone (zero external assets).
 * @param {string} text
 * @param {{ darkColor?: string, lightColor?: string, quietZone?: number, sizePx?: number }} [options]
 * @returns {string}
 */
export function renderQrSvg(text, options = {}) {
  const darkColor = options.darkColor ?? '#0A2920';
  const lightColor = options.lightColor ?? '#FFFFFF';
  const quietZone = options.quietZone ?? 4;
  const sizePx = options.sizePx ?? 320;
  const { size, modules } = generateQrMatrix(text);
  const viewSize = size + quietZone * 2;

  const pathParts = [];
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!modules[r][c]) {
        c++;
        continue;
      }
      const startC = c;
      while (c < size && modules[r][c]) c++;
      const runWidth = c - startC;
      pathParts.push(`M${startC + quietZone},${r + quietZone}h${runWidth}v1h-${runWidth}z`);
    }
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" ` +
    `width="${sizePx}" height="${sizePx}" role="img" aria-label="Mã QR truy cập lớp học Chạm Sử" ` +
    `shape-rendering="crispEdges">` +
    `<rect width="100%" height="100%" fill="${lightColor}"/>` +
    `<path fill="${darkColor}" d="${pathParts.join('')}"/>` +
    `</svg>`
  );
}
