import {
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  ArrowUpRight,
  ChartNoAxesColumn,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Info,
  List,
  MapPin,
  PanelLeftClose,
  Search,
  SlidersHorizontal,
  Waves,
  X,
} from 'lucide-react';
import { Modal } from '../../components/ui';
import { loadCompiledKnowledgeGraph } from '../../data/contentLoader';
import { AtlasDetailModal, Attribution, localPhotos, NOTICE, ProvinceList } from './AtlasParts';
import { KIND_LABEL, LANDMARKS, placeOf, REGIONS } from './places';
import { ISLANDS, lookup, type Result } from './relief';
import { ReliefMap } from './ReliefMap';
import { decodeAtlasState, encodeAtlasState, KINDS, type AtlasSearch, type AtlasState, type Kind } from './search';
import './workspace.css';

const Metrics = lazy(() => import('./GeographyMetricsPanel').then((m) => ({ default: m.GeographyMetricsPanel })));
const featured = LANDMARKS.find((l) => localPhotos(l.id).length >= 4) ?? LANDMARKS[0];

function Thumbnail({ id }: { id: string }) {
  const photos = localPhotos(id);
  const photo = photos[Math.floor(photos.length / 2)];
  const [failed, setFailed] = useState(false);
  return photo && !failed ? (
    <img
      alt=""
      loading="lazy"
      decoding="async"
      src={photo.src}
      title={photo.author + ' · ' + photo.license}
      onError={() => setFailed(true)}
    />
  ) : (
    <span className="aw-placeholder">
      <Waves />
    </span>
  );
}

function Preview({ item }: { item: Result }) {
  return (
    <>
      <Thumbnail key={item.id} id={item.id} />
      <span className="aw-copy">
        <strong>{item.name}</strong>
        <small>
          <MapPin />
          {item.detail}
        </small>
      </span>
    </>
  );
}

type Props = { search: AtlasSearch; onSearch: (next: AtlasSearch, replace?: boolean) => void };
export default function AtlasWorkspace({ search, onSearch }: Props) {
  const state = useMemo(() => decodeAtlasState({ ...search }), [search]);
  const place = placeOf(state.place);
  const [query, setQuery] = useState(state.q);
  const region = state.region && (state.region === ISLANDS || REGIONS.includes(state.region)) ? state.region : '';
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width:820px)').matches);
  useEffect(() => {
    const phone = window.matchMedia('(max-width:820px)');
    const sync = () => {
      setMobile(phone.matches);
      setCollapsed(false);
    };
    phone.addEventListener('change', sync);
    return () => phone.removeEventListener('change', sync);
  }, []);
  const [active, setActive] = useState(0);
  const [expanded, setExpanded] = useState(Boolean(state.q || state.kinds.length || region));
  const [menu, setMenu] = useState<'kind' | 'metrics' | 'info' | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listOffset = useRef(0);
  const focusTarget = useRef<HTMLElement | null>(null);
  // The input stays at keystroke speed; the list and the map follow at lower priority (React can drop the
  // stale render when the next key arrives), so a slow device never stalls the typing itself.
  const deferredQuery = useDeferredValue(query);
  const results = useMemo(
    () => lookup(deferredQuery, decodeAtlasState({ kind: search.kind }).kinds, region, featured.id),
    [deferredQuery, search.kind, region],
  );
  const ids = useMemo(() => results.map((r) => r.id), [results]);
  const filtered = !!(deferredQuery.trim() || state.kinds.length || region);
  const current = results[active] ?? results[0];
  const cursor = results.findIndex((r) => r.id === place?.id);
  const update = (patch: Partial<AtlasState>, replace = false) =>
    onSearch(encodeAtlasState({ ...state, q: query, ...patch }), replace);
  useEffect(() => {
    setQuery((old) => (old.trim().normalize('NFC') === state.q ? old : state.q));
  }, [state.q]);
  useEffect(() => {
    if (query.trim().normalize('NFC') === state.q) return;
    const timer = setTimeout(() => onSearch(encodeAtlasState({ ...state, q: query.normalize('NFC') }), true), 200);
    return () => clearTimeout(timer);
  }, [query, state, onSearch]);
  // Opening a place reads the knowledge graph (~370 KB of JSON): fetch and parse it while the reader is
  // idle, so the first click does not pay for it.
  useEffect(() => {
    const warm = () => void loadCompiledKnowledgeGraph().catch(() => {});
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(warm, { timeout: 5000 });
      return () => window.cancelIdleCallback(handle);
    }
    const timer = window.setTimeout(warm, 2500);
    return () => window.clearTimeout(timer);
  }, []);
  const index = useRef<HTMLDivElement>(null);
  const filterKey = region + '|' + deferredQuery + '|' + state.kinds.join();
  useEffect(() => {
    setActive(0);
    listOffset.current = 0;
  }, [results]);
  // A new filter starts the list at the top. (The list used to be keyed by the filter, which unmounted and
  // remounted every row and thumbnail on each keystroke.)
  useEffect(() => {
    if (index.current) index.current.scrollTop = 0;
  }, [filterKey]);
  useEffect(() => {
    if (place) {
      setCollapsed(false);
      panel.current?.querySelector<HTMLElement>('[aria-label="Đóng"]')?.focus({ preventScroll: true });
    } else if (focusTarget.current) {
      if (list.current?.parentElement) list.current.parentElement.scrollTop = listOffset.current;
      const opener = focusTarget.current;
      focusTarget.current = null;
      if (opener.isConnected && opener.getClientRects().length) opener.focus({ preventScroll: true });
      else input.current?.focus({ preventScroll: true });
    }
  }, [place?.id]);
  useEffect(() => {
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (menu) setMenu(null);
      else if (place) onSearch(encodeAtlasState({ ...state, place: undefined }));
      else setExpanded(false);
    };
    const outside = (e: PointerEvent) => {
      if (menu === 'kind' && !(e.target as Element).closest('.aw-kind')) setMenu(null);
    };
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside);
    };
  }, [menu, state, onSearch, place?.id]);

  function choose(id: string) {
    if (!place) {
      focusTarget.current = document.activeElement as HTMLElement;
      listOffset.current = list.current?.parentElement?.scrollTop ?? 0;
    }
    setMenu(null);
    setCollapsed(false);
    update({ place: id });
  }
  // ReliefMap is memoised: hand it a callback that never changes identity, so typing does not redraw the map.
  const chooseRef = useRef(choose);
  useLayoutEffect(() => {
    chooseRef.current = choose;
  });
  const chooseOnMap = useCallback((id: string) => chooseRef.current(id), []);
  function keyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % Math.max(1, results.length);
      setActive(n);
      setExpanded(true);
      list.current?.children[n]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      // Enter right after a keystroke must not pick from the list of the previous query.
      const pick =
        deferredQuery === query
          ? current
          : lookup(query, decodeAtlasState({ kind: search.kind }).kinds, region, featured.id)[0];
      if (!pick) return;
      e.preventDefault();
      choose(pick.id);
    } else if (e.key === 'Escape' && query) {
      e.preventDefault();
      setQuery('');
    }
  }
  function filterRegion(value: string) {
    setExpanded(true);
    setCollapsed(false);
    setMenu(null);
    update({ place: undefined, region: value, kinds: value === ISLANDS ? [] : state.kinds }, true);
  }
  function toggleKind(k: Kind) {
    update(
      {
        region: region === ISLANDS ? '' : region,
        kinds: state.kinds.includes(k) ? state.kinds.filter((x) => x !== k) : [...state.kinds, k],
      },
      true,
    );
  }
  const close = () => update({ place: undefined });
  const mode = place ? 'detail' : expanded ? 'search' : 'map';
  return (
    <main id="view-atlas" className="atlas-workspace" data-mode={mode} data-collapsed={collapsed} aria-labelledby="atlas-page-title">
      {/* One page title for screen readers in every state (a place open, the pane folded, the phone layout). */}
      <h1 id="atlas-page-title" className="sr-only">Atlas Việt Nam</h1>
      <aside className="aw-pane" ref={panel} aria-label="Tra cứu địa danh">
        {place ? (
          <>
            <div className="aw-bar">
              <button
                type="button"
                onClick={() => {
                  setExpanded(true);
                  close();
                }}
              >
                <ChevronLeft />
                Danh sách
              </button>
              {cursor >= 0 && results.length > 1 && (
                <div>
                  <span>
                    {cursor + 1} / {results.length}
                  </span>
                  {[-1, 1].map((step) => (
                    <button
                      key={step}
                      type="button"
                      aria-label={step < 0 ? 'Địa danh trước' : 'Địa danh tiếp theo'}
                      onClick={() => choose(results[(cursor + step + results.length) % results.length].id)}
                    >
                      {step < 0 ? <ChevronLeft /> : <ChevronRight />}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <AtlasDetailModal inline key={place.id} id={place.id} onChoose={choose} onClose={close} />
          </>
        ) : (
          <>
            <div className="aw-head">
              <div className="aw-heading">
                <h2 aria-hidden="true">Atlas Việt Nam</h2>
                <button type="button" aria-label="Thu gọn bảng tra cứu" onClick={() => setCollapsed(true)}>
                  <PanelLeftClose />
                </button>
              </div>
              <div className="aw-search">
                <Search />
                <input
                  ref={input}
                  id="atlas-q"
                  type="search"
                  placeholder="Tìm địa danh, tỉnh thành…"
                  aria-label="Tìm địa danh, tỉnh thành"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-controls="atlas-results"
                  aria-expanded={!collapsed && (expanded || !mobile)}
                  aria-activedescendant={current ? 'atlas-opt-' + current.id : undefined}
                  autoComplete="off"
                  maxLength={80}
                  value={query}
                  onFocus={() => setExpanded(true)}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setExpanded(true);
                  }}
                  onKeyDown={keyDown}
                />
                <button
                  type="button"
                  className="aw-mobile"
                  aria-label={expanded ? 'Thu gọn danh sách' : 'Mở bộ lọc'}
                  onClick={() => {
                    setExpanded(!expanded);
                    setMenu(null);
                  }}
                >
                  {expanded ? <X /> : <SlidersHorizontal />}
                </button>
              </div>
              <div className="aw-filters">
                <label>
                  <select
                    aria-label="Lọc theo vùng địa lý"
                    value={region}
                    onChange={(e) => filterRegion(e.target.value)}
                  >
                    <option value="">Tất cả vùng</option>
                    {REGIONS.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                    <option value={ISLANDS}>Biển đảo</option>
                  </select>
                  <ChevronDown />
                </label>
                <div className="aw-kind">
                  <button
                    type="button"
                    aria-expanded={menu === 'kind'}
                    onClick={() => setMenu(menu === 'kind' ? null : 'kind')}
                  >
                    <span>
                      {!state.kinds.length
                        ? 'Mọi loại hình'
                        : state.kinds.length === 1
                          ? KIND_LABEL[state.kinds[0]]
                          : state.kinds.length + ' loại hình'}
                    </span>
                    <ChevronDown />
                  </button>
                  {menu === 'kind' && (
                    <div role="group" aria-label="Lọc theo loại địa danh">
                      {KINDS.map((k) => (
                        <button
                          type="button"
                          key={k.id}
                          aria-pressed={state.kinds.includes(k.id)}
                          onClick={() => toggleKind(k.id)}
                        >
                          {k.label}
                        </button>
                      ))}
                      <button type="button" onClick={() => setMenu(null)}>
                        Xong
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="aw-count" aria-live="polite">
              {results.length} {filtered ? 'kết quả' : 'địa danh'}
              {filtered ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    update({ kinds: [], q: '', region: '' }, true);
                  }}
                >
                  Xóa bộ lọc
                </button>
              ) : (
                <span>Gợi ý khám phá</span>
              )}
            </div>
            <div className="aw-index" ref={index}>
              <ul ref={list} id="atlas-results" role="listbox" aria-label="Kết quả">
                {results.map((item, i) => (
                  <li
                    key={item.id}
                    id={'atlas-opt-' + item.id}
                    role="option"
                    aria-selected={i === active}
                    className={i === 0 && !filtered ? 'aw-hero' : 'aw-result'}
                    onClick={() => {
                      setActive(i);
                      choose(item.id);
                    }}
                  >
                    <Preview item={item} />
                    {!i && !filtered ? <ArrowUpRight /> : <ChevronRight />}
                  </li>
                ))}
              </ul>
              {!results.length && <p>Không có kết quả phù hợp. Thử tên ngắn hơn hoặc xóa bộ lọc.</p>}
              {!filtered && <ProvinceList onChoose={choose} />}
            </div>
          </>
        )}
      </aside>
      {collapsed && (
        <button
          className="aw-expand"
          type="button"
          aria-label="Mở rộng bảng tra cứu địa danh"
          onClick={() => setCollapsed(false)}
        >
          <List />
          Tra cứu
        </button>
      )}
      <div className="aw-stage">
        <nav aria-label="Công cụ Atlas">
          <button type="button" onClick={() => setMenu('metrics')}>
            <ChartNoAxesColumn /> Số liệu Địa lí 9
          </button>
          <button type="button" aria-label="Thông tin bản đồ và bản quyền" onClick={() => setMenu('info')}>
            <Info />
          </button>
        </nav>
        <ReliefMap ids={ids} active={place?.id ?? current?.id} onChoose={chooseOnMap} />
        {current && !place && (
          <div className="aw-mini aw-mobile">
            <button type="button" onClick={() => choose(current.id)}>
              <Preview item={current} />
            </button>
            <button type="button" aria-label="Mở danh sách địa danh" onClick={() => setExpanded(true)}>
              <List />
            </button>
          </div>
        )}
        <Attribution className="aw-credit" />
      </div>
      {menu === 'metrics' && (
        <Suspense fallback={<p role="status">Đang tải số liệu…</p>}>
          <Metrics
            onClose={() => setMenu(null)}
            onSelectPlace={choose}
            onSelectRegion={(value) => {
              setExpanded(true);
              setCollapsed(false);
              setMenu(null);
              setQuery('');
              update({ q: '', place: undefined, region: value, kinds: [] }, true);
            }}
          />
        </Suspense>
      )}
      <Modal id="atlas-info" open={menu === 'info'} title="Thông tin bản đồ và bản quyền" onClose={() => setMenu(null)}>
        <p>
          Địa hình từ AWS Terrain Tiles. Ranh giới theo OpenStreetMap và Natural Earth. Chọn điểm trên bản đồ hoặc
          tìm trong danh sách để xem chi tiết.
        </p>
        <p className="my-3">
          Ảnh tư liệu từ Wikimedia Commons. Tác giả, giấy phép và nguồn được ghi trong thư viện ảnh của mỗi địa danh.
        </p>
        <Attribution className="my-3" />
        <p className="mt-2 text-sm">{NOTICE}</p>
      </Modal>
    </main>
  );
}
