// One lesson in a dashboard library: cover, title, one meta line, one main action.
// Teachers get "Soạn thảo" beside it and the rest in the "⋯" menu.
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { exportLessonDocx, exportLessonPdf } from '../../lib/docx-export';
import { shortDate } from '../../lib/home';
import { plainTitle, type KnttPlace } from '../../lib/grade-library';
import { getLessonChapter } from '../../lib/illustration';
import { usesOpinionSummary } from '../../lib/lesson-schema';
import { duplicateLesson, getLessonProgress, getStudentRun, type AppLesson } from '../../lib/storage';
import { Thumbnail } from '../Thumbnail';
import { Icon, StatusChip } from '../ui';
import { CardMenu } from './CardMenu';

export function LessonCard({ lesson, role, onChanged, onDelete, place }: {
  lesson: AppLesson;
  role: 'teacher' | 'student';
  onChanged?: () => void;
  onDelete?: (lesson: AppLesson) => void;
  /** Where the lesson sits in the KNTT book of the chosen grade: shown instead of the app's chapter and numbering. */
  place?: KnttPlace;
}) {
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const chapter = getLessonChapter(lesson);
  const teacher = role === 'teacher';
  const progress = teacher ? 0 : getLessonProgress(lesson.id).progress;
  const canTry = !usesOpinionSummary(lesson) && Boolean(lesson.question?.variables.length);
  const tried = !teacher && canTry && Boolean(getStudentRun(lesson.id));
  const where = place ? place.chapterLabel : chapter.shortLabel;
  const title = place ? plainTitle(lesson.title) : lesson.title;
  const meta = teacher
    ? [where, lesson.class, shortDate(lesson.date)]
    : [where, lesson.era];

  return (
    <article className="lesson-card lesson-manage-card card-lift" data-menu-open={menuOpen || undefined}>
      <Link to="/lesson/$id" params={{ id: lesson.id }} className="lesson-card-art group" tabIndex={-1} aria-hidden="true">
        <Thumbnail lesson={lesson} showModeBadge badge={place?.label} />
        {progress > 0.02 && (
          <span className="lesson-card-progress" style={{ ['--p' as string]: `${Math.min(100, Math.round(progress * 100))}%` }} />
        )}
      </Link>
      <div className="lesson-card-body">
        <p className="lesson-card-meta">
          <span className="truncate">{meta.filter(Boolean).join(' · ')}</span>
          {teacher && <StatusChip status={lesson.status} />}
          {tried && <span className="lesson-card-done"><Icon name="check" /> Đã thử</span>}
        </p>
        <h3 className="lesson-card-title">
          <Link to="/lesson/$id" params={{ id: lesson.id }}>{title}</Link>
        </h3>
        <div className="lesson-card-actions">
          <Link to="/lesson/$id" params={{ id: lesson.id }} className="btn btn-primary btn-sm">
            <Icon name="play" /> {teacher ? 'Vào bài' : progress > 0.02 ? 'Học tiếp' : 'Học'}
          </Link>
          {teacher ? (
            <>
              <Link to="/lesson/$id/edit" params={{ id: lesson.id }} className="btn btn-secondary btn-sm btn-card-edit">
                <Icon name="edit" /> Soạn thảo
              </Link>
              <CardMenu
                label={`Thêm thao tác: ${lesson.title}`}
                className="ml-auto"
                onOpenChange={setMenuOpen}
                actions={[
                  { label: 'Dạy 6 bước', icon: 'screen', onSelect: () => navigate({ to: '/lesson/$id/interactive', params: { id: lesson.id }, search: {} }) },
                  { label: 'Xem như học sinh', icon: 'eye', onSelect: () => navigate({ to: '/lesson/$id/preview', params: { id: lesson.id } }) },
                  { label: 'Nhân bản', icon: 'copy', onSelect: () => { duplicateLesson(lesson.id); onChanged?.(); } },
                  { label: 'Xuất Word', icon: 'download', onSelect: () => exportLessonDocx(lesson) },
                  { label: 'Xuất PDF', icon: 'download', onSelect: () => exportLessonPdf(lesson) },
                  { label: 'Xoá', icon: 'trash', danger: true, onSelect: () => onDelete?.(lesson) }
                ]}
              />
            </>
          ) : (
            canTry && (
              <Link to="/lesson/$id/interactive" params={{ id: lesson.id }} search={{ step: 3 }} className="btn btn-secondary btn-sm">
                Thử cách khác
              </Link>
            )
          )}
        </div>
      </div>
    </article>
  );
}
