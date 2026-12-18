/**
 * Real-Device 15-Second Benchmark Runner (`?bench=1`, 100% lazy-loaded, Zero-PII).
 * Runs directly on student phones, iPads, or Snapdragon laptops without DevTools:
 *   - Collects real HardwareProfile (Tier, WebGL2/WebGPU, MAX_TEXTURE_SIZE, RAM, CPU cores, viewport, UA summary)
 *   - Phase A: Frame rate & frame-time p95 under GPU-composited interaction load
 *   - Phase B: Demand Rendering settlement to `IDLE 0% GPU`
 *   - Phase C: Edge-AI Dedicated Worker startup + 10 real Vietnamese Grade 9 queries (p50/p95)
 *   - Phase D: `ResourceArbiter` Worker release (`TERMINATED (0MB)`) & JS Heap measurement
 * Exports `.json` / `.md` directly on device or submits to LAN Relay (`POST /api/benchmark/submit`).
 */
import { useState } from 'react';
import { probeHardware, type HardwareProfile } from '@packages/hardware-probe/index';
import { DemandRenderController, getMotionTelemetry } from '@packages/motion-engine/index';
import { resourceArbiter } from '@packages/motion-engine/resourceArbiter';
import { workerClient } from '@packages/edge-ai/workerClient';

type PerformanceWithMemory = Performance & {
  memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number };
};

export interface DeviceBenchmarkReport {
  schemaVersion: '1.0.0';
  timestamp: string;
  zeroPii: true;
  userAgentSummary: string;
  viewport: { width: number; height: number; dpr: number };
  hardware: HardwareProfile;
  phases: {
    renderLoop: {
      durationMs: number;
      framesMeasured: number;
      avgFps: number;
      minFps: number;
      frameTimeP50Ms: number;
      frameTimeP95Ms: number;
      framesAtOrAbove30FpsPct: number;
    };
    demandIdle: {
      idleSettlementMs: number;
      reachedIdleZeroGpu: boolean;
    };
    edgeAiWorker: {
      coldStartMs: number;
      queryCount: number;
      queryP50Ms: number;
      queryP95Ms: number;
      queryMaxMs: number;
      avgHits: number;
    };
    ramMultiplexing: {
      workerReleaseMs: number;
      statusAfterAcquire: string;
      heapBeforeMB: number | null;
      heapAfterMB: number | null;
      heapLimitMB: number | null;
    };
  };
}

const BENCHMARK_QUERIES = [
  'Chính sách kinh tế mới NEP năm 1921 của Lênin',
  'Thành tựu công nghiệp hoá Liên Xô đến năm 1937',
  'Chính sách mới New Deal của Tổng thống Ru-dơ-ven 1929 1933',
  'Phong trào Ngũ Tứ ở Trung Quốc 1919',
  'Đấu tranh bất bạo động của M. Gan-đi ở Ấn Độ',
  'Trận phản công Xta-lin-grát bước ngoặt Chiến tranh thế giới thứ hai',
  'Quần đảo Hoàng Sa trực thuộc thành phố Đà Nẵng',
  'Quần đảo Trường Sa trực thuộc tỉnh Khánh Hòa',
  'Chiến thắng lịch sử Điện Biên Phủ 1954',
  'Chiến dịch Hồ Chí Minh 30-4-1975 thống nhất đất nước'
];

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function summarizeUserAgent(): string {
  if (typeof navigator === 'undefined') return 'Unknown';
  const ua = navigator.userAgent;
  const os = /iPad/i.test(ua)
    ? 'iPadOS'
    : /iPhone/i.test(ua)
      ? 'iOS'
      : /Android/i.test(ua)
        ? 'Android'
        : /Windows/i.test(ua)
          ? 'Windows'
          : /Macintosh|Mac OS/i.test(ua)
            ? 'macOS'
            : /Linux/i.test(ua)
              ? 'Linux'
              : 'OtherOS';
  const arch = /ARM64|aarch64|Snapdragon|Qualcomm/i.test(ua) ? 'ARM64/Snapdragon' : 'Standard';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Safari\//i.test(ua)
        ? 'Safari'
        : /Firefox\//i.test(ua)
          ? 'Firefox'
          : 'Browser';
  return `${os} · ${browser} (${arch})`;
}

function readHeapMB(): { used: number | null; limit: number | null } {
  const mem = (performance as PerformanceWithMemory).memory;
  if (!mem) return { used: null, limit: null };
  return {
    used: Number((mem.usedJSHeapSize / (1024 * 1024)).toFixed(2)),
    limit: Number((mem.jsHeapSizeLimit / (1024 * 1024)).toFixed(0))
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function formatReportMarkdown(r: DeviceBenchmarkReport): string {
  return `# Chạm Sử — Real-Device Benchmark Report (Zero-PII)

- **Timestamp**: \`${r.timestamp}\`
- **Platform**: ${r.userAgentSummary}
- **Viewport**: ${r.viewport.width}×${r.viewport.height} (DPR ${r.viewport.dpr})
- **Hardware Tier**: **Tier ${r.hardware.detectedTier}** (WebGL2=${r.hardware.webgl2 ? 'YES' : 'NO'}, WebGPU=${r.hardware.webgpu ? 'YES' : 'NO'}, MAX_TEXTURE_SIZE=${r.hardware.maxTextureSize}, RAM=${r.hardware.deviceMemoryGB ?? 'N/A'} GB, CPU=${r.hardware.hardwareConcurrency} cores)

| Pha đo | Chỉ số chính | Kết quả thực đo |
| --- | --- | --- |
| **(a) Render Loop (${(r.phases.renderLoop.durationMs / 1000).toFixed(1)}s)** | Avg FPS / Frame-time p50 & p95 | **${r.phases.renderLoop.avgFps} FPS** (min ${r.phases.renderLoop.minFps} FPS) · p50=${r.phases.renderLoop.frameTimeP50Ms} ms · p95=${r.phases.renderLoop.frameTimeP95Ms} ms · \`>= 30 FPS\`: ${r.phases.renderLoop.framesAtOrAbove30FpsPct}% |
| **(b) Demand Rendering Idle** | Thời gian hạ về \`IDLE 0% GPU\` | **${r.phases.demandIdle.idleSettlementMs} ms** (IDLE=${r.phases.demandIdle.reachedIdleZeroGpu ? 'YES' : 'NO'}) |
| **(c) Edge-AI Worker (10 truy vấn)** | Cold-start / p50 / p95 / max | Cold-start **${r.phases.edgeAiWorker.coldStartMs} ms** · p50=**${r.phases.edgeAiWorker.queryP50Ms} ms** · p95=**${r.phases.edgeAiWorker.queryP95Ms} ms** · max=${r.phases.edgeAiWorker.queryMaxMs} ms |
| **(d) RAM Time-Multiplexing** | Xả Worker & JS Heap | Release **${r.phases.ramMultiplexing.workerReleaseMs} ms** -> \`${r.phases.ramMultiplexing.statusAfterAcquire}\` · Heap: ${r.phases.ramMultiplexing.heapBeforeMB ?? 'N/A'} -> ${r.phases.ramMultiplexing.heapAfterMB ?? 'N/A'} MB |
`;
}

export function DeviceBenchmarkPanel() {
  const [open, setOpen] = useState(true);
  const [running, setRunning] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState('Sẵn sàng chạy bài đo chuẩn 15 giây (4 pha)');
  const [progressPct, setProgressPct] = useState(0);
  const [report, setReport] = useState<DeviceBenchmarkReport | null>(null);
  const [submitStatus, setSubmitStatus] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  const runBenchmark = async () => {
    if (running) return;
    setRunning(true);
    setSubmitStatus('');
    setReport(null);
    setProgressPct(5);

    try {
      // 0. Collect real HardwareProfile
      setPhaseLabel('Khởi tạo & đo hồ sơ phần cứng thực (Hardware Probe)…');
      const hardware = await probeHardware();
      setProgressPct(12);

      // Phase A & B: Real DemandRenderController 5-second frame-time measurement + IDLE 0% GPU settlement
      setPhaseLabel('Pha 1/4: Đo tốc độ khung hình & frame-time p95 (5 giây)…');
      const deltas: number[] = [];
      const loopDurationTargetMs = 5000;
      const loopStart = performance.now();
      let idleRequestedAt = 0;

      await new Promise<void>((resolve) => {
        let last = performance.now();
        const ctrl = new DemandRenderController({
          id: 'device-benchmark-loop',
          tier: hardware.detectedTier,
          onFrame: (_dtSec, nowMs) => {
            const dt = nowMs - last;
            last = nowMs;
            if (dt > 0 && dt < 1000) deltas.push(dt);
            const elapsed = nowMs - loopStart;
            setProgressPct(12 + Math.min(35, Math.round((elapsed / loopDurationTargetMs) * 35)));
            if (elapsed >= loopDurationTargetMs) {
              idleRequestedAt = performance.now();
              window.setTimeout(() => {
                ctrl.destroy();
                resolve();
              }, 80);
              return false; // Immediately request IDLE 0% GPU
            }
            return true;
          }
        });
        ctrl.requestRender();
      });

      const actualLoopMs = Math.round(performance.now() - loopStart);
      const sortedDeltas = [...deltas].sort((a, b) => a - b);
      const avgDt = deltas.length ? deltas.reduce((s, d) => s + d, 0) / deltas.length : 16.7;
      const maxDt = sortedDeltas[sortedDeltas.length - 1] ?? 16.7;
      const framesAtOrAbove30 = deltas.filter((d) => d <= 34).length;

      // Phase B: Verify Demand Rendering Idle Settlement
      setPhaseLabel('Pha 2/4: Đo thời gian hạ về IDLE 0% GPU (Demand Rendering)…');
      setProgressPct(58);
      const idleSettlementMs = Math.max(1, Math.round(performance.now() - (idleRequestedAt || loopStart)));
      const reachedIdleZeroGpu = getMotionTelemetry().renderState === 'IDLE 0% GPU';
      setProgressPct(65);

      // Phase C: Dedicated Edge-AI Worker cold-start + 10 Vietnamese curriculum queries
      setPhaseLabel('Pha 3/4: Đo khởi chạy Edge-AI Worker + 10 truy vấn Tier 1…');
      workerClient.configure({ indexUrl: `${import.meta.env.BASE_URL}compiled/semantic-index.json` });
      const coldStartT0 = performance.now();
      const firstRes = await workerClient.querySemantic(BENCHMARK_QUERIES[0], 4);
      const coldStartMs = Number((performance.now() - coldStartT0).toFixed(2));

      const queryLatencies: number[] = [];
      let totalHits = firstRes.hits.length;
      for (let i = 0; i < BENCHMARK_QUERIES.length; i++) {
        const qT0 = performance.now();
        const res = await workerClient.querySemantic(BENCHMARK_QUERIES[i], 4);
        queryLatencies.push(performance.now() - qT0);
        totalHits += res.hits.length;
        setProgressPct(65 + Math.round(((i + 1) / BENCHMARK_QUERIES.length) * 22));
      }
      queryLatencies.sort((a, b) => a - b);

      // Phase D: ResourceArbiter Worker termination (TERMINATED 0MB) + JS Heap
      setPhaseLabel('Pha 4/4: Đo xả Worker về TERMINATED (0MB) & bộ nhớ JS Heap…');
      const heapBefore = readHeapMB();
      const releaseT0 = performance.now();
      resourceArbiter.acquireMediaSlot('device-benchmark-slot');
      await sleep(250);
      const workerReleaseMs = Number((performance.now() - releaseT0).toFixed(2));
      const statusAfterAcquire = getMotionTelemetry().edgeAiWorkerStatus;
      resourceArbiter.releaseMediaSlot('device-benchmark-slot');
      const heapAfter = readHeapMB();
      setProgressPct(100);

      const finalReport: DeviceBenchmarkReport = {
        schemaVersion: '1.0.0',
        timestamp: new Date().toISOString(),
        zeroPii: true,
        userAgentSummary: summarizeUserAgent(),
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
          dpr: Number((window.devicePixelRatio || 1).toFixed(2))
        },
        hardware,
        phases: {
          renderLoop: {
            durationMs: actualLoopMs,
            framesMeasured: deltas.length,
            avgFps: Math.round(1000 / Math.max(1, avgDt)),
            minFps: Math.max(1, Math.round(1000 / Math.max(1, maxDt))),
            frameTimeP50Ms: percentile(sortedDeltas, 50),
            frameTimeP95Ms: percentile(sortedDeltas, 95),
            framesAtOrAbove30FpsPct: deltas.length ? Number(((framesAtOrAbove30 / deltas.length) * 100).toFixed(1)) : 0
          },
          demandIdle: {
            idleSettlementMs,
            reachedIdleZeroGpu
          },
          edgeAiWorker: {
            coldStartMs,
            queryCount: BENCHMARK_QUERIES.length,
            queryP50Ms: percentile(queryLatencies, 50),
            queryP95Ms: percentile(queryLatencies, 95),
            queryMaxMs: Number((queryLatencies[queryLatencies.length - 1] ?? 0).toFixed(2)),
            avgHits: Number((totalHits / (BENCHMARK_QUERIES.length + 1)).toFixed(1))
          },
          ramMultiplexing: {
            workerReleaseMs,
            statusAfterAcquire,
            heapBeforeMB: heapBefore.used,
            heapAfterMB: heapAfter.used,
            heapLimitMB: heapAfter.limit
          }
        }
      };

      setReport(finalReport);
      setPhaseLabel('Hoàn tất bài đo chuẩn 4 pha! Bạn có thể tải báo cáo hoặc gửi về máy chủ LAN.');
    } catch (err) {
      setPhaseLabel(`Lỗi khi chạy bài đo: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRunning(false);
    }
  };

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleSubmitToLan = async () => {
    if (!report || submitting) return;
    setSubmitting(true);
    setSubmitStatus('Đang gửi báo cáo Zero-PII về máy chủ LAN Relay…');
    try {
      const res = await fetch('/api/benchmark/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(report)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        setSubmitStatus(`Không thể gửi về máy chủ LAN (${err.error || res.status}). Bạn vẫn có thể tải file JSON/MD trực tiếp.`);
        return;
      }
      const data = (await res.json()) as { savedAs?: string; totalCollected?: number };
      setSubmitStatus(
        `Đã lưu thành công về LAN Relay (${data.savedAs || 'in-memory'} · tổng ${data.totalCollected ?? 1} thiết bị đã đo).`
      );
    } catch {
      setSubmitStatus('Không kết nối được `/api/benchmark/submit` (chỉ hoạt động khi chạy qua LAN Relay). Hãy bấm Tải báo cáo (.json/.md).');
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="no-print fixed bottom-3 right-3 z-[var(--z-hud)] inline-flex min-h-[44px] items-center rounded-full border-2 border-[#C59B47] bg-[#0A2920] px-4 py-2 text-xs font-bold text-white shadow-xl"
      >
        Bench thiết bị (?bench=1)
      </button>
    );
  }

  return (
    <div
      className="no-print fixed inset-0 z-[var(--z-modal)] flex items-end justify-center bg-[#0A2920]/75 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Trình đo hiệu năng thiết bị thật Chạm Sử"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border-2 border-[#C59B47] bg-white text-ink shadow-2xl">
        <header className="flex shrink-0 items-center justify-between gap-3 bg-[#0A2920] px-5 py-4 text-white">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#E6C77A]">
              Chạm Sử · Real-Device Telemetry Collector (?bench=1)
            </p>
            <h2 className="mt-0.5 font-heading text-lg font-bold">Đo hiệu năng thiết bị thật (Zero-PII)</h2>
          </div>
          <button
            type="button"
            aria-label="Thu gọn trình đo thiết bị"
            onClick={() => setOpen(false)}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/30 text-lg font-bold text-white hover:bg-white/15"
          >
            ×
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          <div className="rounded-xl border border-[#0A2920]/20 bg-[#F7F9F8] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-semibold text-[#0A2920]">{phaseLabel}</p>
              <button
                type="button"
                disabled={running}
                onClick={() => void runBenchmark()}
                className="min-h-[44px] rounded-lg bg-[#0A2920] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#144234] disabled:opacity-50"
              >
                {running ? `Đang đo (${progressPct}%)…` : 'Chạy bài đo chuẩn 15 giây'}
              </button>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#0A2920]/15">
              <div
                className="h-full rounded-full bg-[#0A2920] transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {report && (
            <div className="space-y-3">
              <div className="rounded-xl border border-[#0A2920]/20 bg-white p-4 text-xs">
                <p className="font-bold text-[#0A2920]">
                  Hồ sơ phần cứng thực: Tier {report.hardware.detectedTier} · {report.userAgentSummary}
                </p>
                <p className="mt-1 muted">
                  WebGL2={report.hardware.webgl2 ? 'YES' : 'NO'} · WebGPU={report.hardware.webgpu ? 'YES' : 'NO'} ·
                  MAX_TEXTURE_SIZE={report.hardware.maxTextureSize} · RAM={report.hardware.deviceMemoryGB ?? 'N/A'} GB ·
                  CPU={report.hardware.hardwareConcurrency} cores · {report.viewport.width}×{report.viewport.height} (DPR {report.viewport.dpr})
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#0A2920]/15 bg-[#F7F2E7]/60 p-3.5 text-xs">
                  <p className="font-bold text-[#0A2920]">(a) Khung hình &amp; Frame-Time</p>
                  <p className="mt-1 text-lg font-extrabold text-[#0A2920]">
                    {report.phases.renderLoop.avgFps} FPS
                  </p>
                  <p className="mt-0.5 muted">
                    p50={report.phases.renderLoop.frameTimeP50Ms}ms · p95={report.phases.renderLoop.frameTimeP95Ms}ms · &ge;30 FPS: {report.phases.renderLoop.framesAtOrAbove30FpsPct}%
                  </p>
                </div>

                <div className="rounded-xl border border-[#0A2920]/15 bg-[#F7F2E7]/60 p-3.5 text-xs">
                  <p className="font-bold text-[#0A2920]">(b) Demand Rendering Idle</p>
                  <p className="mt-1 text-lg font-extrabold text-[#0A2920]">
                    {report.phases.demandIdle.reachedIdleZeroGpu ? 'IDLE 0% GPU' : 'ACTIVE'}
                  </p>
                  <p className="mt-0.5 muted">
                    Thời gian hạ tải: {report.phases.demandIdle.idleSettlementMs} ms
                  </p>
                </div>

                <div className="rounded-xl border border-[#0A2920]/15 bg-[#F7F2E7]/60 p-3.5 text-xs">
                  <p className="font-bold text-[#0A2920]">(c) Edge-AI Worker (10 truy vấn)</p>
                  <p className="mt-1 text-lg font-extrabold text-[#0A2920]">
                    p95 = {report.phases.edgeAiWorker.queryP95Ms} ms
                  </p>
                  <p className="mt-0.5 muted">
                    Cold-start {report.phases.edgeAiWorker.coldStartMs}ms · p50={report.phases.edgeAiWorker.queryP50Ms}ms · max={report.phases.edgeAiWorker.queryMaxMs}ms
                  </p>
                </div>

                <div className="rounded-xl border border-[#0A2920]/15 bg-[#F7F2E7]/60 p-3.5 text-xs">
                  <p className="font-bold text-[#0A2920]">(d) RAM Time-Multiplexing</p>
                  <p className="mt-1 text-base font-extrabold text-[#0A2920]">
                    {report.phases.ramMultiplexing.statusAfterAcquire}
                  </p>
                  <p className="mt-0.5 muted">
                    Xả trong {report.phases.ramMultiplexing.workerReleaseMs}ms · Heap: {report.phases.ramMultiplexing.heapBeforeMB ?? 'N/A'} → {report.phases.ramMultiplexing.heapAfterMB ?? 'N/A'} MB
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      `cham-su-benchmark-tier${report.hardware.detectedTier}.json`,
                      JSON.stringify(report, null, 2) + '\n',
                      'application/json;charset=utf-8'
                    )
                  }
                  className="min-h-[44px] rounded-lg border border-[#0A2920] bg-white px-3.5 py-2 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white"
                >
                  Tải báo cáo (.json)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      `cham-su-benchmark-tier${report.hardware.detectedTier}.md`,
                      formatReportMarkdown(report),
                      'text/markdown;charset=utf-8'
                    )
                  }
                  className="min-h-[44px] rounded-lg border border-[#0A2920] bg-white px-3.5 py-2 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white"
                >
                  Tải báo cáo (.md)
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmitToLan()}
                  className="min-h-[44px] rounded-lg bg-[#0A2920] px-4 py-2 text-xs font-bold text-white hover:bg-[#144234] disabled:opacity-50"
                >
                  {submitting ? 'Đang gửi…' : 'Gửi về máy chủ LAN'}
                </button>
              </div>

              {submitStatus && (
                <p className="rounded-lg border border-[#0A2920]/20 bg-[#F7F9F8] px-3 py-2 text-xs font-medium text-[#0A2920]">
                  {submitStatus}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
