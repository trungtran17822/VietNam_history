// Teacher dashboard: the next class with one "Bắt đầu dạy" button, three shortcuts, then the library.
import { Link, useNavigate } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { currentUser } from '../../lib/auth';
import { isFeatureEnabled } from '../../config/featureFlags';
import { nextClassLesson, shortDate } from '../../lib/home';
import { getLessonModeKind } from '../../lib/illustration';
import { deleteLesson, getAllLessons, type AppLesson } from '../../lib/storage';
import { today } from '../../lib/text';
import { Thumbnail } from '../Thumbnail';
import { TeacherWeaknessCard } from '../TeacherWeaknessCard';
import { AtlasCard, HubTile, Icon, Modal, StatusChip } from '../ui';
import { LessonCard } from './LessonCard';
import { Library } from './Library';

export function TeacherHome() {
  const navigate = useNavigate();
  const [lessons, setLessons] = useState(getAllLessons);
  const [pendingDelete, setPendingDelete] = useState<AppLesson | null>(null);
  const refresh = () => setLessons(getAllLessons());
  const now = today();
  const next = useMemo(() => nextClassLesson(lessons, now), [lessons, now]);
  const published = lessons.filter((l) => l.status === 'Đã dạy').length;
  const name = currentUser()?.displayName;
  const createLesson = () => void navigate({ to: '/lesson/$id/edit', params: { id: 'new' } });

  return (
    <main id="view-teacher-dashboard" className="app-view active hub-page overflow-x-clip">
      <header className="hub-head">
        <div>
          <h1>Bài giảng</h1>
          <p className="hub-sub">{name ? `Chào ${name.replace(/^Thầy |^Cô /, (m) => m.toLowerCase())} · ` : ''}{lessons.length} bài · {published} đã phát hành</p>
        </div>
        <button id="btn-create-lesson" type="button" className="btn btn-primary" onClick={createLesson}>
          <Icon name="plus" /> Tạo bài mới
        </button>
      </header>

      {next && (
        <section className="classroom-feature next-class" aria-label="Tiết tiếp theo">
          <div className="feature-copy">
            <p className="next-class-meta">
              <span className="next-class-when">{next.date === now ? 'Dạy hôm nay' : next.status === 'Đã lên lịch' ? 'Tiết sắp tới' : 'Bài gợi ý'}</span>
              <span aria-hidden>·</span> {shortDate(next.date)} <span aria-hidden>·</span> {next.class} <StatusChip status={next.status} />
            </p>
            <h2>{next.title}</h2>
            <div className="feature-actions">
              <Link to="/lesson/$id/interactive" params={{ id: next.id }} search={{}} className="btn btn-primary btn-lg" data-start-class>
                <Icon name="play" /> Bắt đầu dạy
              </Link>
              <Link to="/lesson/$id" params={{ id: next.id }} className="btn btn-secondary">Xem bài</Link>
              <Link to="/lesson/$id/edit" params={{ id: next.id }} className="btn btn-quiet next-class-edit"><Icon name="edit" /> Soạn thảo</Link>
            </div>
          </div>
          <div className="feature-art group">
            <Thumbnail lesson={next} showOverlays={false} priority />
            <span>{getLessonModeKind(next) === 'diorama_3d' ? 'Sa bàn 3D' : 'Kể chuyện'}</span>
          </div>
        </section>
      )}

      <nav className="hub-tiles" aria-label="Lối tắt">
        {isFeatureEnabled('enableTeacherCopilot') && <HubTile to="/copilot" icon="spark" title="Trợ lý soạn bài" hint="Soạn bài, ra đề kiểm tra" />}
        <AtlasCard />
        {(isFeatureEnabled('enableAdaptiveReview') || isFeatureEnabled('enablePracticeHub')) && (
          <HubTile to="/review" icon="target" title="Ôn luyện" hint="Sổ tay, ôn nhanh, đề mẫu" />
        )}
        <HubTile to="/curriculum" icon="book" title="Chương trình & SGK" hint="Yêu cầu cần đạt, mục lục ba bộ sách" />
      </nav>

      <TeacherWeaknessCard lessons={lessons} />

      <Library
        lessons={lessons}
        role="teacher"
        title="Thư viện"
        renderCard={(lesson) => <LessonCard lesson={lesson} role="teacher" onChanged={refresh} onDelete={setPendingDelete} />}
        empty={
          <>
            <p>Chưa có bài giảng nào.</p>
            <button type="button" className="btn btn-primary" onClick={createLesson}><Icon name="plus" /> Tạo bài đầu tiên</button>
          </>
        }
      />

      <Modal
        id="modal-confirm-delete"
        open={Boolean(pendingDelete)}
        title="Xoá bài giảng?"
        onClose={() => setPendingDelete(null)}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setPendingDelete(null)}>Giữ lại</button>
            <button type="button" className="btn btn-primary" onClick={() => { deleteLesson(pendingDelete!.id); setPendingDelete(null); refresh(); }}>Xoá bài giảng</button>
          </>
        }
      >
        <p>Bài “{pendingDelete?.title}” sẽ bị xoá khỏi máy này. Không hoàn tác được.</p>
      </Modal>
    </main>
  );
}
