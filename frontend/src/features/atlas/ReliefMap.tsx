import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { Check, Layers, LocateFixed, Minus, Plus } from "lucide-react";
import {
  archipelagos,
  frame,
  home,
  mapPoints,
  markers,
  project,
  zoomAt,
  type Size,
} from "./relief";

const Drum = memo(function Drum() {
  return (
    <svg
      className="aw-drum"
      viewBox="-500 -500 1000 1000"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      {[273, 277, 287, 325, 328, 342, 346, 402, 408, 414, 463, 467].map((r) => (
        <circle key={r} r={r} />
      ))}
      {Array.from({ length: 120 }, (_, i) => (
        <g key={i} transform={`rotate(${3 * i})`}>
          <path d="M-6 -327L0 -341L6 -327 M0 -278v8 M0 -403v-5" />
          {i % 5 === 0 && (
            <path
              fill="currentColor"
              stroke="none"
              d="M-34 -379l32 2 24 -8 -15 12 22 5 -26 2 -14 -5 -11 7 5 -10Z"
            />
          )}
        </g>
      ))}
    </svg>
  );
});

function Compass() {
  return (
    <div className="aw-compass" aria-label="Hướng Bắc">
      B
      <svg
        viewBox="-40 -40 80 80"
        aria-hidden="true"
        stroke="currentColor"
        fill="none"
      >
        <circle r="28" />
        <circle r="24" strokeDasharray="1 3" />
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i} transform={`rotate(${45 * i}) scale(${i % 2 ? 0.52 : 1})`}>
            <path d="M0 -38L-5 0H0Z" fill="currentColor" />
            <path d="M0 -38L5 0H0Z" fill="#103d32" />
          </g>
        ))}
        <circle r="3" fill="currentColor" />
      </svg>
    </div>
  );
}

export function ReliefMap({
  ids,
  active,
  onChoose,
}: {
  ids: string[];
  active?: string;
  onChoose: (id: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [camera, setCamera] = useState(home);
  const [borders, setBorders] = useState(true);
  const [failed, setFailed] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const node = host.current!;
    const resize = new ResizeObserver(([entry]) =>
      setSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      }),
    );
    resize.observe(node);
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || drag.current) return;
      e.preventDefault();
      const box = node.getBoundingClientRect();
      setCamera((prev) =>
        zoomAt(
          prev,
          Math.exp(-e.deltaY * 0.0015),
          e.clientX - box.left - box.width / 2,
          e.clientY - box.top - box.height / 2,
        ),
      );
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => {
      resize.disconnect();
      node.removeEventListener("wheel", wheel);
    };
  }, []);
  // Preserve the camera when the result is still visible. A distant search
  // result should always be reachable without manually finding it at high zoom.
  useEffect(() => {
    const coords = active && mapPoints.get(active)?.coords;
    if (!coords || !size.width) return;
    setCamera((prev) => {
      const { x, y } = project(coords, frame(size, prev));
      return x < 12 || y < 12 || x > size.width - 12 || y > size.height - 12
        ? home
        : prev;
    });
  }, [active, size]);
  const rect = frame(size, camera);
  const pins = markers(size, camera, ids, active);
  function pan(e: PointerEvent<HTMLDivElement>, end = false) {
    if (!drag.current || e.pointerId !== drag.current.id || !layer.current)
      return;
    const dx = e.clientX - drag.current.x,
      dy = e.clientY - drag.current.y;
    if (!end) {
      layer.current.style.transform = `translate3d(${dx}px,${dy}px,0)`;
      return;
    }
    drag.current = null;
    layer.current.style.transform = "";
    if (e.type === "pointercancel") return;
    const clamp = (v: number, limit: number) =>
      Math.max(-limit, Math.min(limit, v));
    setCamera({
      ...camera,
      x: clamp(camera.x + dx, rect.width * 0.48),
      y: clamp(camera.y + dy, rect.height * 0.48),
    });
  }
  return (
    <section className="aw-map" aria-label="Bản đồ địa hình Việt Nam">
      <div
        className="aw-viewport"
        ref={host}
        onPointerDown={(e) => {
          if (
            e.button !== 0 ||
            !e.isPrimary ||
            (e.target as Element).closest("button")
          )
            return;
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => pan(e)}
        onPointerUp={(e) => pan(e, true)}
        onPointerCancel={(e) => pan(e, true)}
      >
        <div ref={layer} className="aw-surface">
          <div className="aw-region" aria-hidden="true">
            <div className="aw-context" style={rect} />
          </div>
          <Drum />
          <div className="aw-land" style={rect}>
            <img
              src={import.meta.env.BASE_URL + "atlas/relief.webp"}
              draggable={false}
              alt="Địa hình Việt Nam"
              onError={() => setFailed(true)}
            />
            {borders && (
              <img
                alt=""
                draggable={false}
                src={import.meta.env.BASE_URL + "atlas/borders.webp"}
              />
            )}
          </div>
          {archipelagos.flatMap((a) =>
            a.islands.map((island) => {
              const { x, y } = project(island.coords, rect);
              return (
                <i
                  key={a.id + island.name}
                  className="aw-island"
                  style={{ left: x, top: y }}
                />
              );
            }),
          )}
          {pins.map((p) => (
            <button
              type="button"
              key={p.id}
              data-id={p.id}
              aria-label={p.name}
              aria-current={p.id === active ? "location" : undefined}
              title={p.name}
              onClick={() => onChoose(p.id)}
              className={p.island ? "aw-pin aw-arch" : "aw-pin"}
              style={{ left: p.x, top: p.y }}
            >
              <i />
              {p.label && (
                <>
                  {!p.island && (
                    <b
                      style={{
                        width: Math.hypot(p.dx, p.dy) * 0.55,
                        transform: `rotate(${Math.atan2(p.dy, p.dx)}rad)`,
                      }}
                    />
                  )}
                  <span style={{ left: 22 + p.dx, top: 22 + p.dy }}>
                    {p.name}
                  </span>
                </>
              )}
            </button>
          ))}
        </div>
      </div>
      <Compass />
      {failed && (
        <p role="alert" className="aw-failure">
          Chưa tải được địa hình. Bạn vẫn có thể tra cứu trong danh sách.
        </p>
      )}
      <div className="aw-tools">
        <button
          type="button"
          aria-label="Ranh giới tỉnh"
          aria-pressed={borders}
          onClick={() => setBorders(!borders)}
        >
          <Layers />
          <span>Ranh giới tỉnh</span>
          {borders && <Check />}
        </button>
        <div>
          <button
            type="button"
            aria-label="Phóng to bản đồ"
            onClick={() => setCamera(zoomAt(camera, 1.4))}
          >
            <Plus />
          </button>
          <button
            type="button"
            aria-label="Thu nhỏ bản đồ"
            onClick={() => setCamera(zoomAt(camera, 1 / 1.4))}
          >
            <Minus />
          </button>
          <button
            type="button"
            aria-label="Về toàn cảnh"
            onClick={() => setCamera(home)}
          >
            <LocateFixed />
          </button>
        </div>
      </div>
    </section>
  );
}
