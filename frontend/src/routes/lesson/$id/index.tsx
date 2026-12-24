import { createFileRoute } from '@tanstack/react-router';
import { lessonOr404, requireUser } from '../../../lib/guards';
import { isVisibleForStudent } from '../../../lib/storage';
import { LessonHidden, LessonPage } from '../../../components/LessonPage';

export const Route = createFileRoute('/lesson/$id/')({
  beforeLoad: requireUser(),
  loader: ({ params }) => lessonOr404(params.id),
  component: LessonRoute
});

function LessonRoute() {
  const lesson = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  if (!lesson || (user.role === 'student' && !isVisibleForStudent(lesson))) return <LessonHidden />;
  return <LessonPage key={lesson.id} initial={lesson} mode={user.role} />;
}
