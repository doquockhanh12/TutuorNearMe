import { ArrowRight, BadgeCheck, BookOpenCheck, MapPin, ShieldCheck } from 'lucide-react';
import CinematicScene from '../../review/CinematicScene.jsx';
import { DemoLink } from './PublicPieces.jsx';
import { publicTutors } from '../../data/public.js';

export default function LearnerHero({
  searchTarget = '#finder',
  tutorsTarget = '#tutors',
  catalogOnly = false,
}) {
  return (
    <section className="public-hero public-hero--learner">
      <CinematicScene kind="learner" />
      <div className="public-wrap public-hero__grid">
        <div className="public-hero__copy">
          <span className="public-hero__eyebrow">HỒ SƠ GIA SƯ MINH BẠCH</span>
          <h1>
            Tìm đúng gia sư, đúng khu vực,
            <br />
            <em>đúng lịch rảnh.</em>
          </h1>
          <p>
            Tìm sinh viên gia sư theo đúng môn, khu vực, thời gian rảnh và mức phí gia đình mong
            muốn — tất cả trong một trải nghiệm rõ ràng, dễ so sánh.
          </p>
          <div className="public-hero__actions">
            <a className="public-btn public-btn--yellow" href={searchTarget}>
              Tìm gia sư ngay <ArrowRight size={18} />
            </a>
            <a className="public-hero__text-link" href={tutorsTarget}>
              {catalogOnly ? 'Xem danh mục môn học' : 'Xem danh sách gia sư'} ↘
            </a>
            <DemoLink to="/learner/search" className="public-btn--outline">
              Mở tìm kiếm nâng cao
            </DemoLink>
          </div>
          <div className="public-hero__proof">
            {!catalogOnly && <span>
              <BadgeCheck size={16} />
              <strong>{publicTutors.length} hồ sơ</strong> đang sẵn sàng
            </span>}
            <span>
              <MapPin size={16} />
              Hồ sơ &amp; khu vực rõ ràng
            </span>
            <span>
              <BookOpenCheck size={16} />
              Hỗ trợ 1-1 &amp; online
            </span>
            <span>
              <ShieldCheck size={16} />
              Bảo mật địa chỉ gia đình
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
