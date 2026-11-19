import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, CalendarDays, Check, CircleDollarSign, Clock3, MapPin, ShieldCheck, SlidersHorizontal, Sparkles } from 'lucide-react';
import { PublicDialog, PublicFooter, PublicHeader, SectionHead } from './PublicChrome.jsx';
import { DemoLink } from './PublicPieces.jsx';
import { money } from '../../data/public.js';
import {
  canonicalDemoData,
  canonicalFilterLabels,
  canonicalPublicContent,
} from '../../data/canonicalDemoData.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ParallaxHero, ScrollReveal, StaggerGroup, StaggerItem } from '../../design-system/motion/MotionSystem.jsx';

export default function TutorLanding() {
  const {
    photo,
    publicRequests,
    tutorLandingSlots,
    tutorLandingDefaultSelectedSlots,
    tutorLandingSteps,
    tutorLandingFilterOptions,
  } = canonicalPublicContent;

  const subjectOptions = useMemo(() => {
    const activeSubjectNames = new Set(
      canonicalDemoData.subjects
        .filter((item) => item.isActive !== false)
        .map((item) => item.name)
    );
    const baseSubjects = (tutorLandingFilterOptions?.subjects || []).filter(
      (name) => name === canonicalFilterLabels.allSubjects || activeSubjectNames.has(name)
    );
    return baseSubjects.length
      ? baseSubjects
      : [canonicalFilterLabels.allSubjects, ...Array.from(activeSubjectNames)];
  }, [tutorLandingFilterOptions]);

  const [subject, setSubject] = useState(canonicalFilterLabels.allSubjects);
  const [time, setTime] = useState(canonicalFilterLabels.allTimes);
  const [minFee, setMinFee] = useState(tutorLandingFilterOptions.minFees[0]?.value || '0');
  const [sort, setSort] = useState(tutorLandingFilterOptions.sorts[0]?.value || 'fit');
  const [fee, setFee] = useState(200000);
  const [sessions, setSessions] = useState(4);
  const [selectedSlots, setSelectedSlots] = useState(() => [...tutorLandingDefaultSelectedSlots]);
  const [dialog, setDialog] = useState(null);

  const filtered = useMemo(() =>
    publicRequests
      .filter((r) => (subject === canonicalFilterLabels.allSubjects || r.subject === subject) && (time === canonicalFilterLabels.allTimes || r.time === time) && r.fee >= Number(minFee))
      .sort((a, b) => sort === 'fee' ? b.fee - a.fee : sort === 'recent' ? publicRequests.indexOf(a) - publicRequests.indexOf(b) : b.fit - a.fit),
    [publicRequests, subject, time, minFee, sort]
  );

  const toggleSlot = (slot) => setSelectedSlots((items) => items.includes(slot) ? items.filter((x) => x !== slot) : [...items, slot]);
  const show = (title, text) => setDialog({ title, text });

  return (
    <div className="public-page public-page--tutor">
      <PublicHeader kind="tutor" onInfo={show}/>
      <main>
        {/* Tutor Hero */}
        <section className="public-hero public-hero--tutor">
          <div className="public-wrap public-hero__grid">
            <ScrollReveal variant="fade-up" className="public-hero__copy">
              <div>
                <span className="public-hero__eyebrow">
                  <Sparkles size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                  TUTORNEARME FOR TUTORS
                </span>
                <h1>Biến kiến thức của bạn thành những <em>buổi học có giá trị.</em></h1>
                <p>Chọn yêu cầu theo môn, địa chỉ học cụ thể, lịch và ngân sách. Chủ động quyết định nhận lớp, mức phí và thông tin nào xuất hiện trên hồ sơ của bạn.</p>
                <div className="public-hero__actions">
                  <DemoLink to="/tutor/profile" className="public-btn--yellow">Tạo hồ sơ gia sư</DemoLink>
                  <a className="public-hero__text-link" href="#profile">Xem cách tạo hồ sơ ↘</a>
                </div>
                <div className="public-hero__proof">
                  <span>
                    <TNMIcon name="id_verified" size={22} confirmed={true} />
                    Thông tin rõ ràng
                  </span>
                  <span>
                    <TNMIcon name="schedule" size={22} />
                    Chủ động lịch dạy
                  </span>
                </div>
              </div>
            </ScrollReveal>

            <div className="public-hero__visual">
              <img className="public-hero__photo-main" src={photo.tutorHero} alt="Sinh viên đang hướng dẫn học tập"/>
              <img className="public-hero__photo-side" src={photo.tutorSide} alt="Buổi học nhóm với gia sư"/>
              <span className="public-float public-float--yellow">
                <TNMIcon name="create_offering" size={24} />
                <div>
                  <b>Rõ ràng</b>
                  <small>lớp học · lịch · mức phí</small>
                </div>
              </span>
              <span className="public-float public-float--location">
                <b>YÊU CẦU MỚI</b>
                <small>Toán · Bình Thạnh</small>
              </span>
            </div>
          </div>
        </section>

        {/* Setup Filter Criteria */}
        <section className="public-section public-tutor-setup" id="setup">
          <div className="public-wrap">
            <ScrollReveal variant="fade-up">
              <div className="public-tutor-setup__title">
                <b>01</b>
                <div>
                  <span className="public-kicker">LỌC CƠ HỘI THEO TIÊU CHÍ CỦA BẠN</span>
                  <h2>Bạn muốn nhận lớp như thế nào?</h2>
                </div>
              </div>
              <div className="public-tutor-setup__fields">
                <label>Môn học
                  <select value={subject} onChange={(e) => setSubject(e.target.value)}>
                    {subjectOptions.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </label>
                <label>Thời gian
                  <select value={time} onChange={(e) => setTime(e.target.value)}>
                    {tutorLandingFilterOptions.times.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </label>
                <label>Mức phí từ
                  <select value={minFee} onChange={(e) => setMinFee(e.target.value)}>
                    {tutorLandingFilterOptions.minFees.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <a href="#opportunities" className="public-btn public-btn--yellow">
                  <SlidersHorizontal size={17}/> Xem cơ hội
                </a>
              </div>
            </ScrollReveal>
          </div>
        </section>

        {/* Opportunities List */}
        <section className="public-section public-opportunities" id="opportunities">
          <div className="public-wrap">
            <ScrollReveal variant="fade-up">
              <div className="public-results-head">
                <SectionHead
                  kicker="NHU CẦU ĐANG CHỜ"
                  title="Nhìn nhanh trước khi quyết định nhận lớp."
                  text="Mỗi yêu cầu thể hiện môn học, địa chỉ cụ thể (nếu học tại nhà), thời gian và học phí."
                />
                <div className="public-results-head__tools">
                  <span>{filtered.length} yêu cầu phù hợp</span>
                  <label>Sắp xếp
                    <select value={sort} onChange={(e) => setSort(e.target.value)}>
                      {tutorLandingFilterOptions.sorts.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            </ScrollReveal>

            {filtered.length ? (
              <StaggerGroup as="div" stagger={0.06} className="public-request-grid">
                {filtered.map((request) => (
                  <StaggerItem key={request.id} as="div">
                    <article className="public-request-card">
                      <div className="public-request-card__top">
                        <span>{request.subject}</span>
                        <small>{request.age}</small>
                      </div>
                      <h3>{request.title}</h3>
                      <div className="public-request-card__facts">
                        <span><MapPin size={16}/>{request.area}</span>
                        <span><Clock3 size={16}/>{request.time}</span>
                        <span><BadgeCheck size={16}/>{request.fit}% phù hợp</span>
                      </div>
                      <div className="public-request-card__bottom">
                        <strong>{money(request.fee)}đ <small>/ buổi</small></strong>
                        <button type="button" onClick={() => show(request.title, `${request.subject} · ${request.area} · ${request.time}. Đây là yêu cầu minh họa; vào không gian gia sư để xem trạng thái xử lý.`)}>
                          Xem yêu cầu <ArrowRight size={16}/>
                        </button>
                      </div>
                    </article>
                  </StaggerItem>
                ))}
              </StaggerGroup>
            ) : (
              <ScrollReveal variant="scale-up">
                <div className="public-empty">
                  <TNMIcon name="empty_search" size={84} animated />
                  <h3>Chưa có yêu cầu khớp bộ lọc</h3>
                  <p>Thử đổi môn học hoặc mức phí.</p>
                  <button className="public-btn public-btn--blue" onClick={() => { setSubject(canonicalFilterLabels.allSubjects); setTime(canonicalFilterLabels.allTimes); setMinFee(tutorLandingFilterOptions.minFees[0]?.value || '0'); }}>
                    Xóa bộ lọc
                  </button>
                </div>
              </ScrollReveal>
            )}

            <div className="public-section__end">
              <DemoLink to="/tutor/requests" className="public-btn--outline-blue">
                Xem danh sách yêu cầu demo
              </DemoLink>
            </div>
          </div>
        </section>

        {/* Income Calculator */}
        <section className="public-section public-tutor-income" id="income">
          <div className="public-wrap public-tutor-income__grid">
            <ScrollReveal variant="slide-right">
              <div>
                <SectionHead
                  kicker="CHỦ ĐỘNG MỨC PHÍ"
                  title="Ước tính thu nhập tháng theo lịch dạy của bạn."
                  text="Chọn mức phí và số buổi có thể dạy mỗi tuần để hình dung doanh thu gộp tham khảo. Đây không phải cam kết thu nhập."
                  light
                />
                <div className="public-tutor-income__mini">
                  <TNMIcon name="earnings_wallet" size={44} animated />
                  <span>Bạn luôn quyết định mức phí và thời gian dạy.</span>
                </div>
              </div>
            </ScrollReveal>

            <ScrollReveal variant="fade-up" delay={0.1}>
              <div className="public-calculator">
                <label>
                  Mức phí mỗi buổi <strong>{money(fee)}đ</strong>
                  <input type="range" min="100000" max="400000" step="10000" value={fee} onChange={(e) => setFee(Number(e.target.value))}/>
                </label>
                <label>
                  Số buổi mỗi tuần <strong>{sessions} buổi</strong>
                  <input type="range" min="1" max="10" value={sessions} onChange={(e) => setSessions(Number(e.target.value))}/>
                </label>
                <div className="public-calculator__result">
                  <span>Ước tính mỗi tháng <small>4 tuần · doanh thu gộp</small></span>
                  <strong>{money(fee * sessions * 4)}đ</strong>
                </div>
                <small>Con số minh họa, chưa tính thay đổi lịch hoặc chi phí khác.</small>
              </div>
            </ScrollReveal>
          </div>
        </section>

        {/* Profile Creation 3 Steps */}
        <section className="public-section public-tutor-profile" id="profile">
          <div className="public-wrap">
            <ScrollReveal variant="fade-up">
              <SectionHead
                kicker="HỒ SƠ CHUYÊN MÔN"
                title="Tạo hồ sơ gia sư trong 3 bước rõ ràng."
                text="Cho người học thấy điều bạn có thể hỗ trợ trước khi họ gửi yêu cầu."
              />
            </ScrollReveal>
            <StaggerGroup as="div" stagger={0.08} className="public-tutor-profile__steps">
              {tutorLandingSteps.map((item) => (
                <StaggerItem key={item.step} as="div">
                  <div className="public-tutor-step-card">
                    <div className="public-tutor-step-card__top">
                      <span>{item.step}</span>
                      <TNMIcon name={item.iconName} size={76} animated confirmed={item.confirmed} />
                    </div>
                    <h3>{item.title}</h3>
                    <p>{item.desc}</p>
                  </div>
                </StaggerItem>
              ))}
            </StaggerGroup>

            <div className="public-tutor-profile__lower">
              <ScrollReveal variant="slide-right" className="public-availability">
                <div>
                  <span className="public-kicker">LỊCH DẠY CỦA BẠN</span>
                  <h3>Chọn khung giờ có thể nhận lớp</h3>
                  <p>Chạm để bật/tắt lịch rảnh trong giao diện minh họa.</p>
                </div>
                <div className="public-availability__slots">
                  {tutorLandingSlots.map((slot) => (
                    <button
                      type="button"
                      aria-pressed={selectedSlots.includes(slot)}
                      className={selectedSlots.includes(slot) ? 'is-selected' : ''}
                      key={slot}
                      onClick={() => toggleSlot(slot)}
                    >
                      {selectedSlots.includes(slot) && <Check size={15}/>} {slot}
                    </button>
                  ))}
                </div>
                <small>{selectedSlots.length} khung giờ đã chọn</small>
              </ScrollReveal>

              <ScrollReveal variant="slide-left" delay={0.1} className="public-privacy-card">
                <TNMIcon name="trusted_support" size={76} animated />
                <span className="public-kicker">QUYỀN RIÊNG TƯ</span>
                <h3>Thông tin cá nhân được bảo mật nghiêm ngặt.</h3>
                <p>Prototype chỉ minh họa hồ sơ ở mức cần thiết. Bạn có thể xem trước những gì được hiển thị.</p>
                <button type="button" onClick={() => show('Quyền riêng tư hồ sơ', 'Địa chỉ nhà và số điện thoại không hiển thị công khai trong giao diện minh họa.')}>
                  Xem chi tiết <ArrowRight size={16}/>
                </button>
              </ScrollReveal>
            </div>
          </div>
        </section>

        {/* Final Tutor CTA */}
        <section className="public-final public-final--tutor">
          <div className="public-wrap public-final__row">
            <ScrollReveal variant="fade-up">
              <div>
                <span>BẮT ĐẦU RÕ RÀNG, CHỦ ĐỘNG</span>
                <h2>Sẵn sàng chọn lớp phù hợp?</h2>
                <p>Xem trước cách hồ sơ hiển thị, mức phí và quyền riêng tư.</p>
              </div>
            </ScrollReveal>
            <ScrollReveal variant="scale-up" delay={0.1}>
              <DemoLink to="/tutor/profile" className="public-btn--yellow">Tạo hồ sơ gia sư</DemoLink>
            </ScrollReveal>
          </div>
        </section>
      </main>

      <PublicFooter/>
      {dialog && (
        <PublicDialog {...dialog} onClose={() => setDialog(null)}>
          <div className="public-dialog__links">
            <Link to="/tutor/dashboard">Mở dashboard gia sư</Link>
            <Link to="/tutor/requests">Xem yêu cầu</Link>
          </div>
        </PublicDialog>
      )}
    </div>
  );
}
