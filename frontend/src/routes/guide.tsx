import { createFileRoute, Link, useRouterState } from '@tanstack/react-router';
import { memo, useEffect, useMemo, useState } from 'react';
import { isFeatureEnabled } from '../config/featureFlags';
import { requireUser } from '../lib/guards';
import { findTopics, HELP_AREAS, TEACHER_HELP_TOPICS } from '../lib/teacher-help';

export const Route = createFileRoute('/guide')({
  beforeLoad: requireUser('teacher'),
  component: TeacherGuide
});

const sections = HELP_AREAS.map((area) => ({
  ...area, topics: TEACHER_HELP_TOPICS.filter((topic) => topic.area === area.id)
}));

function TeacherGuide() {
  const hash = useRouterState({ select: (s) => s.location.hash });
  const [query, setQuery] = useState('');
  const matches = useMemo(() => query.trim() ? findTopics(query, TEACHER_HELP_TOPICS, 12) : [], [query]);

  // Keep every anchor mounted so a chat action can jump outside the current search results.
  useEffect(() => {
    if (!hash) return;
    const target = document.getElementById(hash);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }, [hash]);

  if (!isFeatureEnabled('enableTeacherCopilot')) {
    return <main className="p-6">Hướng dẫn đang tạm tắt. <Link to="/teacher">Về trang giáo viên</Link></main>;
  }

  return (
    <main id="view-guide" tabIndex={-1} className="scroll-mt-20 mx-auto max-w-6xl px-4 py-8">
      <h1 className="t-3xl font-bold">Hướng dẫn sử dụng cho giáo viên</h1>
      <p className="mt-2 muted">Tìm theo tên nút hoặc việc thầy cô muốn làm. Có thể nhập không dấu.</p>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <nav className="card p-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto" aria-label="Mục lục hướng dẫn">
          <label className="label" htmlFor="guide-search">Tìm hướng dẫn</label>
          <input type="search" id="guide-search" className="field" value={query} placeholder="Ví dụ: mở phiên lớp"
            onChange={(event) => setQuery(event.target.value)} />
          {query.trim() ? (
            <>
              <p className="my-3 text-sm muted" role="status">{matches.length ? 'Kết quả phù hợp nhất' : 'Chưa tìm thấy. Thử tên nút hoặc từ ngắn hơn.'}</p>
              {matches.map((topic) => (
                <Link key={topic.id} to="/guide" hash={topic.id} className="block border-b border-rule py-3 text-sm font-semibold">
                  {topic.title} <span className="block font-normal muted">{HELP_AREAS.find((area) => area.id === topic.area)?.label}</span>
                </Link>
              ))}
              <button type="button" className="btn btn-secondary mt-3" onClick={() => setQuery('')}>Xóa tìm kiếm</button>
            </>
          ) : (
            <>
              <h2 className="mt-5 mb-2 text-lg font-bold">Mục lục</h2>
              {sections.map(({ id, label, topics }) => (
                <details key={id} className="disclosure border-t border-rule">
                  <summary className="cursor-pointer py-3 font-semibold">{label}</summary>
                  {topics.map((topic) => (
                    <Link key={topic.id} to="/guide" hash={topic.id} className="block py-2.5 pl-3 text-sm">{topic.title}</Link>
                  ))}
                </details>
              ))}
            </>
          )}
        </nav>
        <GuideArticles hash={hash} />
      </div>
    </main>
  );
}

// Typing in the index should not rebuild hundreds of reading sections.
const GuideArticles = memo(function GuideArticles({ hash }: { hash: string }) {
  return (
    <div className="min-w-0 space-y-10">
      {sections.map(({ id, label, topics }) => (
        <section key={id} aria-labelledby={`area-${id}`}>
          <h2 id={`area-${id}`} className="mb-4 text-2xl font-bold text-[#0A2920]">{label}</h2>
          <div className="space-y-4">
            {topics.map((topic) => (
              <article id={topic.id} key={topic.id} tabIndex={-1}
                className={`card scroll-mt-20 p-5 [overflow-wrap:anywhere] ${hash === topic.id ? 'ring-2 ring-lacquer' : ''}`}>
                <h3 className="text-lg font-bold">{topic.title}</h3>
                <p className="mt-2 muted">{topic.purpose}</p>
                <ol className="mt-3 list-decimal space-y-1.5 pl-5 font-content marker:font-body marker:font-bold">
                  {topic.steps.map((step) => <li key={step}>{step}</li>)}
                </ol>
              </article>
            ))}
          </div>
          <Link to="/guide" hash="view-guide" className="mt-4 inline-block py-2 text-sm font-semibold">Về mục lục</Link>
        </section>
      ))}
    </div>
  );
});
