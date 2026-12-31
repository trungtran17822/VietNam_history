// The teacher's grade picker ("Chọn khối"). Choosing a grade turns the library into that grade's
// Kết nối tri thức book (GradeLibrary). Design: docs/design/curriculum/BAN_GIAO_CLAUDE.md, no popup.
import { GRADES } from '../../lib/grade-library';
import { Icon } from '../ui';
import './grade-picker.css';

export function GradePicker({ grade, onChange }: { grade: number | null; onChange: (grade: number | null) => void }) {
  return (
    <div className="grade-trigger">
      <Icon name="layers" className="grade-trigger-icon" />
      <select
        id="select-grade"
        className="grade-library-select"
        aria-label="Chọn khối"
        value={grade ?? ''}
        onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}
      >
        <option value="">{grade === null ? 'Chọn khối' : 'Tất cả khối'}</option>
        {GRADES.map((value) => <option key={value} value={value}>Khối {value}</option>)}
      </select>
      <Icon name="chevron" className="grade-trigger-chevron" />
    </div>
  );
}
