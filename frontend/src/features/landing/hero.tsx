import { useEffect, useRef, useState, type CSSProperties } from "react";
import { photoUrl } from "./photos";
import { ERA_EVENT, eras } from "./content";
import { navigation } from "./journey";
import { GRID_READY, clamp, ease, easeOut, gridShape, gridSlot, mix, slotRect, span, type View } from "./ribbon-math";

/** The photo cards of the ribbon: the generals (real photos), oldest first; the first six land in the grid and open their era. */
const cards = [
  { image: "ribbon-trung", name: "Hai Bà Trưng", era: 1 },
  { image: "ribbon-ngo", name: "Ngô Quyền", era: 2 },
  { image: "ribbon-ly", name: "Lý Thường Kiệt", era: 3 },
  { image: "ribbon-tran", name: "Trần Hưng Đạo", era: 4 },
  { image: "ribbon-le", name: "Lê Lợi", era: 5 },
  { image: "ribbon-quang", name: "Quang Trung", era: 7 },
  { image: "ribbon-tham", name: "Hoàng Hoa Thám", era: 9 },
  { image: "ribbon-giap", name: "Võ Nguyên Giáp", era: 10 },
] as const;

function wantsMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: no-preference)").matches;
}

export function Hero() {
  const [motion, setMotion] = useState(wantsMotion);
  const track = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const grid = useRef<HTMLElement>(null);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: no-preference)");
    const change = () => setMotion(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);

  useEffect(() => {
    if (!motion) return;
    const trackEl = track.current, stageEl = stage.current, canvasEl = canvas.current, gridEl = grid.current;
    if (!trackEl || !stageEl || !canvasEl || !gridEl) return;
    const $ = (selector: string) => stageEl.querySelector<HTMLElement>(selector);
    const l1 = $(".hl-1"), l2 = $(".hl-2"), cap = $(".ribbon-cap"), rule = $(".ribbon-rule");
    const intro = [...stageEl.querySelectorAll<HTMLElement>("[data-intro]")];
    const links = [...gridEl.querySelectorAll<HTMLElement>("a")];

    let view: View = { width: 1, height: 1 };
    // headline run (vw): start where both lines can be read, end once both are off the page
    let runFrom = -12, runTo = 110;
    let p = 0, target = 0, raf = 0, dirty = true;
    let ribbon: import("./ribbon-gl").Ribbon | null = null;
    let cancelled = false;

    const read = () => {
      const rect = trackEl.getBoundingClientRect();
      const distance = rect.height - stageEl.clientHeight;
      target = distance > 0 ? clamp(-rect.top / distance) : 0;
    };

    const layout = () => {
      view = { width: stageEl.clientWidth, height: stageEl.clientHeight };
      const vw = view.width / 100 || 1;
      const half = Math.max(...[l1, l2].map(line => (line?.firstElementChild?.getBoundingClientRect().width ?? 0) / vw / 2));
      runFrom = Math.max(-30, half - 39.5);
      runTo = 60 + half;
      ribbon?.resize(view, Math.min(window.devicePixelRatio || 1, 1.75));
      const { cols, rows } = gridShape(view);
      links.forEach((link, i) => {
        if (i >= cols * rows) { link.style.display = "none"; return; }
        const r = slotRect(gridSlot(i, view), view);
        Object.assign(link.style, { display: "", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      });
      dirty = true;
    };

    const paint = () => {
      // the two headline lines cross the page in opposite directions
      const rise = (1 - easeOut(span(p, 0, 0.12))) * 0.6;
      const run = mix(runFrom, runTo, span(p, 0, 0.58));
      if (l1) l1.style.transform = `translate3d(${run}vw,${rise * 34}vh,0)`;
      if (l2) l2.style.transform = `translate3d(${-run}vw,${rise * 34}vh,0)`;
      if (cap) {
        cap.style.opacity = String(1 - span(p, 0.52, 0.57));
        cap.style.transform = `translate(-50%, calc(-50% + ${rise * 34}vh))`;
      }
      const introOpacity = String(1 - span(p, 0, 0.05));
      intro.forEach(el => { el.style.opacity = introOpacity; });
      if (rule) rule.style.transform = `scaleX(${ease(span(p, 0.72, 0.86))})`;
      const landed = span(p, GRID_READY - 0.04, GRID_READY + 0.02);
      gridEl.style.opacity = String(landed);
      gridEl.toggleAttribute("data-ready", landed > 0.5);
      ribbon?.render(p);
    };

    const frame = () => {
      raf = 0;
      const before = p;
      p += (target - p) * 0.11;
      if (Math.abs(target - p) < 0.00005) p = target;
      if (p !== before || dirty) { dirty = false; paint(); }
      if (p !== target) raf = requestAnimationFrame(frame);
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(frame); };
    const onScroll = () => { read(); schedule(); };
    const onResize = () => { layout(); read(); schedule(); };

    import("./ribbon-gl").then(({ createRibbon }) => {
      if (cancelled) return;
      ribbon = createRibbon(canvasEl, cards.map(card => photoUrl(card.image)), () => { dirty = true; schedule(); });
      if (!ribbon) { setMotion(false); return; }
      layout();
      schedule();
    });

    layout(); read(); p = target; paint();
    void document.fonts?.ready.then(() => { if (!cancelled) onResize(); });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      ribbon?.destroy();
      for (const el of [l1, l2, cap, rule, gridEl, ...intro, ...links]) el?.removeAttribute("style");
      gridEl.removeAttribute("data-ready");
    };
  }, [motion]);

  /** Keyboard users reach the grid links before the grid has landed: bring it into view. */
  function revealGrid() {
    const trackEl = track.current, stageEl = stage.current;
    if (!motion || !trackEl || !stageEl || grid.current?.hasAttribute("data-ready")) return;
    const top = trackEl.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + (trackEl.offsetHeight - stageEl.clientHeight) * 0.96, behavior: "instant" });
  }

  return <section className="ribbon-hero" data-mode={motion ? "motion" : "static"} aria-labelledby="hero-title">
    <div className="ribbon-track" ref={track}>
      <div className="ribbon-stage" ref={stage}>
        <div className="ribbon-glow" data-intro aria-hidden="true" />
        <div className="ribbon-cross" data-intro aria-hidden="true"><i>+</i></div>
        <h1 id="hero-title" className="hero-title" aria-label="Việt Nam. Ngàn năm sử Việt">
          <span className="hl hl-1" aria-hidden="true"><span>VIỆT NAM</span></span>
          <span className="hl hl-2" aria-hidden="true"><span>NGÀN NĂM SỬ VIỆT</span></span>
        </h1>
        <p className="ribbon-cap">Mỗi trang sử là một câu chuyện.<br /> Mỗi thời đại là một dấu ấn.</p>
        <div className="ribbon-rule" aria-hidden="true" />
        <canvas ref={canvas} className="ribbon-gl" aria-hidden="true" />
        <nav ref={grid} className="ribbon-grid" aria-label="Mở một thời đại" onFocus={revealGrid}>
          {cards.map(({ image, name, era }, i) => {
            const period = eras[era];
            return <a key={image} href="#nien-bieu" style={{ "--i": i } as CSSProperties} aria-label={`${name}, ${period.short}`}
              onClick={() => window.dispatchEvent(new CustomEvent(ERA_EVENT, { detail: era }))}>
              <img src={photoUrl(image)} alt="" loading="lazy" width="600" height="377" />
              <span className="ribbon-label"><b>{name}</b><small>{period.short}</small></span>
            </a>;
          })}
        </nav>
        <footer className="ribbon-bot">
          <p>Chạm Sử: học lịch sử qua bài giảng, sa bàn tương tác và atlas di sản cho lớp học.</p>
          <nav className="ribbon-links" aria-label="Các phần của trang">
            {navigation.map(({ id, label }, i) => <span key={id}>{i > 0 && <s aria-hidden="true">/</s>}<a href={`#${id}`}>{label}</a></span>)}
          </nav>
          <a className="ribbon-start" href="#nien-bieu">Bắt đầu hành trình</a>
        </footer>
      </div>
    </div>
  </section>;
}
