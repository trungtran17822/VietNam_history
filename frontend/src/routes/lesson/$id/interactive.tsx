import { createFileRoute } from '@tanstack/react-router';
import { lessonOr404, requireUser } from '../../../lib/guards';
import { getClassLesson, isVisibleForStudent } from '../../../lib/storage';
import { getJoined } from '../../../lib/class-session';
import { ClassVersionNote } from '../../../components/ClassVersionNote';
import { LessonHidden } from '../../../components/LessonPage';
import { StageLoop } from '../../../components/StageLoop';

export const Route = createFileRoute('/lesson/$id/interactive')({
  validateSearch: (search: Record<string, unknown>): { step?: number } => (Number(search.step) >= 1 ? { step: Number(search.step) } : {}),
  beforeLoad: requireUser(),
  loader: ({ params }) => lessonOr404(params.id),
  component: InteractiveRoute
});

function InteractiveRoute() {
  const lesson = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  const { step } = Route.useSearch();
  // A student in a live class session for this lesson may open it before it is published.
  if (!lesson || (user.role === 'student' && !isVisibleForStudent(lesson) && !getJoined(lesson.id))) return <LessonHidden />;
  const sent = user.role === 'student' ? getClassLesson(lesson.id) : null;
  // A new version from the class starts the screen again: its choices and questions may differ.
  const version = sent ? `${lesson.id}@${sent.sentAt}` : lesson.id;
  return (
    <>
      {sent && <ClassVersionNote lessonId={lesson.id} />}
      <StageLoop key={version} lesson={lesson} role={user.role} initialStep={step} />
    </>
  );
}
