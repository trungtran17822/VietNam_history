// What a reader sees when a screen crashes, instead of the router's English default.
import type { ErrorComponentProps } from '@tanstack/react-router';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { noteError } from '../lib/feedback';

const FeedbackDialog = lazy(() => import('./FeedbackDialog'));

export function ErrorPage({ error }: ErrorComponentProps) {
  const [reporting, setReporting] = useState(false);
  const close = useCallback(() => setReporting(false), []);
  // React handles this error itself, so the window listeners never hear of it.
  useEffect(() => noteError(error), [error]);
  return (
    <main id="view-error" className="app-view active mx-auto flex max-w-2xl flex-col items-start gap-4 px-4 py-16">
      <h1 className="t-3xl font-semibold">Trang này đang gặp lỗi</h1>
      <p>Bài đã lưu và tiến độ học vẫn còn trên máy này. Tải lại trang thường là đủ; nếu vẫn lỗi, báo cho nhóm Chạm Sử giúp nhé.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className="btn btn-primary" onClick={() => location.reload()}>Tải lại trang</button>
        <a href="#/" className="btn btn-secondary" onClick={() => setTimeout(() => location.reload())}>Về trang chính</a>
        <button type="button" className="btn btn-quiet underline" onClick={() => setReporting(true)}>Báo lỗi này</button>
      </div>
      {reporting && <Suspense fallback={null}><FeedbackDialog onClose={close} /></Suspense>}
    </main>
  );
}
