import LearnerHero from './LearnerHero.jsx';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BadgeCheck, BookOpenCheck, CalendarDays, MapPin, Search, ShieldCheck, SlidersHorizontal, Star } from 'lucide-react';
import { PublicDialog, PublicFooter, PublicHeader, SectionHead } from './PublicChrome.jsx';
import { DemoLink, PublicTutorCard } from './PublicPieces.jsx';
import { photo, publicTutors } from '../../data/public.js';
import { useSavedTutors } from '../domain/DemoDomainContext.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

const needs = [
  ['01', 'mathematics', 'Củng cố kiến thức', 'Lấp phần kiến thức còn hổng và học lại theo nhịp dễ hiểu hơn.', 'Toán', 'blue'],
  ['02', 'english', 'Nâng điểm trên lớp', 'Ôn đúng trọng tâm, luyện bài đều và theo sát tiến độ ở trường.', 'Tiếng Anh', 'red'],
  ['03', 'literature', 'Chuẩn bị kỳ thi', 'Lập kế hoạch học rõ ràng theo mục tiêu và thời gian còn lại.', 'Ngữ văn', 'yellow'],
  ['04', 'physics', 'Học theo mục tiêu riêng', 'Chọn gia sư phù hợp với mục tiêu ngoại ngữ hoặc kỹ năng cụ thể.', 'Vật lý', 'cyan'],
];

export default function LearnerLanding() {
  const navigate = useNavigate();
  const [subject, setSubject] = useState('Tất cả môn');
  const [time, setTime] = useState('Mọi khung giờ');
  const [budget, setBudget] = useState('Mọi mức phí');
  const [sort, setSort] = useState('recommended');
  const [saved, setSaved] = useSavedTutors();
  const [dialog, setDialog] = useState(null);

  const showTutor = (item, text) => setDialog({ title: item.name, text, tutorId: item.id });
  const toggleSave = (id) => setSaved((ids) => ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

  const filtered = useMemo(() =>
    publicTutors
      .filter((t) => (subject === 'Tất cả môn' || t.subject === subject) && (time === 'Mọi khung giờ' || t.time === time) && (budget === 'Mọi mức phí' || t.fee <= Number(budget)))
      .sort((a, b) => sort === 'price' ? a.fee - b.fee : sort === 'rating' ? b.rating - a.rating : publicTutors.indexOf(a) - publicTutors.indexOf(b)),
    [subject, time, budget, sort]
  );

  const apply = () => document.getElementById('tutors')?.scrollIntoView({ behavior: 'smooth' });

  return (
    <div className="public-page public-page--learner">
      <PublicHeader kind="learner" onInfo={(title, text) => setDialog({ title, text })}/>
      <main>
        <LearnerHero />

        {/* Finder Section */}
        <section className="public-section public-learner-finder" id="finder">
          <div className="public-wrap">
            <div className="public-finder__intro">
              <div>
                <span className="public-kicker">TÌM THEO ĐIỀU QUAN TRỌNG NHẤT</span>
                <h2>Cho TutorNearMe biết bạn đang cần gì.</h2>
              </div>
              <p>Môn học · lịch rảnh · mức phí. Địa chỉ cụ thể được dùng khi đặt lớp trực tiếp. Lọc nhanh trước khi so sánh hồ sơ.</p>
            </div>
            <div className="public-finder__fields public-finder__fields--four">
              <label>Môn học
                <select value={subject} onChange={(e) => setSubject(e.target.value)}>
                  <option>Tất cả môn</option>
                  {[...new Set(publicTutors.map((t) => t.subject))].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>Lịch rảnh
                <select value={time} onChange={(e) => setTime(e.target.value)}>
                  <option>Mọi khung giờ</option>
                  <option>Buổi chiều</option>
                  <option>Buổi tối</option>
                  <option>Cuối tuần</option>
                </select>
              </label>
              <label>Mức phí
                <select value={budget} onChange={(e) => setBudget(e.target.value)}>
                  <option>Mọi mức phí</option>
                  <option value="180000">Đến 180.000đ</option>
                  <option value="220000">Đến 220.000đ</option>
                </select>
              </label>
              <button className="public-btn public-btn--blue" onClick={apply}>
                <Search size={18}/> Tìm gia sư
              </button>
            </div>
          </div>
        </section>

        {/* Needs Grid with Coral Bloom Icons */}
        <section className="public-section public-learner-needs" id="needs">
          <div className="public-wrap">
            <SectionHead kicker="BẮT ĐẦU TỪ NHU CẦU THẬT" title="Hôm nay bạn muốn cải thiện điều gì?"/>
            <div className="public-learner-needs__grid">
              {needs.map(([n, iconName, title, desc, preset, tone]) => (
                <button
                  type="button"
                  className={`public-learner-need tone-${tone}`}
                  key={n}
                  onClick={() => { setSubject(preset); apply(); }}
                >
                  <div className="public-learner-need__top">
                    <span>{n}</span>
                    <TNMIcon name={iconName} size={44} animated />
                  </div>
                  <h3>{title}</h3>
                  <p>{desc}</p>
                  <ArrowRight size={20}/>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Tutor Results Section */}
        <section className="public-section public-learner-tutors" id="tutors">
          <div className="public-wrap">
            <div className="public-results-head">
              <SectionHead
                kicker="GIA SƯ PHÙ HỢP VỚI BẠN"
                title="Học cùng người truyền cảm hứng."
                text="So sánh môn học, lịch rảnh, địa chỉ học cụ thể và mức phí trước khi kết nối."
              />
              <div className="public-results-head__tools">
                <span>{filtered.length} gia sư phù hợp</span>
                <label>
                  <SlidersHorizontal size={16}/> Sắp xếp
                  <select value={sort} onChange={(e) => setSort(e.target.value)}>
                    <option value="recommended">Gợi ý</option>
                    <option value="rating">Đánh giá</option>
                    <option value="price">Mức phí thấp</option>
                  </select>
                </label>
              </div>
            </div>

            {filtered.length ? (
              <div className="public-tutor-grid">
                {filtered.map((t) => (
                  <PublicTutorCard
                    key={t.id}
                    tutor={t}
                    to={`/tutors/${t.id}`}
                    saved={saved.includes(t.id)}
                    onSave={toggleSave}
                    onOpen={(item) => showTutor(item, `${item.bio} ${item.university}. Học phí minh họa ${new Intl.NumberFormat('vi-VN').format(item.fee)}đ/buổi.`)}
                  />
                ))}
              </div>
            ) : (
              <div className="public-empty">
                <TNMIcon name="empty_search" size={56} animated />
                <h3>Chưa có gia sư khớp bộ lọc</h3>
                <p>Thử đổi môn học, lịch hoặc mức phí.</p>
                <button className="public-btn public-btn--blue" onClick={() => { setSubject('Tất cả môn'); setTime('Mọi khung giờ'); setBudget('Mọi mức phí'); }}>
                  Xóa bộ lọc
                </button>
              </div>
            )}

            <div className="public-section__end">
              <DemoLink to="/learner/search" className="public-btn--outline-blue">
                Xem trang tìm kiếm đầy đủ
              </DemoLink>
            </div>
          </div>
        </section>

        {/* Confidence Section with Coral Bloom Icons */}
        <section className="public-section public-confidence">
          <div className="public-wrap public-confidence__grid">
            <div>
              <SectionHead
                kicker="VÌ SAO DỄ QUYẾT ĐỊNH HƠN?"
                title="Thông tin cần thiết được trình bày trước khi bạn gửi yêu cầu."
                text="TutorNearMe ưu tiên sự rõ ràng để gia đình không phải hỏi từng thông tin cơ bản."
                light
              />
              <a href="#tutors">Xem hồ sơ mẫu <ArrowRight size={18}/></a>
            </div>
            <div className="public-confidence__list">
              <span>
                <TNMIcon name="reading_materials" size={32} animated />
                Môn học & kinh nghiệm
              </span>
              <span>
                <TNMIcon name="schedule" size={32} animated />
                Lịch rảnh phù hợp
              </span>
              <span>
                <TNMIcon name="classroom_location" size={32} animated />
                Địa chỉ cụ thể
              </span>
              <span>
                <TNMIcon name="id_verified" size={32} animated />
                Hồ sơ minh bạch
              </span>
            </div>
          </div>
        </section>

        {/* Privacy & Address Section */}
        <section className="public-section public-map-section public-map-section--learner">
          <div className="public-wrap public-map-section__grid">
            <div className="public-value-card">
              <div className="public-value-card__icon">
                <TNMIcon name="trusted_support" size={64} animated />
              </div>
              <h3>Bảo mật địa chỉ & Quyền riêng tư</h3>
              <p>Địa chỉ cụ thể của gia đình và học viên luôn được bảo mật, chỉ chia sẻ khi hai bên chính thức xác nhận lớp học.</p>
            </div>
            <div>
              <SectionHead
                kicker="AN TOÀN & MINH BẠCH"
                title="Học gần hơn để duy trì lịch học nhẹ nhàng hơn."
                text="Với lớp trực tiếp, thông tin địa chỉ học được quản lý rõ ràng và tôn trọng tuyệt đối quyền riêng tư của gia đình."
              />
              <div className="public-privacy">
                <ShieldCheck size={21}/>
                <span>
                  <strong>Tôn trọng riêng tư</strong>
                  <small>Hệ thống không công khai địa chỉ nhà riêng tư của người học trên trang tìm kiếm.</small>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 4 Steps Section with Coral Bloom Icons */}
        <section className="public-section public-learner-how" id="how">
          <div className="public-wrap">
            <SectionHead
              kicker="MỘT LUỒNG RÕ RÀNG"
              title="Từ nhu cầu đến buổi học đầu tiên"
              text="Không cần vòng vo qua nhiều bước không cần thiết."
            />
            <div className="public-learner-how__grid">
              {[
                ['1', 'find_tutor', 'Chọn điều bạn cần', 'Môn, địa chỉ cụ thể, thời gian và học phí.'],
                ['2', 'compare_tutors', 'So sánh hồ sơ', 'Xem năng lực, lịch rảnh, phí và đánh giá.'],
                ['3', 'post_class', 'Gửi yêu cầu học', 'Chia sẻ mục tiêu và khung giờ mong muốn.'],
                ['4', 'completed_lesson', 'Theo dõi & đánh giá', 'Xem trạng thái buổi học và phản hồi sau học.'],
              ].map(([n, iconName, t, d]) => (
                <div key={n} className="public-learner-how__card">
                  <div className="public-learner-how__header">
                    <b>{n}</b>
                    <TNMIcon name={iconName} size={42} animated />
                  </div>
                  <h3>{t}</h3>
                  <p>{d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Offer / Rights Section */}
        <section className="public-section public-learner-offer" id="offers">
          <div className="public-wrap public-learner-offer__grid">
            <div>
              <span className="public-kicker">QUYỀN LỢI KHI BẮT ĐẦU</span>
              <h2>Đủ thông tin để thử một lựa chọn mà không bị áp lực.</h2>
              <p>Xem và so sánh thông tin trước khi gửi yêu cầu học — không cần cam kết khi còn cân nhắc.</p>
              <DemoLink to="/learner/search" className="public-btn--yellow">Bắt đầu khám phá</DemoLink>
            </div>
            <div className="public-learner-offer__seal">
              <TNMIcon name="success_badge" size={76} animated />
              <strong>Chọn rõ ràng.<br/>Học tự tin.</strong>
            </div>
          </div>
        </section>

        {/* Learning Stories Section */}
        <section className="public-section public-learner-stories" id="stories">
          <div className="public-wrap">
            <SectionHead
              kicker="GÓC PHỤ HUYNH & HỌC SINH"
              title="Những câu hỏi nên được trả lời trước khi chọn gia sư."
              text="Nội dung hỗ trợ quyết định tìm gia sư, gắn với nhu cầu học thật."
            />
            <div className="public-learner-stories__grid">
              <article className="public-learner-stories__feature">
                <img src={photo.story} alt="Học sinh học cùng gia sư" loading="lazy"/>
                <div>
                  <span>HƯỚNG DẪN CHỌN GIA SƯ</span>
                  <h3>Nên nhìn vào điều gì ngoài điểm số và trường đại học?</h3>
                  <p>Một hồ sơ phù hợp còn nằm ở cách giao tiếp, lịch rảnh, mức phí và khả năng theo sát mục tiêu.</p>
                  <a href="#tutors">Xem hồ sơ mẫu →</a>
                </div>
              </article>
              <article>
                <TNMIcon name="schedule" size={32} animated />
                <span>LỊCH HỌC</span>
                <h3>Lịch nào thực tế để duy trì trong nhiều tuần?</h3>
                <p>Chọn khung giờ học viên còn đủ năng lượng, không chỉ chọn giờ trống.</p>
              </article>
              <article>
                <TNMIcon name="goal_target" size={32} animated />
                <span>MỤC TIÊU</span>
                <h3>Làm sao mô tả mục tiêu để gia sư hiểu nhanh?</h3>
                <p>Nêu phần đang yếu, kết quả mong muốn và mốc thời gian.</p>
              </article>
            </div>
          </div>
        </section>

        {/* Final Callout */}
        <section className="public-final public-final--learner">
          <div className="public-wrap">
            <span>BẮT ĐẦU TỪ 4 THÔNG TIN</span>
            <h2>Môn học. Địa chỉ cụ thể. Lịch rảnh. Mức phí.</h2>
            <p>Đó là đủ để bạn thu hẹp lựa chọn phù hợp hơn.</p>
            <DemoLink to="/learner/search" className="public-btn--yellow">Tìm gia sư ngay</DemoLink>
          </div>
        </section>
      </main>

      <PublicFooter/>
      {dialog && (
        <PublicDialog {...dialog} onClose={() => setDialog(null)}>
          {dialog.tutorId && (
            <div className="public-dialog__links">
              <Link to={`/tutors/${dialog.tutorId}`}>Xem trang hồ sơ</Link>
              <Link to={`/requests/new?tutor=${dialog.tutorId}`}>Tạo yêu cầu học demo</Link>
            </div>
          )}
        </PublicDialog>
      )}
    </div>
  );
}
