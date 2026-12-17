/**
 * Dev Debug HUD — hidden by default, activated ONLY when `?debug=1` is present in URL.
 * Displays live FPS, Render state (ACTIVE / IDLE 0% GPU), JS Heap, Offline Cache status,
 * Edge-AI Worker status slot, and instant Tier 1 / 2 / 3 adaptive rendering switcher.
 */
import { useEffect, useState } from 'react';
import {
  getTierOverride,
  probeHardware,
  setTierOverride,
  subscribeTierOverride,
  type HardwareProfile,
  type HardwareTier
} from '@packages/hardware-probe/index';
import {
  getMotionTelemetry,
  subscribeMotionTelemetry,
  type MotionTelemetrySnapshot
} from '@packages/motion-engine/index';
import {
  clearEdgeAiModelCache,
  getEdgeAiModelCacheStatus,
  isWebGpuEmbeddingsEnabled,
  setWebGpuEmbeddingsEnabled
} from '@packages/edge-ai/onnxEmbeddingRunner';

type PerformanceWithMemory = Performance & {
  memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
};

export function isDebugHudRequested(): boolean {
  if (typeof window === 'undefined') return false;
  const check = (qs: string) => new URLSearchParams(qs.startsWith('?') ? qs.slice(1) : qs).get('debug') === '1';
  if (window.location.search && check(window.location.search)) return true;
  const hash = window.location.hash ?? '';
  const idx = hash.indexOf('?');
  return idx >= 0 && check(hash.slice(idx));
}

export function DevDebugHud() {
  const [profile, setProfile] = useState<HardwareProfile | null>(null);
  const [override, setOverride] = useState<HardwareTier | null>(() => getTierOverride());
  const [telemetry, setTelemetry] = useState<MotionTelemetrySnapshot>(() => getMotionTelemetry());
  const [heapText, setHeapText] = useState<string>('N/A');
  // Auto-minimize into a compact touch pill on mobile viewports (< 768px) so primary controls stay unobstructed
  const [minimized, setMinimized] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [webgpuOptIn, setWebgpuOptIn] = useState<boolean>(() => isWebGpuEmbeddingsEnabled());
  const [modelCacheLabel, setModelCacheLabel] = useState<string>('0 file');

  const refreshModelCache = () => {
    void getEdgeAiModelCacheStatus().then((st) => {
      setModelCacheLabel(`${st.cachedFiles} file (${st.approxMB} MB)`);
    });
  };

  useEffect(() => {
    refreshModelCache();
  }, []);

  useEffect(() => {
    let mounted = true;
    probeHardware().then((p) => {
      if (mounted) setProfile(p);
    });
    const unsubTier = subscribeTierOverride((t) => setOverride(t));
    const unsubMotion = subscribeMotionTelemetry((snap) => setTelemetry(snap));

    const updateHeap = () => {
      const mem = (performance as PerformanceWithMemory).memory;
      if (mem) {
        const usedMB = (mem.usedJSHeapSize / (1024 * 1024)).toFixed(1);
        const limitMB = (mem.jsHeapSizeLimit / (1024 * 1024)).toFixed(0);
        setHeapText(`${usedMB} / ${limitMB} MB`);
      } else {
        setHeapText('Không hỗ trợ trình duyệt');
      }
    };
    updateHeap();
    const timer = window.setInterval(updateHeap, 1500);
    return () => {
      mounted = false;
      unsubTier();
      unsubMotion();
      window.clearInterval(timer);
    };
  }, []);

  const activeTier: HardwareTier = override ?? profile?.detectedTier ?? telemetry.tier;

  if (minimized) {
    return (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        aria-label="Mở bảng thông số Dev Debug HUD"
        className="dev-debug-hud no-print fixed bottom-3 left-3 z-[var(--z-hud)] inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#C59B47] bg-[#0A2920] px-3.5 py-2 font-body text-xs font-semibold text-white shadow-lg"
      >
        HUD · T{activeTier}
      </button>
    );
  }

  return (
    <aside
      aria-label="Dev Debug HUD"
      className="dev-debug-hud no-print fixed bottom-3 left-3 z-[var(--z-hud)] w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-[#C59B47] bg-[#0A2920]/96 p-3 font-body text-[11px] text-white shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-white/15 pb-1.5">
        <span className="font-bold tracking-wide text-[#E6C77A]">CHẠM SỬ · DEV HUD</span>
        <button
          type="button"
          className="rounded px-1.5 py-0.5 text-white/80 hover:bg-white/10 hover:text-white"
          onClick={() => setMinimized(true)}
        >
          Thu gọn
        </button>
      </div>

      <dl className="mt-2 space-y-1">
        <div className="flex justify-between gap-2">
          <dt className="text-white/70">Render State:</dt>
          <dd className={telemetry.renderState === 'ACTIVE' ? 'font-bold text-emerald-300' : 'font-bold text-amber-200'}>
            {telemetry.renderState}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-white/70">Live FPS / Draws:</dt>
          <dd className="tabular-nums">
            {telemetry.fps} FPS · {telemetry.drawCalls} calls
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-white/70">Detected Tier:</dt>
          <dd>
            Tier {profile?.detectedTier ?? '?'} ({profile ? `${profile.probeDurationMs}ms` : '…'})
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-white/70">JS Heap:</dt>
          <dd className="tabular-nums">{heapText}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-white/70">Offline Cache:</dt>
          <dd className="truncate text-right">{telemetry.offlineCacheStatus}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-white/70">Edge-AI Worker:</dt>
          <dd
            className={`truncate text-right font-semibold ${
              telemetry.edgeAiWorkerStatus.includes('ACTIVE') ? 'text-emerald-300' : 'text-sky-200'
            }`}
          >
            {telemetry.edgeAiWorkerStatus}
          </dd>
        </div>
      </dl>

      <div className="mt-2.5 border-t border-white/15 pt-2">
        <p className="mb-1 text-[10px] uppercase tracking-wider text-white/70">Chuyển nhanh Adaptive Tier</p>
        <div className="grid grid-cols-4 gap-1">
          {([1, 2, 3] as HardwareTier[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTierOverride(t)}
              className={`rounded border px-2 py-1 text-center font-bold transition-colors ${
                activeTier === t
                  ? 'border-[#E6C77A] bg-[#C59B47] text-[#0A2920]'
                  : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              T{t}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setTierOverride(null)}
            className={`rounded border px-1.5 py-1 text-center font-semibold ${
              override === null
                ? 'border-emerald-300 bg-emerald-900/70 text-emerald-100'
                : 'border-white/25 bg-white/10 text-white/80 hover:bg-white/20'
            }`}
          >
            Auto
          </button>
        </div>
      </div>

      <div className="mt-2.5 border-t border-white/15 pt-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] uppercase tracking-wider text-white/70">WebGPU ONNX Embed</span>
          <button
            type="button"
            onClick={() => {
              const next = setWebGpuEmbeddingsEnabled(!webgpuOptIn);
              setWebgpuOptIn(next);
            }}
            className={`rounded border px-2 py-0.5 text-[10px] font-bold ${
              webgpuOptIn
                ? 'border-emerald-300 bg-emerald-800 text-white'
                : 'border-white/25 bg-white/10 text-white/80'
            }`}
          >
            {webgpuOptIn ? 'ON (Tier 1)' : 'OFF (Hybrid Int8)'}
          </button>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="text-[10px] text-white/70">Model Cache: {modelCacheLabel}</span>
          <button
            type="button"
            onClick={() => {
              void clearEdgeAiModelCache().then(() => refreshModelCache());
            }}
            className="rounded border border-amber-300/50 bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-white/20"
          >
            Xóa cache model Edge-AI
          </button>
        </div>
      </div>
    </aside>
  );
}
