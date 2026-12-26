// Route guards: every page except login and #/fonttest needs the demo login; some need a role.
import { notFound, redirect } from '@tanstack/react-router';
import { currentUser, type Role } from './auth';
import { getLesson, studentLesson } from './storage';

export const hubOf = (role: Role) => (role === 'teacher' ? '/teacher' : '/student');

export function requireUser(role?: Role) {
  return ({ location }: { location: { href: string } }) => {
    const user = currentUser();
    // Pass the requested path to the login form so it can restore supported deep links.
    if (!user) throw redirect({ to: '/', search: { redirect: location.href } });
    if (role && user.role !== role) throw redirect({ to: hubOf(user.role) });
    return { user };
  };
}

/**
 * Route loader helper: the lesson (for a student, the version their class was sent), or a 404 (root notFoundComponent, which suggests lessons with a similar name).
 * A lesson that exists but is not visible to a student yet is the route's own concern ("Bài học chưa mở").
 */
export function lessonOr404(id: string) {
  const lesson = currentUser()?.role === 'student' ? studentLesson(id) : getLesson(id);
  if (!lesson) throw notFound({ data: { lessonId: id } });
  return lesson;
}
