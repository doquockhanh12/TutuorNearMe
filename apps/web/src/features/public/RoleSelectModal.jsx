import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, GraduationCap, X } from 'lucide-react';
import useDialogFocus from '../../hooks/useDialogFocus.js';

export default function RoleSelectModal({ onClose }) {
  const dialogRef = useDialogFocus(onClose);

  return (
    <div
      className="public-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="role-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="role-modal-title"
      >
        <button
          type="button"
          className="role-modal__close"
          onClick={onClose}
          aria-label="Đóng"
        >
          <X size={22} aria-hidden="true" />
        </button>

        <div className="role-modal__header">
          <span className="public-kicker">TUTORNEARME · ĐĂNG KÝ TÀI KHOẢN</span>
          <h2 id="role-modal-title">Bạn muốn đăng ký với vai trò nào?</h2>
          <p>
            Vui lòng chọn đối tượng phù hợp để chuyển thẳng đến biểu mẫu đăng ký chuyên biệt dành cho bạn.
          </p>
        </div>

        <div className="role-modal__options">
          <Link
            to="/register/start"
            className="role-modal__card role-modal__card--learner"
            onClick={onClose}
          >
            <div className="role-modal__card-icon" aria-hidden="true">
              <BookOpen size={28} />
            </div>
            <div className="role-modal__card-body">
              <span className="role-modal__badge">Dành cho học sinh &amp; phụ huynh</span>
              <h3>Tôi là Người học / Phụ huynh</h3>
              <p>
                Tìm kiếm gia sư theo môn học, khu vực, lịch rảnh và mức phí. Đặt lịch học thử và theo dõi tiến độ dễ dàng.
              </p>
            </div>
            <span className="public-btn public-btn--blue role-modal__btn">
              Đăng ký Người học <ArrowRight size={16} aria-hidden="true" />
            </span>
          </Link>

          <Link
            to="/register/start?role=tutor"
            className="role-modal__card role-modal__card--tutor"
            onClick={onClose}
          >
            <div className="role-modal__card-icon" aria-hidden="true">
              <GraduationCap size={28} />
            </div>
            <div className="role-modal__card-body">
              <span className="role-modal__badge role-modal__badge--tutor">Dành cho sinh viên &amp; giáo viên</span>
              <h3>Tôi là Gia sư</h3>
              <p>
                Xây dựng hồ sơ năng lực uy tín, tiếp cận học viên tiềm năng quanh khu vực, chủ động quản lý lịch dạy và thu nhập.
              </p>
            </div>
            <span className="public-btn public-btn--yellow role-modal__btn">
              Đăng ký Gia sư <ArrowRight size={16} aria-hidden="true" />
            </span>
          </Link>
        </div>

        <div className="role-modal__footer">
          <span>Đã có tài khoản?</span>{' '}
          <Link to="/login" onClick={onClose}>
            Đăng nhập ngay
          </Link>
        </div>
      </section>
    </div>
  );
}
