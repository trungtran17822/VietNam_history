import { describe, expect, it } from 'vitest';
import { classifyRenderer, degrade, profileFor, withChoice } from './device';

describe('classifyRenderer', () => {
  it('spots software rasterisers', () => {
    expect(classifyRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))')).toBe('software');
    expect(classifyRenderer('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe('software');
    expect(classifyRenderer('Mesa OffScreen')).toBe('software');
  });
  it('spots weak GPUs', () => {
    expect(classifyRenderer('ANGLE (ARM, Mali-T720)')).toBe('weak');
    expect(classifyRenderer('ANGLE (Qualcomm, Adreno (TM) 308)')).toBe('weak');
    expect(classifyRenderer('Intel(R) HD Graphics 4000')).toBe('weak');
  });
  it('accepts normal GPUs and treats an empty string as unknown', () => {
    expect(classifyRenderer('ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11)')).toBe('ok');
    expect(classifyRenderer('Apple M2')).toBe('ok');
    expect(classifyRenderer('')).toBe('unknown');
  });
});

describe('profileFor', () => {
  it('starts software devices low with fewer models and no shadows', () => {
    const p = profileFor('software', 'SwiftShader', 2);
    expect(p).toMatchObject({ quality: 'low', density: 0.55, pixelRatio: 1, shadows: false });
  });
  it('keeps normal GPUs high but caps the pixel ratio at 1.5', () => {
    expect(profileFor('ok', 'NVIDIA', 3)).toMatchObject({ quality: 'high', density: 1, pixelRatio: 1.5, shadows: true });
    expect(profileFor('ok', 'NVIDIA', 1)).toMatchObject({ pixelRatio: 1 });
  });
  it('survives a nonsense pixel ratio', () => {
    expect(profileFor('ok', 'NVIDIA', Number.NaN).pixelRatio).toBe(1);
  });
});

describe('withChoice', () => {
  it('lets the user pick low on any device', () => {
    expect(withChoice(profileFor('ok', 'NVIDIA', 2), 'low')).toMatchObject({ quality: 'low', density: 0.75, shadows: false });
  });
  it('does not force high on a software rasteriser', () => {
    expect(withChoice(profileFor('software', 'SwiftShader', 2), 'high').quality).toBe('low');
  });
  it('restores the full table on a normal GPU', () => {
    expect(withChoice(profileFor('ok', 'NVIDIA', 2), 'high')).toMatchObject({ quality: 'high', density: 1, shadows: true });
  });
});

describe('degrade', () => {
  it('steps down density, then quality, then density again, then stops', () => {
    const steps = [];
    let p = profileFor('ok', 'NVIDIA', 2);
    for (let next = degrade(p); next; next = degrade(p)) { p = next; steps.push(`${p.quality}:${p.density}`); }
    expect(steps).toEqual(['high:0.75', 'low:0.75', 'low:0.55']);
    expect(degrade(p)).toBeNull();
  });
});
