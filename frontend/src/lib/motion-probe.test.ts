import { describe, expect, it } from 'vitest';
import { classifyHardware } from '@packages/hardware-probe/index';
import { clusterViewportMarkers } from '@packages/motion-engine/index';

describe('hardware-probe & motion-engine', () => {
  it('classifies Tier 1, Tier 2, and Tier 3 accurately with Vietnamese reasons', () => {
    const t1 = classifyHardware({
      webgl2: true,
      maxTextureSize: 8192,
      softwareRenderer: false,
      webgpu: true,
      deviceMemoryGB: 8,
      hardwareConcurrency: 8,
      effectiveConnectionType: '4g',
      prefersReducedMotion: false,
      initialFps: 60
    });
    expect(t1.tier).toBe(1);
    expect(t1.reasons.length).toBeGreaterThan(0);

    const t2 = classifyHardware({
      webgl2: true,
      maxTextureSize: 4096,
      softwareRenderer: false,
      webgpu: false,
      deviceMemoryGB: 4,
      hardwareConcurrency: 4,
      effectiveConnectionType: '3g',
      prefersReducedMotion: false,
      initialFps: 35
    });
    expect(t2.tier).toBe(2);
    expect(t2.reasons.length).toBeGreaterThanOrEqual(2);

    const t3 = classifyHardware({
      webgl2: false,
      maxTextureSize: 0,
      softwareRenderer: true,
      webgpu: false,
      deviceMemoryGB: 2,
      hardwareConcurrency: 2,
      effectiveConnectionType: '2g',
      prefersReducedMotion: true,
      initialFps: 12
    });
    expect(t3.tier).toBe(3);
    expect(t3.reasons.length).toBeGreaterThanOrEqual(3);

    // Software WebGL (e.g. SwiftShader on headless CI) keeps WebGL2 <canvas> alive in Tier 2
    const t2SwiftShader = classifyHardware({
      webgl2: true,
      maxTextureSize: 4096,
      softwareRenderer: true,
      webgpu: false,
      deviceMemoryGB: null,
      hardwareConcurrency: 2,
      effectiveConnectionType: '4g',
      prefersReducedMotion: false,
      initialFps: 14
    });
    expect(t2SwiftShader.tier).toBe(2);
    expect(t2SwiftShader.reasons.length).toBeGreaterThanOrEqual(2);
  });

  it('culls out-of-viewport Atlas markers and clusters overlapping ones by priority', () => {
    const res = clusterViewportMarkers(
      [
        { id: 'thang-long', x: 120, y: 120, priority: 5 },
        { id: 'van-mieu', x: 130, y: 126, priority: 4 },
        { id: 'hue', x: 260, y: 310, priority: 5 },
        { id: 'offscreen', x: 1400, y: 1400, priority: 3 }
      ],
      { width: 400, height: 600, margin: 40 },
      36
    );
    expect(res.visibleIds.has('offscreen')).toBe(false);
    expect(res.visibleIds.has('thang-long')).toBe(true);
    expect(res.clusters).toHaveLength(1);
    expect(res.clusters[0].id).toBe('thang-long');
    expect(res.clusters[0].ids).toEqual(['thang-long', 'van-mieu']);
  });
});
