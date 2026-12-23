import { describe, expect, it } from 'vitest';
import { nfc, parseJsonNfc } from './text';

// NFD forms: "Hồi" and "Lịch sử" with combining marks, and a key in NFD.
const NFD_HOI = 'Ho\u0302\u0300i';
const NFD_SU = 'Li\u0323ch su\u031b\u0309';

describe('parseJsonNfc', () => {
  it('gives the same value as nfc(JSON.parse(raw)) for NFD keys, values, arrays and nesting', () => {
    const raw = JSON.stringify({
      [NFD_SU]: [NFD_HOI, { title: `Trận Ngọc ${NFD_HOI}`, n: 3, ok: true, none: null }],
      multiline: `dòng 1\n${NFD_HOI}\t"trích"\\`,
    });
    const fast = parseJsonNfc(raw);
    expect(fast).toEqual(nfc(JSON.parse(raw)));
    expect(JSON.stringify(fast)).toBe(JSON.stringify(fast).normalize('NFC'));
    expect(Object.keys(fast as object)[0]).toBe('Lịch sử');
  });

  it('takes the safe path when a mark follows an escape or a \\u escape is present', () => {
    // "\n" + U+0301 would compose into an invalid "\ń" if the JSON text were normalised first.
    const afterEscape = JSON.stringify({ text: '\n\u0301x' });
    expect(parseJsonNfc(afterEscape)).toEqual(nfc(JSON.parse(afterEscape)));
    // A mark written as an escape is still normalised with its base letter.
    const escapedMark = '{"t":"Ho\\u0302\\u0300i"}';
    expect(parseJsonNfc(escapedMark)).toEqual({ t: 'Hồi' });
  });

  it('parses ordinary already-NFC store text unchanged', () => {
    const value = [{ id: 'ngoc-hoi-ha-hoi-1789', title: 'Trận Ngọc Hồi - Đống Đa', status: 'Đã dạy' }];
    expect(parseJsonNfc(JSON.stringify(value))).toEqual(value);
  });
});
