import { createFileRoute } from '@tanstack/react-router';
import { requireUser } from '../lib/guards';
import { TeacherHome } from '../components/home/TeacherHome';

export const Route = createFileRoute('/teacher')({ beforeLoad: requireUser('teacher'), component: TeacherHome });
