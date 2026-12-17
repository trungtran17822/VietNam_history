import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  FileText,
  FileUp,
  Globe,
  Layers,
  Link2,
  Loader2,
  PenLine,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Video
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import {
  generateAutoLessonDraft,
  loadAutoDraftKnowledgeSources,
  type AutoDraftKnowledgeSources,
  type AutoDraftMode,
  type AutoDraftResult,
  type VisualPreference
} from '../../lib/autoLessonDraftEngine';
import {
  MATERIAL_FILE_ACCEPT,
  MAX_MATERIAL_FILE_BYTES,
  PRE_CREATION_REJECT_POPUP_MESSAGE,
  classifyMaterialUrl,
  getMaterialExtension,
  isSupportedMaterialExtension,
  verifyPreCreationContent,
  type MaterialSourceKind,
  type PreCreationVerificationResult,
  type SupportedMaterialFileExt
} from '../../lib/preCreationVerifier';
import { fold, today } from '../../lib/text';

const TEACHER_META_KEY = 'cham_su_teacher_draft_meta_v1';

interface SavedTeacherMeta {
  className: string;
  grade: string;
  teachDate: string;
}

type VerificationState = 'idle' | 'verifying' | 'verified' | 'rejected';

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

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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
    desc: 'Tải file PDF, Word (.docx, .doc) hoặc dán link tài liệu (YouTube / văn bản) để kiểm chứng và tạo bài giảng.',
    icon: FileText
  },
  {
    id: 'from_brief',
    title: 'Nhập nhanh 3 dòng',
    desc: 'Nhập chủ đề, trọng tâm và loại trực quan để kiểm chứng và dựng bản nháp tức thì.',
    icon: PenLine
  }
];

export function AutoDraftIntakeStep({
  teacher,
  onGenerated,
  onCreateBlankManual,
  onExitOnReject
}: {
  teacher: string;
  onGenerated: (result: AutoDraftResult, sourceLabel: string) => void;
  onCreateBlankManual: (meta: SavedTeacherMeta) => void;
  onExitOnReject?: () => void;
}) {
  const [mode, setMode] = useState<AutoDraftMode>('from_sgk');
  const [sources, setSources] = useState<AutoDraftKnowledgeSources | null>(null);
  const [loadingSources, setLoadingSources] = useState(true);

  // Mode 1: From SGK
  const [sgkSearch, setSgkSearch] = useState('');
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [teacherFocus, setTeacherFocus] = useState('');

  // Mode 2: From Material (STRICTLY PDF / Word .docx / .doc OR Link YouTube / Web Doc)
  const [materialInputTab, setMaterialInputTab] = useState<MaterialSourceKind>('file');
  const [materialFile, setMaterialFile] = useState<File | null>(null);
  const [materialFileExt, setMaterialFileExt] = useState<SupportedMaterialFileExt | null>(null);
  const [materialLinkUrl, setMaterialLinkUrl] = useState('');
  const [materialTitleHint, setMaterialTitleHint] = useState('');
  const [sourceTitle, setSourceTitle] = useState('');
  const [sourcePublisher, setSourcePublisher] = useState('');
  const [dragActive, setDragActive] = useState(false);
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

  // Pre-Creation Content Verification Gate state (ALL 3 modes)
  const [verificationState, setVerificationState] = useState<VerificationState>('idle');
  const [verifiedResult, setVerifiedResult] = useState<Extract<PreCreationVerificationResult, { status: 'verified' }> | null>(null);
  const [rejectedResult, setRejectedResult] = useState<Extract<PreCreationVerificationResult, { status: 'rejected' }> | null>(null);
  const [error, setError] = useState('');

  const verifySeqRef = useRef(0);

  const resetVerification = useCallback(() => {
    verifySeqRef.current += 1;
    setVerificationState((prev) => (prev === 'rejected' ? prev : 'idle'));
    setVerifiedResult(null);
    setError('');
  }, []);

  const clearAllDraftInputs = useCallback(() => {
    setTeacherFocus('');
    setMaterialFile(null);
    setMaterialFileExt(null);
    setMaterialLinkUrl('');
    setMaterialTitleHint('');
    setSourceTitle('');
    setSourcePublisher('');
    setBriefTopic('');
    setBriefTakeaways('');
    setVerifiedResult(null);
    setError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const handleExitAfterReject = useCallback(() => {
    clearAllDraftInputs();
    setRejectedResult(null);
    setVerificationState('idle');
    onExitOnReject?.();
  }, [clearAllDraftInputs, onExitOnReject]);

  useEffect(() => {
    if (!rejectedResult) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleExitAfterReject();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rejectedResult, handleExitAfterReject]);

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

  const linkClassification = useMemo(
    () => (materialLinkUrl.trim() ? classifyMaterialUrl(materialLinkUrl) : null),
    [materialLinkUrl]
  );

  const hasMinimumInput = useMemo(() => {
    if (mode === 'from_sgk') {
      return Boolean(selectedLessonId || filteredSgkLessons[0]?.id);
    }
    if (mode === 'from_material') {
      return materialInputTab === 'file' ? Boolean(materialFile) : Boolean(materialLinkUrl.trim());
    }
    return Boolean(briefTopic.trim());
  }, [mode, selectedLessonId, filteredSgkLessons, materialInputTab, materialFile, materialLinkUrl, briefTopic]);

  const isVerifying = verificationState === 'verifying';
  const isVerified = verificationState === 'verified' && verifiedResult !== null;

  const handleSelectMaterialFile = (file: File | undefined) => {
    if (!file) return;
    resetVerification();

    const ext = getMaterialExtension(file.name);
    if (!isSupportedMaterialExtension(ext)) {
      setMaterialFile(null);
      setMaterialFileExt(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setError('Chỉ chấp nhận tệp PDF (.pdf) hoặc Word (.docx, .doc). Không hỗ trợ .txt, .md hay định dạng khác.');
      return;
    }

    if (file.size > MAX_MATERIAL_FILE_BYTES) {
      setMaterialFile(null);
      setMaterialFileExt(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setError('Tệp tài liệu vượt quá dung lượng tối đa 5 MB.');
      return;
    }

    setMaterialFile(file);
    setMaterialFileExt(ext);
    if (!sourceTitle.trim()) {
      setSourceTitle(`Giáo án / tư liệu (${file.name})`);
    }
  };

  const handleClearMaterialFile = () => {
    setMaterialFile(null);
    setMaterialFileExt(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    resetVerification();
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    if (isVerifying) return;
    const file = e.dataTransfer.files?.[0];
    handleSelectMaterialFile(file);
  };

  const handleRunVerification = async () => {
    setError('');
    if (!sources) {
      setError('Kho sử liệu SGK đang nạp, vui lòng đợi trong giây lát.');
      return;
    }
    if (!hasMinimumInput) {
      setError('Vui lòng nhập hoặc chọn đầy đủ nguồn tài liệu trước khi kiểm tra xác thực.');
      return;
    }

    const seq = verifySeqRef.current + 1;
    verifySeqRef.current = seq;
    setVerificationState('verifying');
    setVerifiedResult(null);
    setRejectedResult(null);

    try {
      const result = await verifyPreCreationContent(
        mode === 'from_sgk'
          ? {
              mode: 'from_sgk',
              lessonId: selectedLessonId || filteredSgkLessons[0]?.id || '',
              teacherFocus: teacherFocus.trim() || undefined,
              className: className.trim() || undefined,
              grade: grade.trim() || undefined
            }
          : mode === 'from_material'
            ? {
                mode: 'from_material',
                materialKind: materialInputTab,
                file: materialInputTab === 'file' ? materialFile : null,
                url: materialInputTab === 'link' ? materialLinkUrl.trim() : undefined,
                titleHint: materialTitleHint.trim() || undefined,
                sourceTitle: sourceTitle.trim() || undefined,
                sourcePublisher: sourcePublisher.trim() || undefined,
                className: className.trim() || undefined,
                grade: grade.trim() || undefined
              }
            : {
                mode: 'from_brief',
                topic: briefTopic.trim(),
                keyTakeaways: briefTakeaways.trim(),
                visualPreference: visualPref,
                className: className.trim() || undefined,
                grade: grade.trim() || undefined
              },
        sources
      );

      // Ignore stale verification results if user changed inputs mid-flight
      if (verifySeqRef.current !== seq) return;

      if (result.status === 'rejected') {
        // FAIL-CLOSED: clear temporary inputs immediately, NEVER save any draft, show mandatory exit popup
        clearAllDraftInputs();
        setVerificationState('rejected');
        setRejectedResult(result);
        return;
      }

      setVerifiedResult(result);
      setVerificationState('verified');
      if (mode === 'from_material' && result.extractedTitleHint && !materialTitleHint.trim()) {
        setMaterialTitleHint(result.extractedTitleHint);
      }
    } catch {
      if (verifySeqRef.current !== seq) return;
      clearAllDraftInputs();
      setVerificationState('rejected');
      setRejectedResult({
        status: 'rejected',
        popupMessage: PRE_CREATION_REJECT_POPUP_MESSAGE,
        reasonCode: 'UNVERIFIABLE_INPUT',
        details: 'Không thể hoàn tất quá trình đối chiếu kho sử liệu chuẩn.',
        checks: []
      });
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');

    // Hard Gate: block creation (including Enter key submit) unless verifiedResult is valid
    if (!sources || verificationState !== 'verified' || !verifiedResult) {
      setError('Vui lòng bấm "Kiểm tra & Xác thực nội dung" và hoàn tất đối chiếu trước khi tạo bài giảng.');
      return;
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
        const resolvedUrl =
          materialInputTab === 'link'
            ? linkClassification?.normalizedUrl || materialLinkUrl.trim()
            : undefined;
        const res = generateAutoLessonDraft(
          {
            mode: 'from_material',
            rawText: verifiedResult.normalizedSourceText,
            fileName: materialInputTab === 'file' ? materialFile?.name : undefined,
            titleHint: materialTitleHint.trim() || verifiedResult.extractedTitleHint || undefined,
            sourceTitle: sourceTitle.trim() || undefined,
            sourcePublisher: sourcePublisher.trim() || undefined,
            sourceUrl: resolvedUrl,
            visualPreference: visualPref,
            teacherName: teacher,
            ...meta
          },
          sources
        );
        onGenerated(
          res,
          materialInputTab === 'file'
            ? materialFile?.name || materialTitleHint.trim() || 'Tư liệu PDF / Word'
            : materialTitleHint.trim() || resolvedUrl || 'Tài liệu từ liên kết'
        );
      } else {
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
      setError(err instanceof Error ? err.message : 'Không thể dựng bản nháp bài giảng.');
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
            <span className="font-body font-bold">1.</span> Chọn nguồn &amp; Kiểm duyệt
          </li>
          <li className="inline-flex items-center gap-1.5 rounded-full border border-[#C8A96A]/65 bg-[#F7F3EA] px-3 py-1.5 text-[#0A2920]/70">
            <span className="font-body font-bold">2.</span> Duyệt bản nháp
          </li>
          <li className="inline-flex items-center gap-1.5 rounded-full border border-[#C8A96A]/65 bg-[#F7F3EA] px-3 py-1.5 text-[#0A2920]/70">
            <span className="font-body font-bold">3.</span> Xuất bản
          </li>
        </ol>
      </div>

      {/* Heritage Header Banner */}
      <section className="rounded-3xl border border-[#C8A96A]/70 bg-[#0A2920] p-5 text-[#F7F3EA] shadow-sm sm:p-7">
        <p className="inline-flex items-center gap-1.5 font-body text-[11px] font-bold uppercase tracking-wider text-[#E6C77A]">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Tiền kiểm duyệt kho sử liệu được Nhà nước phê duyệt · Khóa chủ quyền
        </p>
        <h1 className="mt-1.5 font-heading text-2xl font-bold text-white sm:text-3xl">
          Tạo bài giảng mới trong 3 bước
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm text-white/80">
          Chọn nguồn đầu vào bên dưới và chạy bước <strong className="text-[#E6C77A]">Kiểm tra &amp; Xác thực nội dung</strong> để đối chiếu kho sử liệu chuẩn SGK &amp; chủ quyền trước khi nút Tạo bài giảng được mở khóa.
        </p>
      </section>

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-6">
        {/* 3 Source Selection Cards */}
        <fieldset disabled={isVerifying}>
          <legend className="mb-3 font-heading text-lg font-bold text-[#0A2920]">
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
                  disabled={isVerifying}
                  onClick={() => {
                    setMode(card.id);
                    resetVerification();
                  }}
                  className={`flex min-h-[44px] flex-col items-start rounded-2xl border-2 p-4 text-left transition-colors disabled:opacity-60 ${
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
                  <span className="mt-3 font-heading text-base font-bold leading-snug">{card.title}</span>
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
                <h2 className="font-heading text-lg font-bold text-[#0A2920]">
                  Chọn bài học từ kho SGK Lịch sử &amp; Địa lí 9 ({sources?.compiledLessons.length ?? 31} bài)
                </h2>
                <p className="mt-0.5 text-xs text-[#524B41]">
                  Dữ liệu lấy trực tiếp từ gói biên dịch chuẩn SGK; toàn bộ ghi chú và trọng tâm bổ sung sẽ được quét tiền kiểm duyệt trước khi tạo.
                </p>
              </div>

              <label className="relative block">
                <span className="sr-only">Tìm bài học SGK lớp 9</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6256]" />
                <input
                  id="intake-sgk-search"
                  type="search"
                  disabled={isVerifying}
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
                        disabled={isVerifying}
                        onClick={() => {
                          setSelectedLessonId(lesson.id);
                          resetVerification();
                        }}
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
                  disabled={isVerifying}
                  className="field mt-1"
                  placeholder="Ví dụ: Nhấn mạnh ý nghĩa nghệ thuật quân sự hoặc liên hệ thực tế địa phương…"
                  value={teacherFocus}
                  onChange={(e) => {
                    setTeacherFocus(e.target.value);
                    resetVerification();
                  }}
                />
              </label>
            </div>
          )}

          {mode === 'from_material' && (
            <div className="space-y-4">
              <div>
                <h2 className="font-heading text-lg font-bold text-[#0A2920]">
                  Chọn tệp PDF / Word hoặc Link tài liệu để kiểm chứng
                </h2>
                <p className="mt-0.5 text-xs text-[#524B41]">
                  Chỉ chấp nhận tệp định dạng PDF (<code>.pdf</code>), Word (<code>.docx</code>, <code>.doc</code>) hoặc đường dẫn tài liệu (YouTube / văn bản). Hệ thống sẽ trích xuất và đối chiếu kho sử liệu được Nhà nước phê duyệt trước khi cho phép tạo bài.
                </p>
              </div>

              {/* 2 Clean Input Method Tabs: File (.pdf, .docx, .doc) vs Link (YouTube / Web Doc) */}
              <div
                role="tablist"
                aria-label="Phương thức nạp tư liệu"
                className="grid grid-cols-1 gap-2 rounded-xl border border-[#C8A96A]/65 bg-[#F7F3EA] p-1.5 sm:grid-cols-2"
              >
                <button
                  id="tab-material-file"
                  type="button"
                  role="tab"
                  aria-selected={materialInputTab === 'file'}
                  disabled={isVerifying}
                  onClick={() => {
                    setMaterialInputTab('file');
                    resetVerification();
                  }}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                    materialInputTab === 'file'
                      ? 'bg-[#0A2920] text-[#E6C77A] shadow-sm'
                      : 'bg-transparent text-[#0A2920] hover:bg-white/70'
                  }`}
                >
                  <FileUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Tải tệp (.pdf, .docx, .doc)
                </button>
                <button
                  id="tab-material-link"
                  type="button"
                  role="tab"
                  aria-selected={materialInputTab === 'link'}
                  disabled={isVerifying}
                  onClick={() => {
                    setMaterialInputTab('link');
                    resetVerification();
                  }}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                    materialInputTab === 'link'
                      ? 'bg-[#0A2920] text-[#E6C77A] shadow-sm'
                      : 'bg-transparent text-[#0A2920] hover:bg-white/70'
                  }`}
                >
                  <Link2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Link tài liệu (YouTube / Văn bản)
                </button>
              </div>

              {materialInputTab === 'file' ? (
                <div className="space-y-3">
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!isVerifying) setDragActive(true);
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
                      Kéo thả tệp PDF (.pdf) hoặc Word (.docx, .doc) vào đây
                    </p>
                    <p className="mt-0.5 text-xs text-[#6B6256]">
                      Dung lượng tối đa 5 MB · Giải mã trực tiếp trên trình duyệt (chỉ hỗ trợ .pdf, .docx, .doc)
                    </p>
                    <input
                      ref={fileInputRef}
                      id="intake-material-file"
                      type="file"
                      accept={MATERIAL_FILE_ACCEPT}
                      disabled={isVerifying}
                      className="sr-only"
                      onChange={(e) => handleSelectMaterialFile(e.target.files?.[0])}
                    />
                    <button
                      id="btn-select-material-file"
                      type="button"
                      disabled={isVerifying}
                      onClick={() => fileInputRef.current?.click()}
                      className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#0A2920] bg-white px-4 py-2 text-xs font-semibold text-[#0A2920] hover:bg-[#0A2920] hover:text-white disabled:opacity-50"
                    >
                      <FileUp className="h-4 w-4" aria-hidden="true" />
                      Chọn tệp PDF / Word từ máy
                    </button>
                  </div>

                  {materialFile && (
                    <div
                      id="selected-material-file-card"
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#0A2920]/25 bg-[#F7F3EA] px-4 py-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0A2920] font-body text-[11px] font-bold uppercase text-[#E6C77A]">
                          {materialFileExt ?? 'DOC'}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-[#0A2920]">{materialFile.name}</p>
                          <p className="text-xs text-[#524B41]">{formatFileSize(materialFile.size)}</p>
                        </div>
                      </div>
                      <button
                        id="btn-remove-material-file"
                        type="button"
                        disabled={isVerifying}
                        onClick={handleClearMaterialFile}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#9E2A22]/40 bg-white px-3 py-2 text-xs font-semibold text-[#9E2A22] hover:bg-[#FFF6F2] disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Xóa tệp
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3 rounded-2xl border border-[#C8A96A]/70 bg-[#F7F3EA]/60 p-4">
                  <label className="block text-xs font-semibold text-[#0A2920]">
                    <span>Đường dẫn tài liệu (Link YouTube hoặc Link văn bản) *</span>
                    <input
                      id="intake-material-link-url"
                      type="url"
                      disabled={isVerifying}
                      className="field mt-1.5 min-h-[44px] bg-white"
                      placeholder="https://www.youtube.com/watch?v=... hoặc https://docs.google.com/document/d/..."
                      value={materialLinkUrl}
                      onChange={(e) => {
                        setMaterialLinkUrl(e.target.value);
                        resetVerification();
                      }}
                    />
                  </label>

                  {linkClassification && (
                    <div className="flex flex-wrap items-center gap-2" aria-live="polite">
                      {linkClassification.valid && linkClassification.kind === 'youtube' ? (
                        <span
                          data-link-badge="youtube"
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#0A2920]/30 bg-[#0A2920] px-3 py-1 text-xs font-semibold text-[#E6C77A]"
                        >
                          <Video className="h-3.5 w-3.5" aria-hidden="true" />
                          Link YouTube
                        </span>
                      ) : linkClassification.valid && linkClassification.kind === 'web_doc' ? (
                        <span
                          data-link-badge="web_doc"
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#0A2920]/30 bg-white px-3 py-1 text-xs font-semibold text-[#0A2920]"
                        >
                          <Globe className="h-3.5 w-3.5 text-[#8C6A2E]" aria-hidden="true" />
                          Link văn bản
                        </span>
                      ) : (
                        <span
                          data-link-badge="invalid"
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#9E2A22]/40 bg-[#FFF6F2] px-3 py-1 text-xs font-semibold text-[#9E2A22]"
                        >
                          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                          {linkClassification.reason || 'Liên kết chưa hợp lệ'}
                        </span>
                      )}
                      {linkClassification.valid && linkClassification.googleDocsExportUrl && (
                        <span className="text-xs text-[#524B41]">
                          Đã nhận diện Google Docs — sẽ trích xuất văn bản để kiểm duyệt.
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block text-xs font-semibold text-[#0A2920]">
                  <span>Tiêu đề bài giảng (tuỳ chọn)</span>
                  <input
                    id="intake-material-title"
                    type="text"
                    disabled={isVerifying}
                    className="field mt-1 min-h-[44px]"
                    placeholder="Tự nhận diện từ tệp/link nếu trống"
                    value={materialTitleHint}
                    onChange={(e) => {
                      setMaterialTitleHint(e.target.value);
                      resetVerification();
                    }}
                  />
                </label>
                <label className="block text-xs font-semibold text-[#0A2920]">
                  <span>Tên tài liệu / nguồn tư liệu</span>
                  <input
                    id="intake-material-source"
                    type="text"
                    disabled={isVerifying}
                    className="field mt-1 min-h-[44px]"
                    placeholder="VD: SGK Lịch sử & Địa lí 9"
                    value={sourceTitle}
                    onChange={(e) => {
                      setSourceTitle(e.target.value);
                      resetVerification();
                    }}
                  />
                </label>
                <label className="block text-xs font-semibold text-[#0A2920]">
                  <span>Cơ quan / tác giả (tuỳ chọn)</span>
                  <input
                    id="intake-material-publisher"
                    type="text"
                    disabled={isVerifying}
                    className="field mt-1 min-h-[44px]"
                    placeholder="VD: NXB Giáo dục Việt Nam"
                    value={sourcePublisher}
                    onChange={(e) => {
                      setSourcePublisher(e.target.value);
                      resetVerification();
                    }}
                  />
                </label>
              </div>
            </div>
          )}

          {mode === 'from_brief' && (
            <div className="space-y-4">
              <div>
                <h2 className="font-heading text-lg font-bold text-[#0A2920]">
                  Mô tả nhanh trong 3 dòng
                </h2>
                <p className="mt-0.5 text-xs text-[#524B41]">
                  Hệ thống đối chiếu chặt chẽ chủ đề và trọng tâm với kho sử liệu Nhà nước phê duyệt trước khi mở khóa tạo bài giảng.
                </p>
              </div>

              <label className="block text-xs font-semibold text-[#0A2920]">
                <span>1. Chủ đề bài giảng *</span>
                <input
                  id="intake-brief-topic"
                  type="text"
                  disabled={isVerifying}
                  className="field mt-1 min-h-[44px]"
                  placeholder="VD: Chiến thắng Điện Biên Phủ 1954 hoặc Cách mạng tháng Tám năm 1945"
                  value={briefTopic}
                  onChange={(e) => {
                    setBriefTopic(e.target.value);
                    resetVerification();
                  }}
                />
              </label>

              <label className="block text-xs font-semibold text-[#0A2920]">
                <span>2. Trọng tâm cần học sinh nhớ</span>
                <textarea
                  id="intake-brief-takeaways"
                  rows={3}
                  disabled={isVerifying}
                  className="field mt-1"
                  placeholder="Mỗi ý cách nhau bằng dấu chấm phẩy hoặc xuống dòng (VD: Nguyên nhân thắng lợi; Diễn biến 3 đợt tiến công; Ý nghĩa lịch sử)"
                  value={briefTakeaways}
                  onChange={(e) => {
                    setBriefTakeaways(e.target.value);
                    resetVerification();
                  }}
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
                      disabled={isVerifying}
                      aria-pressed={visualPref === val}
                      onClick={() => {
                        setVisualPref(val);
                        resetVerification();
                      }}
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
                disabled={isVerifying}
                className="field mt-1 min-h-[44px] bg-white"
                value={className}
                onChange={(e) => {
                  setClassName(e.target.value);
                  resetVerification();
                }}
              />
            </label>
            <label className="block text-xs font-semibold text-[#0A2920]">
              <span>Khối</span>
              <input
                id="intake-grade-name"
                type="text"
                disabled={isVerifying}
                className="field mt-1 min-h-[44px] bg-white"
                value={grade}
                onChange={(e) => {
                  setGrade(e.target.value);
                  resetVerification();
                }}
              />
            </label>
            <label className="block text-xs font-semibold text-[#0A2920]">
              <span>Ngày dạy</span>
              <input
                id="intake-teach-date"
                type="date"
                disabled={isVerifying}
                className="field mt-1 min-h-[44px] bg-white"
                value={teachDate}
                onChange={(e) => {
                  setTeachDate(e.target.value);
                  resetVerification();
                }}
              />
            </label>
          </div>
        </section>

        {/* Pre-Creation Verification Gate Status Banner */}
        <section
          id="pre-creation-verification-banner"
          aria-live="polite"
          className={`rounded-2xl border-2 p-4 sm:p-5 ${
            isVerified
              ? 'border-emerald-700/45 bg-emerald-50 text-emerald-950'
              : isVerifying
                ? 'border-[#0A2920] bg-[#F7F3EA] text-[#0A2920]'
                : 'border-[#C8A96A] bg-[#F7F3EA]/80 text-[#0A2920]'
          }`}
        >
          {isVerifying && (
            <div className="space-y-3">
              <div className="flex items-center gap-2.5 text-sm font-bold text-[#0A2920]">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#0A2920]" aria-hidden="true" />
                <span>Đang đối chiếu kho sử liệu được Nhà nước phê duyệt...</span>
              </div>
              <div
                role="progressbar"
                aria-label="Đang đối chiếu kho sử liệu được Nhà nước phê duyệt"
                aria-busy="true"
                className="h-2 w-full overflow-hidden rounded-full bg-[#C8A96A]/35"
              >
                <div className="h-full w-2/3 animate-pulse rounded-full bg-[#0A2920]" />
              </div>
              <p className="text-xs text-[#524B41]">
                Hệ thống đang kiểm tra chủ quyền Hoàng Sa – Trường Sa, an ninh tư tưởng và đối chiếu niên đại chuẩn SGK. Nút Tạo bài giảng tạm khóa cho đến khi hoàn tất.
              </p>
            </div>
          )}

          {!isVerifying && isVerified && verifiedResult && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="inline-flex items-center gap-2 text-sm font-bold text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  Nội dung đã đạt chuẩn tiền kiểm duyệt — Nút Tạo bài giảng đã được mở khóa
                </p>
                <span className="rounded-full border border-emerald-700/35 bg-white px-2.5 py-0.5 font-body text-[11px] font-bold text-emerald-900">
                  {verifiedResult.checks.length}/{verifiedResult.checks.length} tiêu chí đạt
                </span>
              </div>
              {verifiedResult.matchedReferences.length > 0 && (
                <ul className="space-y-1 text-xs text-emerald-900/90">
                  {verifiedResult.matchedReferences.slice(0, 3).map((refText) => (
                    <li key={refText} className="flex items-start gap-1.5">
                      <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
                      <span>{refText}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {!isVerifying && !isVerified && (
            <div className="flex items-start gap-2.5 text-xs text-[#0A2920]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#8C6A2E]" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-bold">Bắt buộc tiền kiểm duyệt trước khi tạo bài giảng</p>
                <p className="text-[#524B41]">
                  Bấm <strong>Kiểm tra &amp; Xác thực nội dung</strong> để đối chiếu kho sử liệu chuẩn SGK &amp; quy tắc chủ quyền. Nút <strong>Tạo bài giảng</strong> chỉ sáng lên sau khi xác thực đạt chuẩn; nếu thay đổi dữ liệu sẽ phải xác thực lại.
                </p>
              </div>
            </div>
          )}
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

        {/* Action Bar: Discreet Manual Blank Link + Step-1 Verify Button + Locked Create Button */}
        <div className="flex flex-col items-stretch justify-between gap-3 border-t border-[#C8A96A]/50 pt-4 lg:flex-row lg:items-center">
          <button
            id="btn-create-blank-manual"
            type="button"
            disabled={loadingSources || isVerifying || Boolean(rejectedResult)}
            onClick={() => {
              const meta = {
                className: className.trim() || 'Lớp 9A1',
                grade: grade.trim() || 'Khối 9',
                teachDate: /^\d{4}-\d{2}-\d{2}$/.test(teachDate) ? teachDate : today()
              };
              persistTeacherMeta(meta);
              onCreateBlankManual(meta);
            }}
            className="inline-flex min-h-[44px] items-center justify-center text-xs font-semibold text-[#0A2920]/80 underline underline-offset-4 hover:text-[#0A2920] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Hoặc tạo từ bản nháp trống (nhập thủ công 5 tab)
          </button>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <button
              id="btn-verify-pre-creation"
              type="button"
              disabled={loadingSources || !hasMinimumInput || isVerifying || Boolean(rejectedResult)}
              onClick={() => void handleRunVerification()}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-[#0A2920] bg-[#F7F3EA] px-5 py-3 text-sm font-bold text-[#0A2920] transition-colors hover:bg-[#0A2920] hover:text-[#E6C77A] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isVerifying ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              )}
              {isVerifying ? 'Đang kiểm tra…' : 'Kiểm tra & Xác thực nội dung'}
            </button>

            <button
              id="btn-auto-generate-draft"
              type="submit"
              disabled={!isVerified || loadingSources}
              aria-disabled={!isVerified || loadingSources}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0A2920] px-6 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#144234] disabled:cursor-not-allowed disabled:bg-[#0A2920]/40 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4 text-[#E6C77A]" aria-hidden="true" />
              Tạo bài giảng
            </button>
          </div>
        </div>
      </form>

      {/* Mandatory Full-Screen Blocking Rejection Popup (solid rgba overlay, click-outside disabled) */}
      {rejectedResult && (
        <div
          id="modal-pre-creation-rejected"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(10,20,16,0.72)] p-4"
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="pre-creation-reject-title"
            aria-describedby="pre-creation-reject-desc"
            className="w-full max-w-lg rounded-3xl border-2 border-[#C8A96A] bg-[#F7F3EA] p-6 text-[#0A2920] shadow-xl sm:p-7"
          >
            <div className="flex items-start gap-3.5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#9E2A22] text-white">
                <ShieldAlert className="h-6 w-6" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="font-body text-[11px] font-bold uppercase tracking-wider text-[#9E2A22]">
                  Cảnh báo Tiền Kiểm Duyệt Sử Liệu
                </p>
                <h2
                  id="pre-creation-reject-title"
                  className="mt-1 font-heading text-xl font-bold leading-snug text-[#0A2920]"
                >
                  {rejectedResult.popupMessage}
                </h2>
              </div>
            </div>

            <p id="pre-creation-reject-desc" className="mt-4 rounded-xl border border-[#9E2A22]/30 bg-white p-3.5 text-sm leading-relaxed text-[#5C1712]">
              {rejectedResult.details}
            </p>

            <p className="mt-3 text-xs leading-relaxed text-[#524B41]">
              Toàn bộ dữ liệu đang nhập đã được hủy bỏ và <strong>không lưu bản nháp</strong> vào hệ thống. Vui lòng sử dụng nguồn tư liệu chính thống đã được Nhà nước phê duyệt.
            </p>

            <div className="mt-6 flex justify-end">
              <button
                id="btn-reject-exit-lesson"
                type="button"
                autoFocus
                onClick={handleExitAfterReject}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0A2920] px-5 py-3 text-sm font-bold text-[#E6C77A] transition-colors hover:bg-[#144234] sm:w-auto"
              >
                Đóng &amp; Thoát khỏi bài giảng
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
