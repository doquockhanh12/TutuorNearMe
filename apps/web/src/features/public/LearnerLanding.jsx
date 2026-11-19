import LearnerHero from './LearnerHero.jsx';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BadgeCheck, BookOpenCheck, CalendarDays, MapPin, Search, ShieldCheck, SlidersHorizontal, Star } from 'lucide-react';
import { PublicDialog, PublicFooter, PublicHeader, SectionHead } from './PublicChrome.jsx';
import { DemoLink, PublicTutorCard } from './PublicPieces.jsx';
import { publicTutors } from '../../data/public.js';
import {
  canonicalAvailabilityOptions,
  canonicalFilterLabels,
  canonicalPublicContent,
} from '../../data/canonicalDemoData.js';
import { useSavedTutors } from '../domain/DemoDomainContext.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ParallaxHero, ScrollReveal, StaggerGroup, StaggerItem } from '../../design-system/motion/MotionSystem.jsx';

export default function LearnerLanding() {
  const navigate = useNavigate();
  const {
    photo,
    learnerLandingNeeds,
    learnerLandingBudgetOptions,
    learnerLandingConfidenceItems,
    learnerLandingSteps,
    learnerLandingStories,
  } = canonicalPublicContent;

  const [subject, setSubject] = useState(canonicalFilterLabels.allSubjects);
  const [time, setTime] = useState(canonicalFilterLabels.allTimes);
  const [budget, setBudget] = useState(canonicalFilterLabels.allBudgets);
  const [sort, setSort] = useState('recommended');
  const [saved, setSaved] = useSavedTutors();
  const [dialog, setDialog] = useState(null);

  const showTutor = (item, text) => setDialog({ title: item.name, text, tutorId: item.id });
  const toggleSave = (id) => setSaved((ids) => ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

  const filtered = useMemo(() =>
    publicTutors
      .filter((t) => (subject === canonicalFilterLabels.allSubjects || t.subject === subject) && (time === canonicalFilterLabels.allTimes || t.time === time) && (budget === canonicalFilterLabels.allBudgets || t.fee <= Number(budget)))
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
            <ScrollReveal variant="fade-up">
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
                    <option>{canonicalFilterLabels.allSubjects}</option>
                    {[...new Set(publicTutors.map((t) => t.subject))].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>Lịch rảnh
                  <select value={time} onChange={(e) => setTime(e.target.value)}>
                    {canonicalAvailabilityOptions.map((option) => (
                      <option key={option} value={option}>{option}</option>
                    ))}
                  </select>
                </label>
                <label>Mức phí
                  <select value={budget} onChange={(e) => setBudget(e.target.value)}>
                    {learnerLandingBudgetOptions.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <button className="public-btn public-btn--blue" onClick={apply}>
                  <Search size={18}/> Tìm gia sư
                </button>
              </div>
            </ScrollReveal>
          </div>
        </section>

        {/* Needs Grid with Coral Bloom Icons */}
        <section className="public-section public-learner-needs" id="needs">
          <div className="public-wrap">
            <ScrollReveal variant="fade-up">
              <SectionHead kicker="BẮT ĐẦU TỪ NHU CẦU THẬT" title="Hôm nay bạn muốn cải thiện điều gì?"/>
            </ScrollReveal>
            <StaggerGroup as="div" stagger={0.06} className="public-learner-needs__grid">
              {learnerLandingNeeds.map((need) => (
                <StaggerItem key={need.num} as="div">
                  <button
                    type="button"
                    className={`public-learner-need tone-${need.tone}`}
                    onClick={() => { setSubject(need.preset); apply(); }}
                  >
                    <div className="public-learner-need__top">
                      <span>{need.num}</span>
                      <TNMIcon name={need.iconName} size={76} animated />
                    </div>
                    <h3>{need.title}</h3>
                    <p>{need.desc}</p>
                    <ArrowRight size={20}/>
                  </button>
                </StaggerItem>
              ))}
            </StaggerGroup>
          </div>
        </section>

        {/* Tutor Results Section */}
        <section className="public-section public-learner-tutors" id="tutors">
          <div className="public-wrap">
            <ScrollReveal variant="fade-up">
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
            </ScrollReveal>

            {filtered.length ? (
              <StaggerGroup as="div" stagger={0.05} className="public-tutor-grid">
                {filtered.map((t) => (
                  <StaggerItem key={t.id} as="div">
                    <PublicTutorCard
                      tutor={t}
                      to={`/tutors/${t.id}`}
                      saved={saved.includes(t.id)}
                      onSave={toggleSave}
                      onOpen={(item) => showTutor(item, `${item.bio} ${item.university}. Học phí minh họa ${new Intl.NumberFormat('vi-VN').format(item.fee)}đ/buổi.`)}
                    />
                  </StaggerItem>
                ))}
              </StaggerGroup>
            ) : (
              <ScrollReveal variant="scale-up">
                <div className="public-empty">
                  <TNMIcon name="empty_search" size={84} animated />
                  <h3>Chưa có gia sư khớp bộ lọc</h3>
                  <p>Thử đổi môn học, lịch hoặc mức phí.</p>
                  <button className="public-btn public-btn--blue" onClick={() => { setSubject(canonicalFilterLabels.allSubjects); setTime(canonicalFilterLabels.allTimes); setBudget(canonicalFilterLabels.allBudgets); }}>
                    Xóa bộ lọc
                  </button>
                </div>
              </ScrollReveal>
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
            <ScrollReveal variant="slide-right">
              <div>
                <SectionHead
                  kicker="VÌ SAO DỄ QUYẾT ĐỊNH HƠN?"
                  title="Thông tin cần thiết được trình bày trước khi bạn gửi yêu cầu."
                  text="TutorNearMe ưu tiên sự rõ ràng để gia đình không phải hỏi từng thông tin cơ bản."
                  light
                />
                <a href="#tutors">Xem hồ sơ mẫu <ArrowRight size={18}/></a>
              </div>
            </ScrollReveal>
            <StaggerGroup as="div" stagger={0.06} className="public-confidence__list">
              {learnerLandingConfidenceItems.map((item) => (
                <StaggerItem key={item.label} as="span">
                  <TNMIcon name={item.iconName} size={38} animated confirmed={item.confirmed ? true : undefined} />
                  {item.label}
                </StaggerItem>
              ))}
            </StaggerGroup>
          </div>
        </section>

        {/* Privacy & Address Section */}
        <section className="public-section public-map-section public-map-section--learner">
          <div className="public-wrap public-map-section__grid">
            <ScrollReveal variant="fade-up">
              <div className="public-value-card">
                <div className="public-value-card__icon">
                  <TNMIcon name="trusted_support" size={84} animated />
                </div>
                <h3>Bảo mật địa chỉ & Quyền riêng tư</h3>
                <p>Địa chỉ cụ thể của gia đình và học viên luôn được bảo mật, chỉ chia sẻ khi hai bên chính thức xác nhận lớp học.</p>
              </div>
            </ScrollReveal>
            <ScrollReveal variant="slide-left" delay={0.1}>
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
            </ScrollReveal>
          </div>
        </section>

        {/* 4 Steps Section with Coral Bloom Icons */}
        <section className="public-section public-learner-how" id="how">
          <div className="public-wrap">
            <ScrollReveal variant="fade-up">
              <SectionHead
                kicker="MỘT LUỒNG RÕ RÀNG"
                title="Từ nhu cầu đến buổi học đầu tiên"
                text="Không cần vòng vo qua nhiều bước không cần thiết."
              />
            </ScrollReveal>
            <StaggerGroup as="div" stagger={0.07} className="public-learner-how__grid">
              {learnerLandingSteps.map((item) => (
                <StaggerItem key={item.step} as="div">
                  <div className="public-learner-how__card">
                    <div className="public-learner-how__header">
                      <b>{item.step}</b>
                      <TNMIcon name={item.iconName} size={76} animated />
                    </div>
                    <h3>{item.title}</h3>
                    <p>{item.desc}</p>
                  </div>
                </StaggerItem>
              ))}
            </StaggerGroup>
          </div>
        </section>

        {/* Offer / Rights Section */}
        <section className="public-section public-learner-offer" id="offers">
          <div className="public-wrap public-learner-offer__grid">
            <ScrollReveal variant="slide-right">
              <div>
                <span className="public-kicker">QUYỀN LỢI KHI BẮT ĐẦU</span>
                <h2>Đủ thông tin để thử một lựa chọn mà không bị áp lực.</h2>
                <p>Xem và so sánh thông tin trước khi gửi yêu cầu học — không cần cam kết khi còn cân nhắc.</p>
                <DemoLink to="/learner/search" className="public-btn--yellow">Bắt đầu khám phá</DemoLink>
              </div>
            </ScrollReveal>
            <div className="public-learner-offer__seal">
              <TNMIcon name="success_badge" size={88} confirmed={true} />
              <strong>Chọn rõ ràng.<br/>Học tự tin.</strong>
            </div>
          </div>
        </section>

        {/* Learning Stories Section */}
        <section className="public-section public-learner-stories" id="stories">
          <div className="public-wrap">
            <ScrollReveal variant="fade-up">
              <SectionHead
                kicker="GÓC PHỤ HUYNH & HỌC SINH"
                title="Những câu hỏi nên được trả lời trước khi chọn gia sư."
                text="Nội dung hỗ trợ quyết định tìm gia sư, gắn với nhu cầu học thật."
              />
            </ScrollReveal>
            <StaggerGroup as="div" stagger={0.07} className="public-learner-stories__grid">
              {learnerLandingStories.map((story) => (
                <StaggerItem key={story.id} as="div">
                  {story.featured ? (
                    <article className="public-learner-stories__feature">
                      <img src={story.image || photo.story} alt={story.imageAlt || story.title} loading="lazy"/>
                      <div>
                        <span>{story.tag}</span>
                        <h3>{story.title}</h3>
                        <p>{story.summary}</p>
                        {story.ctaHref && <a href={story.ctaHref}>{story.ctaLabel}</a>}
                      </div>
                    </article>
                  ) : (
                    <article>
                      <TNMIcon name={story.iconName} size={38} animated />
                      <span>{story.tag}</span>
                      <h3>{story.title}</h3>
                      <p>{story.summary}</p>
                    </article>
                  )}
                </StaggerItem>
              ))}
            </StaggerGroup>
          </div>
        </section>

        {/* Final Callout */}
        <section className="public-final public-final--learner">
          <div className="public-wrap">
            <ScrollReveal variant="fade-up">
              <span>BẮT ĐẦU TỪ 4 THÔNG TIN</span>
              <h2>Môn học. Địa chỉ cụ thể. Lịch rảnh. Mức phí.</h2>
              <p>Đó là đủ để bạn thu hẹp lựa chọn phù hợp hơn.</p>
              <DemoLink to="/learner/search" className="public-btn--yellow">Tìm gia sư ngay</DemoLink>
            </ScrollReveal>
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
