import { createFileRoute } from '@tanstack/react-router';
import { lessonOr404, requireUser } from '../../../lib/guards';
import { getClassLesson, isVisibleForStudent } from '../../../lib/storage';
import { getJoined } from '../../../lib/class-session';
import { ClassVersionNote } from '../../../components/ClassVersionNote';
import { LessonHidden, LessonPage } from '../../../components/LessonPage';

export const Route = createFileRoute('/lesson/$id/')({
  beforeLoad: requireUser(),
  loader: ({ params }) => lessonOr404(params.id),
  component: LessonRoute
});

function LessonRoute() {
  const lesson = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  // A student in a live class session for this lesson may open it before it is published.
  if (!lesson || (user.role === 'student' && !isVisibleForStudent(lesson) && !getJoined(lesson.id))) return <LessonHidden />;
  const sent = user.role === 'student' ? getClassLesson(lesson.id) : null;
  // A new version from the class starts the screen again: its choices and questions may differ.
  const version = sent ? `${lesson.id}@${sent.sentAt}` : lesson.id;
  return (
    <>
      {sent && <ClassVersionNote lessonId={lesson.id} />}
      <LessonPage key={version} initial={lesson} mode={user.role} />
    </>
  );
}
