import { createFileRoute } from '@tanstack/react-router';
import { useCallback } from 'react';
import { CurriculumPage } from '../components/curriculum/CurriculumPage';
import { loadCompiledCurriculum } from '../data/contentLoader';
import { validateCurriculumSearch, type CurriculumSearch } from '../lib/curriculum-view';
import { requireUser } from '../lib/guards';

// #/curriculum?view=books&grade=11&series=cd&q=...: the Ministry's history programme and the three textbook
// series' tables of contents (catalogue only), linked to the app's lessons.
export const Route = createFileRoute('/curriculum')({
  beforeLoad: requireUser('teacher'),
  validateSearch: validateCurriculumSearch,
  loader: () => loadCompiledCurriculum(),
  component: CurriculumRoute
});

function CurriculumRoute() {
  const map = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onSearch = useCallback(
    (next: CurriculumSearch, replace = false) => void navigate({ search: validateCurriculumSearch(next), replace, resetScroll: false }),
    [navigate]
  );
  return <CurriculumPage map={map} search={search} onSearch={onSearch} />;
}
