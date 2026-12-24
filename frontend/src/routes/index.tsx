import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { currentUser, type Role } from '../lib/auth';
import { hubOf } from '../lib/guards';
import { LoginScreen } from '../components/login/LoginScreen';

type LoginSearch = { redirect?: string; role?: Role };

/** Deep links the sign-in may return to (others fall back to the role's dashboard). */
const RETURNABLE = /^(?:\/lesson\/|\/(?:atlas|guide|copilot)(?:[?#]|$))/;

export const Route = createFileRoute('/')({
  // `role` keeps the chosen role in the URL: a teacher can share `classroom.html#/?role=student` with the class.
  validateSearch: (search: Record<string, unknown>): LoginSearch => ({
    ...(typeof search.redirect === 'string' ? { redirect: search.redirect } : {}),
    ...(search.role === 'student' || search.role === 'teacher' ? { role: search.role } : {})
  }),
  beforeLoad: ({ search }) => {
    const user = currentUser();
    if (user) throw redirect({ to: search.redirect ?? hubOf(user.role) });
  },
  component: LoginRoute
});

function LoginRoute() {
  const { redirect: requested, role } = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  return (
    <LoginScreen
      role={role ?? 'teacher'}
      // A link that names a role (`?role=student`) came for the account form: show it unfolded.
      formOpen={role !== undefined}
      onRoleChange={(next) =>
        void navigate({ search: (prev) => ({ ...prev, role: next === 'teacher' ? undefined : next }), replace: true })
      }
      onSignedIn={(next) => {
        if (requested && RETURNABLE.test(requested)) router.history.push(requested);
        else void navigate({ to: hubOf(next) });
      }}
    />
  );
}
