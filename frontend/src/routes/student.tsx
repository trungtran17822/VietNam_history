import { createFileRoute } from '@tanstack/react-router';
import { requireUser } from '../lib/guards';
import { StudentHome } from '../components/home/StudentHome';

export const Route = createFileRoute('/student')({ beforeLoad: requireUser('student'), component: StudentHome });
