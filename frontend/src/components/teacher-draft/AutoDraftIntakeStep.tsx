import {
  ArrowLeft,
  BookOpen,
  FileText,
  FileUp,
  Layers,
  PenLine,
  Search,
  Sparkles,
  Upload
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import {
  generateAutoLessonDraft,
  loadAutoDraftKnowledgeSources,
  readMaterialFile,
  type AutoDraftKnowledgeSources,
  type AutoDraftMode,
  type AutoDraftResult,
  type VisualPreference
} from '../../lib/autoLessonDraftEngine';
import { assessReferenceUrl, assessmentMessage } from '../../lib/intake';
import { fold, today } from '../../lib/text';

const TEACHER_META_KEY = 'cham_su_teacher_draft_meta_v1';

interface SavedTeacherMeta {
  className: string;
  grade: string;
  teachDate: string;
}

function loadSavedTeacherMeta(): SavedTeacherMeta {
  const fallback: SavedTeacherMeta = { className: 'Lớp 9A1', grade: 'Khối 9', teachDate: today() };
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(TEACHER_META_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SavedTeacherMeta>;
    return {
      className: typeof parsed.className === 'string' && parsed.className.trim() ? parsed.className : fallback.className,
      grade: typeof parsed.grade === 'string' && parsed.grade.trim() ? parsed.grade : fallback.grade,
      teachDate:
        typeof parsed.teachDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.teachDate)
          ? parsed.teachDate
          : fallback.teachDate
    };
  } catch {
    return fallback;
  }
}

function persistTeacherMeta(meta: SavedTeacherMeta): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  try {
    window.localStorage.setItem(TEACHER_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore restricted storage
  }
}

const MODE_CARDS: Array<{
  id: AutoDraftMode;
  title: string;
  desc: string;
  icon: typeof BookOpen;
}> = [
  {
    id: 'from_sgk',
    title: 'Từ bài SGK lớp 9 có sẵn',
    desc: 'Chọn nhanh 1 trong 31 bài SGK đã biên dịch kèm nguồn chuẩn & câu hỏi.',
    icon: BookOpen
  },
  {
    id: 'from_material',
    title: 'Từ tư liệu / giáo án có sẵn',
    desc: 'Tải file .txt, .md, .docx hoặc dán giáo án để hệ thống tự cấu trúc hóa.',
    icon: FileText
  },
  {
    id: 'from_brief',
    title: 'Nhập nhanh 3 dòng',
    desc: 'Nhập chủ đề, trọng tâm và loại trực quan để dựng bản nháp tức thì.',
    icon: PenLine
  }
];

export function AutoDraftIntakeStep({
  teacher,
  onGenerated,
  onCreateBlankManual
}: {
  teacher: string;
  onGenerated: (result: AutoDraftResult, sourceLabel: string) => void;
  onCreateBlankManual: (meta: SavedTeacherMeta) => void;
}) {
  const [mode, setMode] = useState<AutoDraftMode>('from_sgk');
  const [sources, setSources] = useState<AutoDraftKnowledgeSources | null>(null);
  const [loadingSources, setLoadingSources] = useState(true);

  // Mode 1: From SGK
  const [sgkSearch, setSgkSearch] = useState('');
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [teacherFocus, setTeacherFocus] = useState('');

  // Mode 2: From Material (.txt / .md / .docx or pasted)
  const [materialText, setMaterialText] = useState('');
  const [materialFileName, setMaterialFileName] = useState('');
  const [materialTitleHint, setMaterialTitleHint] = useState('');
  const [sourceTitle, setSourceTitle] = useState('');
  const [sourcePublisher, setSourcePublisher] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [readingFile, setReadingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Mode 3: From 3-line Brief
  const [briefTopic, setBriefTopic] = useState('');
  const [briefTakeaways, setBriefTakeaways] = useState('');
  const [visualPref, setVisualPref] = useState<VisualPreference>('auto');

  // Shared class metadata
  const initialMeta = useMemo(loadSavedTeacherMeta, []);
  const [className, setClassName] = useState(initialMeta.className);
  const [grade, setGrade] = useState(initialMeta.grade);
  const [teachDate, setTeachDate] = useState(initialMeta.teachDate);

  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    loadAutoDraftKnowledgeSources()
      .then((loaded) => {
        if (!alive) return;
        setSources(loaded);
        if (loaded.compiledLessons.length && !selectedLessonId) {
          setSelectedLessonId(loaded.compiledLessons[0].id);
        }
      })
      .catch(() => {
        if (alive) setError('Không tải được kho học liệu SGK biên dịch. Vui lòng thử lại.');
      })
      .finally(() => {
        if (alive) setLoadingSources(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const filteredSgkLessons = useMemo(() => {
    const list = sources?.compiledLessons ?? [];
    const q = fold(sgkSearch.trim());
    if (!q) return list;
    return list.filter((l) => fold(`${l.title} ${l.era} ${l.textbook}`).includes(q));
  }, [sources, sgkSearch]);

  const urlAssessment = useMemo(() => assessReferenceUrl(sourceUrl), [sourceUrl]);
  const urlStatus = useMemo(() => assessmentMessage(urlAssessment), [urlAssessment]);

  const handleMaterialFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setReadingFile(true);
    try {
      const parsed = await readMaterialFile(file);
      setMaterialFileName(parsed.fileName);
      setMaterialText(parsed.text);
      if (!materialTitleHint.trim()) {
        const firstLine = parsed.text.split('\n')[0]?.replace(/^#+\s*/, '').trim() ?? '';
        if (firstLine.length <= 120) setMaterialTitleHint(firstLine);
      }
      if (!sourceTitle.trim()) {
        setSourceTitle(`Giáo án giáo viên (${parsed.fileName})`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không đọc được tệp giáo án.');
    } finally {
      setReadingFile(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    void handleMaterialFile(file);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!sources) {
      setError('Kho học liệu SGK đang nạp, vui lòng đợi trong giây lát.');
      return;
    }

    if (mode === 'from_material' && sourceUrl.trim()) {
      if (urlAssessment.status === 'invalid' || urlAssessment.status === 'https-required') {
        setError('Liên kết nguồn tư liệu phải bắt đầu bằng https:// hợp lệ.');
        return;
      }
    }

    const meta: SavedTeacherMeta = {
      className: className.trim() || 'Lớp 9A1',
      grade: grade.trim() || 'Khối 9',
      teachDate: /^\d{4}-\d{2}-\d{2}$/.test(teachDate) ? teachDate : today()
    };
    persistTeacherMeta(meta);

    try {
      if (mode === 'from_sgk') {
        const targetId = selectedLessonId || filteredSgkLessons[0]?.id;
        if (!targetId) {
          setError('Hãy chọn một bài học SGK lớp 9 từ danh sách.');
          return;
        }
        const target = sources.compiledLessons.find((l) => l.id === targetId);
        const res = generateAutoLessonDraft(
          {
            mode: 'from_sgk',
            lessonId: targetId,
            teacherFocus: teacherFocus.trim() || undefined,
            teacherName: teacher,
            ...meta
          },
          sources
        );
        onGenerated(res, target?.title || 'Bài học SGK lớp 9');
      } else if (mode === 'from_material') {
        if (!materialText.trim()) {
          setError('Hãy tải tệp .txt / .md / .docx hoặc dán nội dung giáo án vào khung bên trên.');
          return;
        }
        const res = generateAutoLessonDraft(
          {
            mode: 'from_material',
            rawText: materialText,
            fileName: materialFileName || undefined,
            titleHint: materialTitleHint.trim() || undefined,
            sourceTitle: sourceTitle.trim() || undefined,
            sourcePublisher: sourcePublisher.trim() || undefined,
            sourceUrl: sourceUrl.trim() || undefined,
            visualPreference: visualPref,
            teacherName: teacher,
            ...meta
          },
          sources
        );
        onGenerated(res, materialFileName || materialTitleHint.trim() || 'Tư liệu giáo án giáo viên');
      } else {
        if (!briefTopic.trim()) {
          setError('Hãy nhập chủ đề bài giảng để hệ thống dựng bản nháp.');
          return;
        }
        const res = generateAutoLessonDraft(
          {
            mode: 'from_brief',
            topic: briefTopic.trim(),
            keyTakeaways: briefTakeaways.trim(),
            visualPreference: visualPref,
            teacherName: teacher,
            ...meta
          },
          sources
        );
        onGenerated(res, briefTopic.trim());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể dựng bản nháp tự động.');
    }
  };

  return (
    <main
      id="view-auto-draft-intake"
      className="app-view active mx-auto max-w-5xl overflow-x-clip px-4 pb-16 pt-6"
    >
      {/* Top Breadcrumb & 3-Step Stepper */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/teacher"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C8A96A]/70 bg-[#F7F3EA] px-3.5 py-2 text-xs font-semibold text-[#0A2920] no-underline hover:border-[#0A2920]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Quản lý bài giảng
        </Link>

        <ol
          aria-label="Tiến trình tạo bài giảng 3 bước"
          className="flex flex-wrap items-center gap-2 text-xs font-semibold"
        >
          <li className="inline-flex items-center gap-1.5 rounded-full bg-[#0A2920] px-3 py-1.5 text-[#E6C77A]">
            <span className="font-mono font-bold">1.</span> Đưa ý tưởng / Giáo án
          </li>
          <li className="inline-flex items-center gap-1.5 rounded-full border border-[#C8A96A]/65 bg-[#F7F3EA] px-3 py-1.5 text-[#0A2920]/70">
            <span className="font-mono font-bold">2.</span> Duyệt bản nháp
          </li>
          <li className="inline-flex items-center gap-1.5 rounded-full border border-[#C8A96A]/65 bg-[#F7F3EA] px-3 py-1.5 text-[#0A2920]/70">
            <span className="font-mono font-bold">3.</span> Xuất bản
          </li>
        </ol>
      </div>

      {/* Heritage Header Banner */}
      <section className="rounded-3xl border border-[#C8A96A]/70 bg-[#0A2920] p-5 text-[#F7F3EA] shadow-sm sm:p-7">
        <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-[#E6C77A]">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Soạn bài tự động ngoại tuyến · Cổng kiểm duyệt SGK &amp; Chủ quyền
        </p>
        <h1 className="mt-1.5 font-serif text-2xl font-bold text-white sm:text-3xl">
          Tạo bài giảng mới trong 3 bước
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm text-white/80">
          Chọn nguồn đầu vào bên dưới. Hệ thống tự dựng giai đoạn, nguồn tư liệu, câu hỏi học sinh, biến số mô phỏng và cấu hình Sa bàn 3D để thầy cô duyệt nhanh trước khi phát hành.
        </p>
      </section>

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-6">
        {/* 3 Source Selection Cards */}
        <fieldset>
          <legend className="mb-3 font-serif text-lg font-bold text-[#0A2920]">
            Chọn nguồn khởi tạo bài giảng
          </legend>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {MODE_CARDS.map((card) => {
              const IconComp = card.icon;
              const active = mode === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  data-intake-mode={card.id}
                  aria-pressed={active}
                  onClick={() => {
                    setMode(card.id);
                    setError('');
                  }}
                  className={`flex min-h-[44px] flex-col items-start rounded-2xl border-2 p-4 text-left transition-colors ${
                    active
                      ? 'border-[#0A2920] bg-[#0A2920] text-[#F7F3EA] shadow-sm'
                      : 'border-[#C8A96A]/70 bg-[#F7F3EA] text-[#0A2920] hover:border-[#0A2920]'
                  }`}
                >
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                      active ? 'bg-[#C8A96A] text-[#0A2920]' : 'bg-[#0A2920] text-[#E6C77A]'
                    }`}
                  >
                    <IconComp className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="mt-3 font-serif text-base font-bold leading-snug">{card.title}</span>
                  <span className={`mt-1 text-xs leading-relaxed ${active ? 'text-white/80' : 'text-[#524B41]'}`}>
                    {card.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Active Mode Form Panel */}
        <section className="rounded-2xl border border-[#C8A96A]/75 bg-white p-5 shadow-sm sm:p-6">
          {mode === 'from_sgk' && (
            <div className="space-y-4">
              <div>
                <h2 className="font-serif text-lg font-bold text-[#0A2920]">
                  Chọn bài học từ kho SGK Lịch sử &amp; Địa lí 9 ({sources?.compiledLessons.length ?? 31} bài)
                </h2>
                <p className="mt-0.5 text-xs text-[#524B41]">
                  Dữ liệu lấy trực tiếp từ gói biên dịch chuẩn SGK, tự gắn đủ trích dẫn trang sách, câu hỏi và cấu hình trực quan.
                </p>
              </div>

              <label className="relative block">
                <span className="sr-only">Tìm bài học SGK lớp 9</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6256]" />
                <input
                  id="intake-sgk-search"
                  type="search"
                  className="field min-h-[44px] !pl-9"
                  placeholder="Tìm nhanh theo tên bài, số bài hoặc niên đại (VD: Điện Biên Phủ, Bài 1, 1945)…"
                  value={sgkSearch}
                  onChange={(e) => setSgkSearch(e.target.value)}
                />
              </label>

              {loadingSources ? (
                <p className="rounded-xl border border-dashed border-[#C8A96A] bg-[#F7F3EA] p-4 text-center text-xs text-[#524B41]">
                  Đang tải danh mục 31 bài SGK Lịch sử &amp; Địa lí 9…
                </p>
              ) : (
                <div
                  role="listbox"
                  aria-label="Danh sách bài học SGK lớp 9"
                  className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-[#C8A96A]/55 bg-[#F7F3EA]/60 p-2"
                >
                  {filteredSgkLessons.map((lesson) => {
                    const selected = selectedLessonId === lesson.id;
                    return (
                      <button
                        key={lesson.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => setSelectedLessonId(lesson.id)}
                        className={`flex min-h-[44px] w-full flex-col items-start rounded-xl border px-3 py-2 text-left transition-colors ${
                          selected
                            ? 'border-[#0A2920] bg-[#0A2920] text-white'
                            : 'border-transparent bg-white text-[#0A2920] hover:border-[#C8A96A]'
                        }`}
                      >
                        <span className="text-sm font-bold leading-snug">{lesson.title}</span>
                        <span className={`mt-0.5 text-xs ${selected ? 'text-[#E6C77A]' : 'text-[#6B6256]'}`}>
                          {lesson.era || 'SGK Lịch sử 9'} · {lesson.textbookSource?.citation || lesson.textbook}
                        </span>
                      </button>
                    );
                  })}
                  {filteredSgkLessons.length === 0 && (
                    <p className="p-3 text-center text-xs text-[#6B6256]">
                      Không có bài SGK nào khớp từ khóa “{sgkSearch}”.
                    </p>
                  )}
                </div>
              )}

              <label className="block text-xs font-semibold text-[#0A2920]">
                <span>Trọng tâm giáo viên muốn nhấn mạnh thêm (tuỳ chọn)</span>
                <textarea
                  id="intake-sgk-focus"
                  rows={2}
                  className="field mt-1"
                  placeholder="Ví dụ: Nhấn mạnh ý nghĩa nghệ thuật quân sự hoặc liên hệ thực tế địa phương…"
                  value={teacherFocus}
                  onChange={(e) => setTeacherFocus(e.target.value)}
                />
              </label>
            </div>
          )}

          {mode === 'from_material' && (
            <div className="space-y-4">
              <div>
                <h2 className="font-serif text-lg font-bold text-[#0A2920]">
                  Tải tệp giáo án (.txt, .md, .docx) hoặc dán nội dung trực tiếp
                </h2>
                <p className="mt-0.5 text-xs text-[#524B41]">
                  Xử lý hoàn toàn trên máy giáo viên (không tải lên máy chủ ngoài). Hệ thống tự tách giai đoạn, sinh câu hỏi và suy luận địa hình Sa bàn 3D.
                </p>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
                  dragActive
                    ? 'border-[#0A2920] bg-[#0A2920]/5'
                    : 'border-[#C8A96A] bg-[#F7F3EA]/70'
                }`}
              >
                <Upload className="h-6 w-6 text-[#0A2920]" aria-hidden="true" />
                <p className="mt-2 text-sm font-semibold text-[#0A2920]">
                  {readingFile
                    ? 'Đang bóc tách nội dung tệp…'
                    : materialFileName
                      ? `Đã nạp tệp: ${materialFileName}`
                      : 'Kéo thả tệp .txt, .md hoặc Word (.docx) vào đây'}
                </p>
                <p className="mt-0.5 text-xs text-[#6B6256]">Dung lượng tối đa 5 MB · Đọc trực tiếp trên trình duyệt</p>
                <input
                  ref={fileInputRef}
                  id="intake-material-file"
                  type="file"
                  accept=".txt,.md,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="sr-only"
                  onChange={(e) => void handleMaterialFile(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#0A2920] bg-white px-4 py-2 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white"
                >
                  <FileUp className="h-4 w-4" aria-hidden="true" />
                  Chọn tệp giáo án từ máy
                </button>
              </div>

              <label className="block text-xs font-semibold text-[#0A2920]">
                <span>Nội dung giáo án / tư liệu *</span>
                <textarea
                  id="intake-material-text"
                  rows={6}
                  className="field mt-1"
                  placeholder="Dán nội dung giáo án (có thể chia theo các mục 1., 2., 3. hoặc tiêu đề)…"
                  value={materialText}
                  onChange={(e) => setMaterialText(e.target.value)}
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-[#0A2920]">
                  <span>Tiêu đề bài giảng (tuỳ chọn)</span>
                  <input
                    id="intake-material-title"
                    type="text"
                    className="field mt-1 min-h-[44px]"
                    placeholder="Tự nhận diện từ dòng đầu nếu để trống"
                    value={materialTitleHint}
                    onChange={(e) => setMaterialTitleHint(e.target.value)}
                  />
                </label>
                <label className="block text-xs font-semibold text-[#0A2920]">
                  <span>Tên tài liệu / nguồn tư liệu</span>
                  <input
                    id="intake-material-source"
                    type="text"
                    className="field mt-1 min-h-[44px]"
                    placeholder="VD: SGK Lịch sử & Địa lí 9 (Chân trời sáng tạo)"
                    value={sourceTitle}
                    onChange={(e) => setSourceTitle(e.target.value)}
                  />
                </label>
                <label className="block text-xs font-semibold text-[#0A2920]">
                  <span>Cơ quan / tác giả (tuỳ chọn)</span>
                  <input
                    id="intake-material-publisher"
                    type="text"
                    className="field mt-1 min-h-[44px]"
                    placeholder="VD: NXB Giáo dục Việt Nam"
                    value={sourcePublisher}
                    onChange={(e) => setSourcePublisher(e.target.value)}
                  />
                </label>
                <label className="block text-xs font-semibold text-[#0A2920]">
                  <span>Liên kết nguồn HTTPS (tuỳ chọn)</span>
                  <input
                    id="intake-material-url"
                    type="url"
                    className="field mt-1 min-h-[44px]"
                    placeholder="https://…"
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                  />
                </label>
              </div>
              {sourceUrl.trim() && (
                <p className="text-xs text-[#524B41]" aria-live="polite">
                  {urlStatus.text}
                </p>
              )}
            </div>
          )}

          {mode === 'from_brief' && (
            <div className="space-y-4">
              <div>
                <h2 className="font-serif text-lg font-bold text-[#0A2920]">
                  Mô tả nhanh trong 3 dòng
                </h2>
                <p className="mt-0.5 text-xs text-[#524B41]">
                  Hệ thống đối chiếu chủ đề với kho SGK lớp 9 để dựng bài chuẩn; nếu ngoài SGK, hệ thống dựng khung trống nguồn (không tự bịa sự kiện hay năm).
                </p>
              </div>

              <label className="block text-xs font-semibold text-[#0A2920]">
                <span>1. Chủ đề bài giảng *</span>
                <input
                  id="intake-brief-topic"
                  type="text"
                  className="field mt-1 min-h-[44px]"
                  placeholder="VD: Chiến thắng Điện Biên Phủ 1954 hoặc Cách mạng tháng Tám năm 1945"
                  value={briefTopic}
                  onChange={(e) => setBriefTopic(e.target.value)}
                />
              </label>

              <label className="block text-xs font-semibold text-[#0A2920]">
                <span>2. Trọng tâm cần học sinh nhớ</span>
                <textarea
                  id="intake-brief-takeaways"
                  rows={3}
                  className="field mt-1"
                  placeholder="Mỗi ý cách nhau bằng dấu chấm phẩy hoặc xuống dòng (VD: Nguyên nhân thắng lợi; Diễn biến 3 đợt tiến công; Ý nghĩa lịch sử)"
                  value={briefTakeaways}
                  onChange={(e) => setBriefTakeaways(e.target.value)}
                />
              </label>

              <div>
                <span className="block text-xs font-semibold text-[#0A2920]">
                  3. Loại trực quan gợi ý
                </span>
                <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Loại trực quan gợi ý">
                  {(
                    [
                      ['auto', 'Tự động nhận diện'],
                      ['diorama_3d', 'Sa bàn 3D'],
                      ['storytime_pov', 'Kể chuyện POV']
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={visualPref === val}
                      onClick={() => setVisualPref(val)}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                        visualPref === val
                          ? 'border-[#0A2920] bg-[#0A2920] text-[#E6C77A]'
                          : 'border-[#C8A96A]/75 bg-[#F7F3EA] text-[#0A2920] hover:border-[#0A2920]'
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Compact Class / Grade / Teach Date Row */}
        <section className="rounded-2xl border border-[#C8A96A]/70 bg-[#F7F3EA] p-4 sm:p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block text-xs font-semibold text-[#0A2920]">
              <span>Lớp</span>
              <input
                id="intake-class-name"
                type="text"
                className="field mt-1 min-h-[44px] bg-white"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
              />
            </label>
            <label className="block text-xs font-semibold text-[#0A2920]">
              <span>Khối</span>
              <input
                id="intake-grade-name"
                type="text"
                className="field mt-1 min-h-[44px] bg-white"
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
              />
            </label>
            <label className="block text-xs font-semibold text-[#0A2920]">
              <span>Ngày dạy</span>
              <input
                id="intake-teach-date"
                type="date"
                className="field mt-1 min-h-[44px] bg-white"
                value={teachDate}
                onChange={(e) => setTeachDate(e.target.value)}
              />
            </label>
          </div>
        </section>

        {error && (
          <p
            id="auto-draft-intake-error"
            role="alert"
            className="rounded-xl border border-[#9E2A22]/40 bg-[#FFF6F2] px-4 py-3 text-sm font-semibold text-[#9E2A22]"
          >
            {error}
          </p>
        )}

        {/* Primary CTA + Discreet Manual Blank Link */}
        <div className="flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
          <button
            id="btn-create-blank-manual"
            type="button"
            onClick={() => {
              const meta = {
                className: className.trim() || 'Lớp 9A1',
                grade: grade.trim() || 'Khối 9',
                teachDate: /^\d{4}-\d{2}-\d{2}$/.test(teachDate) ? teachDate : today()
              };
              persistTeacherMeta(meta);
              onCreateBlankManual(meta);
            }}
            className="inline-flex min-h-[44px] items-center justify-center text-xs font-semibold text-[#0A2920]/80 underline underline-offset-4 hover:text-[#0A2920]"
          >
            Hoặc tạo từ bản nháp trống (nhập thủ công 5 tab)
          </button>

          <button
            id="btn-auto-generate-draft"
            type="submit"
            disabled={loadingSources || readingFile}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0A2920] px-6 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#144234] disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4 text-[#E6C77A]" aria-hidden="true" />
            Tự động tạo bản nháp
          </button>
        </div>
      </form>
    </main>
  );
}
