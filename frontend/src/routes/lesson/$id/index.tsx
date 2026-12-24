import { createFileRoute } from '@tanstack/react-router';
import { lessonOr404, requireUser } from '../../../lib/guards';
import { isVisibleForStudent } from '../../../lib/storage';
import { getJoined } from '../../../lib/class-session';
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
  return <LessonPage key={lesson.id} initial={lesson} mode={user.role} />;
}
