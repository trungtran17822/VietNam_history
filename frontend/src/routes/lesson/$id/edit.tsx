import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useCallback, useState } from 'react';
import { lessonOr404, requireUser } from '../../../lib/guards';
import { blankLesson } from '../../../lib/intake';
import { saveLesson } from '../../../lib/storage';
import type { AutoDraftResult } from '../../../lib/autoLessonDraftEngine';
import { LessonHidden } from '../../../components/LessonPage';
import { Editor, type EditorFlowMode, type EditorTabId } from '../../../components/Editor';

const LazyAutoDraftIntakeStep = lazy(() =>
  import('../../../components/teacher-draft/AutoDraftIntakeStep').then((m) => ({
    default: m.AutoDraftIntakeStep
  }))
);

const LazyDraftProcessingView = lazy(() =>
  import('../../../components/teacher-draft/DraftProcessingView').then((m) => ({
    default: m.DraftProcessingView
  }))
);

type EditSearch = {
  flow?: EditorFlowMode;
  tab?: EditorTabId;
};

const VALID_TABS = new Set<EditorTabId>(['content', 'questions', 'variables', 'scene', 'notes']);

export const Route = createFileRoute('/lesson/$id/edit')({
  beforeLoad: requireUser('teacher'),
  validateSearch: (raw: Record<string, unknown>): EditSearch => {
    const out: EditSearch = {};
    if (raw.flow === 'review' || raw.flow === 'advanced') out.flow = raw.flow;
    if (typeof raw.tab === 'string' && VALID_TABS.has(raw.tab as EditorTabId)) {
      out.tab = raw.tab as EditorTabId;
    }
    return out;
  },
  loader: ({ params }) => (params.id === 'new' ? null : lessonOr404(params.id)),
  component: EditRoute
});

function NewLessonAutoFlow({ teacher }: { teacher: string }) {
  const navigate = useNavigate();
  const [pending, setPending] = useState<{ result: AutoDraftResult; sourceLabel: string } | null>(null);

  const finalizeDraft = useCallback(() => {
    if (!pending) return;
    const saved = saveLesson(pending.result.draft);
    void navigate({
      to: '/lesson/$id/edit',
      params: { id: saved.id },
      search: { flow: 'review' },
      replace: true
    });
  }, [pending, navigate]);

  const handleCreateBlankManual = useCallback(
    (meta: { className: string; grade: string; teachDate: string }) => {
      const draft = blankLesson(teacher);
      draft.class = meta.className;
      draft.grade = meta.grade;
      draft.date = meta.teachDate;
      const saved = saveLesson(draft);
      void navigate({
        to: '/lesson/$id/edit',
        params: { id: saved.id },
        search: { flow: 'advanced' },
        replace: true
      });
    },
    [teacher, navigate]
  );

  const handleExitOnReject = useCallback(() => {
    setPending(null);
    void navigate({ to: '/teacher', replace: true });
  }, [navigate]);

  if (pending) {
    return (
      <main id="view-auto-draft-processing" className="app-view active mx-auto max-w-4xl overflow-x-clip px-4 pb-16 pt-6">
        <Suspense
          fallback={
            <div className="rounded-2xl border border-[#C8A96A] bg-[#F7F3EA] p-8 text-center text-sm text-[#0A2920]">
              Đang dựng bản nháp bài giảng…
            </div>
          }
        >
          <LazyDraftProcessingView sourceLabel={pending.sourceLabel} onFinished={finalizeDraft} />
        </Suspense>
      </main>
    );
  }

  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-5xl px-4 py-12 text-center text-sm text-[#0A2920]">
          Đang tải trình tạo bài giảng tự động…
        </main>
      }
    >
      <LazyAutoDraftIntakeStep
        teacher={teacher}
        onGenerated={(result, sourceLabel) => setPending({ result, sourceLabel })}
        onCreateBlankManual={handleCreateBlankManual}
        onExitOnReject={handleExitOnReject}
      />
    </Suspense>
  );
}

function EditRoute() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const lesson = Route.useLoaderData();
  const { user } = Route.useRouteContext();

  if (id === 'new') {
    return <NewLessonAutoFlow teacher={user.displayName} />;
  }

  return lesson ? (
    <Editor
      key={lesson.id}
      initial={lesson}
      teacher={user.displayName}
      initialFlow={search.flow}
      initialTab={search.tab}
    />
  ) : (
    <LessonHidden />
  );
}
