// Student dashboard: join the class with its code, or pick up the last lesson; three study shortcuts;
// then the published lessons.
import { Link } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { MAX_STUDENT_EXAMS, getAllFsrsCards, loadStudyHubState } from '@packages/offline-store/index';
import { computeRetrievability } from '@packages/adaptive-engine/index';
import { isFeatureEnabled } from '../../config/featureFlags';
import { isConfigured } from '../../lib/class-session';
import { continueLesson } from '../../lib/home';
import { getLessonChapter, getLessonModeKind } from '../../lib/illustration';
import { getLastLessonId, getLessonProgress, getVisibleForStudent } from '../../lib/storage';
import { JoinClassForm } from '../JoinClassForm';
import { Thumbnail } from '../Thumbnail';
import { AtlasCard, HubTile, Icon } from '../ui';
import { LessonCard } from './LessonCard';
import { Library } from './Library';

export function StudentHome() {
  const lessons = useMemo(getVisibleForStudent, []);
  const resume = useMemo(() => continueLesson(lessons, getLastLessonId()), [lessons]);
  const [hub, setHub] = useState({ streak: 0, decaying: 0, usedExams: 0 });
  const review = isFeatureEnabled('enableAdaptiveReview') || isFeatureEnabled('enablePracticeHub');

  useEffect(() => {
    let alive = true;
    Promise.all([loadStudyHubState(), getAllFsrsCards()])
      .then(([state, cards]) => {
        if (!alive) return;
        setHub({
          streak: state.retention.streakDays,
          decaying: cards.filter((c) => c.reps > 0 && computeRetrievability(c) < 0.72).length,
          usedExams: Math.max(state.savedExams.length, state.totalExamsCreatedCount)
        });
      })
      .catch(() => {
        // Offline / private storage: the tiles simply show no badge.
      });
    return () => {
      alive = false;
    };
  }, []);

  const lesson = resume?.lesson;
  const progress = lesson ? getLessonProgress(lesson.id).progress : 0;
  const joinable = isConfigured();

  return (
    <main id="view-student-dashboard" className="app-view active hub-page overflow-x-clip">
      <header className="hub-head">
        <div>
          <h1>Bài học</h1>
          <p className="hub-sub">{lessons.length} bài đã mở{hub.streak > 0 ? ` · chuỗi ${hub.streak} ngày học` : ''}</p>
        </div>
      </header>

      <div className={`student-start${joinable ? '' : ' is-single'}`}>
        {joinable && (
          <section className="join-card" aria-labelledby="join-title">
            <h2 id="join-title">Vào lớp</h2>
            <p>Nhập mã thầy cô chiếu trên màn hình.</p>
            <JoinClassForm />
          </section>
        )}

        {lesson && (
          <section className="classroom-feature resume-card" aria-label={resume?.resumed ? 'Học tiếp' : 'Bắt đầu học'}>
            <div className="feature-copy">
              <p className="next-class-meta">
                <span className="next-class-when">{resume?.resumed ? 'Học tiếp' : 'Bắt đầu từ đây'}</span>
                <span aria-hidden>·</span> {getLessonChapter(lesson).shortLabel}
                {lesson.era && <><span aria-hidden>·</span> {lesson.era}</>}
              </p>
              <h2>{lesson.title}</h2>
              {progress > 0.02 && (
                <span className="resume-progress" role="img" aria-label={`Đã xem ${Math.round(progress * 100)}%`}>
                  <span style={{ width: `${Math.min(100, Math.round(progress * 100))}%` }} />
                </span>
              )}
              <div className="feature-actions">
                <Link to="/lesson/$id" params={{ id: lesson.id }} className="btn btn-primary btn-lg">
                  <Icon name="play" /> {resume?.resumed ? 'Học tiếp' : 'Khám phá bài học'}
                </Link>
              </div>
            </div>
            <div className="feature-art group">
              <Thumbnail lesson={lesson} showOverlays={false} priority />
              <span>{getLessonModeKind(lesson) === 'diorama_3d' ? 'Sa bàn 3D' : 'Kể chuyện'}</span>
            </div>
          </section>
        )}
      </div>

      <nav className="hub-tiles" aria-label="Lối tắt">
        {review && (
          <HubTile to="/review" search={{ tab: 'quick' }} icon="clock" title="Ôn nhanh 5 phút" hint="Câu hỏi đúng phần em hay quên"
            badge={hub.decaying > 0 ? `${hub.decaying} cần ôn` : undefined} />
        )}
        {review && (
          <HubTile to="/review" search={{ tab: 'exams' }} icon="target" title="Luyện đề" hint="15 phút, 1 tiết, giữa kỳ, cuối kỳ"
            badge={`${hub.usedExams}/${MAX_STUDENT_EXAMS} đề`} />
        )}
        <AtlasCard />
      </nav>

      <Library
        lessons={lessons}
        role="student"
        title="Thư viện bài học"
        renderCard={(l) => <LessonCard lesson={l} role="student" />}
        empty={<p>Thầy cô chưa phát hành bài nào.</p>}
      />
    </main>
  );
}
