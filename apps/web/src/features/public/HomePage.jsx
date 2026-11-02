import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BadgeCheck, BookOpen, GraduationCap, MapPin, Search, ShieldCheck, Sparkles, Star } from 'lucide-react';
import { PublicDialog, PublicFooter, PublicHeader, SectionHead } from './PublicChrome.jsx';
import { DemoLink, PublicTutorCard } from './PublicPieces.jsx';
import { photo, publicTutors } from '../../data/public.js';
import { useSavedTutors } from '../domain/DemoDomainContext.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

const needs = [
  ['THCS · THPT', 'Mất gốc & củng cố nền tảng', 'Học theo nhịp độ riêng, tập trung vào phần kiến thức còn yếu.', photo.maths, 'blue'],
  ['ÔN THI', 'Luyện thi vào 10 & THPT', 'Ôn trọng tâm, giải đề và theo dõi tiến độ từng giai đoạn.', photo.exam, 'red'],
  ['NGOẠI NGỮ', 'Tiếng Anh & IELTS', 'Luyện kỹ năng, phản xạ và chuẩn bị kỳ thi quốc tế.', photo.english, 'yellow'],
];

const SUBJECT_SHOWCASE = [
  { id: 'mathematics', name: 'Toán học', desc: 'Từ căn bản đến nâng cao, luyện thi vào 10 & THPT Quốc gia', tone: 'blue' },
  { id: 'english', name: 'Tiếng Anh', desc: 'Giao tiếp tự tin, ngữ pháp học đường, chứng chỉ IELTS & TOEIC', tone: 'yellow' },
  { id: 'literature', name: 'Ngữ văn', desc: 'Kỹ năng làm văn, nghị luận xã hội, cảm thụ văn học sâu sắc', tone: 'coral' },
  { id: 'physics', name: 'Vật lý', desc: 'Hệ thống định luật, bài tập tư duy và giải đề thi trọng tâm', tone: 'cyan' },
  { id: 'chemistry', name: 'Hóa học', desc: 'Phương trình phản ứng, hóa vô cơ & hữu cơ có hệ thống', tone: 'purple' },
  { id: 'biology', name: 'Sinh học', desc: 'Di truyền học, sinh thái, bồi dưỡng học sinh giỏi và luyện thi', tone: 'green' },
  { id: 'computer_science', name: 'Tin học & Lập trình', desc: 'Python, C++, Scratch, thuật toán và tin học ứng dụng', tone: 'indigo' },
  { id: 'art', name: 'Mỹ thuật & Vẽ', desc: 'Hình họa, vẽ chì, màu nước và luyện thi khối V, H', tone: 'rose' },
  { id: 'music', name: 'Âm nhạc', desc: 'Piano, Guitar, nhạc lý và thanh nhạc cơ bản', tone: 'amber' },
  { id: 'geography', name: 'Địa lý', desc: 'Địa lý tự nhiên, kinh tế - xã hội và kỹ năng đọc Atlat', tone: 'emerald' },
  { id: 'economics_business', name: 'Kinh tế & Kinh doanh', desc: 'Tư duy tài chính, quản trị cơ bản và kinh tế ứng dụng', tone: 'teal' },
  { id: 'soft_skills', name: 'Kỹ năng mềm', desc: 'Thuyết trình, quản lý thời gian và phương pháp tự học', tone: 'orange' },
];

const VALUE_PROPS = [
  { id: 'find_tutor', title: 'Tìm đúng gia sư', desc: 'Lọc theo môn, khu vực, lịch rảnh và mức phí mong muốn.' },
  { id: 'compare_tutors', title: 'So sánh minh bạch', desc: 'Hồ sơ thật, bằng cấp minh bạch, đánh giá thật từ người học.' },
  { id: 'secure_payment', title: 'Ký quỹ Escrow', desc: 'Học phí được bảo vệ an toàn 100%, chỉ thanh toán khi học xong.' },
  { id: 'id_verified', title: 'Xác minh danh tính', desc: 'Kiểm duyệt sinh viên, thẻ trường và năng lực giảng dạy.' },
];

export default function HomePage() {
  const navigate = useNavigate();
  const [level, setLevel] = useState('THCS · Lớp 6–9');
  const [goal, setGoal] = useState('Củng cố kiến thức');
  const [saved, setSaved] = useSavedTutors();
  const [dialog, setDialog] = useState(null);
  const [consulted, setConsulted] = useState(false);
  const openInfo = (title, text) => setDialog({ title, text });
  const toggleSave = (id) => setSaved((ids) => ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]);
  const goSearch = () => navigate('/learner/search');

  return (
    <div className="public-page public-page--home">
      <PublicHeader onInfo={openInfo}/>
      <main>
        {/* Hero Section */}
        <section className="public-hero public-hero--home">
          <div className="public-wrap public-hero__grid">
            <div className="public-hero__copy">
              <span className="public-hero__eyebrow">
                <Sparkles size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                HỌC ĐÚNG NGƯỜI · HỌC ĐÚNG CÁCH
              </span>
              <h1>Tìm đúng gia sư.<br/>Học đúng cách.<br/>Tiến bộ rõ ràng.</h1>
              <p>Chọn gia sư theo môn học, lịch rảnh, học phí và địa chỉ cụ thể. Xem hồ sơ rõ ràng trước khi kết nối.</p>
              <div className="public-hero__actions">
                <a className="public-btn public-btn--yellow" href="#finder">
                  Tìm gia sư ngay <ArrowRight size={18}/>
                </a>
                <button className="public-btn public-btn--outline" onClick={() => document.getElementById('consult')?.scrollIntoView({ behavior: 'smooth' })}>
                  Nhận tư vấn miễn phí
                </button>
              </div>
              <div className="public-hero__proof">
                <span><strong>1.200+</strong> hồ sơ minh họa</span>
                <span><strong>4.9/5</strong> điểm đánh giá demo</span>
                <span><strong>20+</strong> môn học</span>
              </div>
            </div>

            <div className="public-hero__visual">
              <img className="public-hero__photo-main" src={photo.homeHero} alt="Gia sư đang hướng dẫn học viên"/>
              <img className="public-hero__photo-side" src={photo.learnerHero} alt="Nhóm học viên học tập"/>
              <span className="public-float public-float--rating">
                <Star size={20} fill="currentColor"/> <b>4.9</b>
                <small>đánh giá nổi bật</small>
              </span>
              <span className="public-float public-float--location">
                <MapPin size={18}/> <b>1.8 km</b>
                <small>gia sư gần bạn</small>
              </span>
            </div>
          </div>
        </section>

        {/* Shortcuts Bar with Coral Bloom Icons */}
        <div className="public-wrap public-shortcuts">
          <a href="#finder">
            <TNMIcon name="find_tutor" size={38} animated />
            <span><strong>Tìm gia sư</strong><small>Theo môn và lịch học</small></span>
            <ArrowRight size={17}/>
          </a>
          <a href="#subjects">
            <TNMIcon name="classroom_location" size={38} animated />
            <span><strong>Môn học đa dạng</strong><small>Toán, Anh, Lý, Hóa & năng khiếu</small></span>
            <ArrowRight size={17}/>
          </a>
          <a href="#offers">
            <TNMIcon name="trophy_reward" size={38} animated />
            <span><strong>Ưu đãi học viên</strong><small>Khám phá chương trình demo</small></span>
            <ArrowRight size={17}/>
          </a>
          <a href="#stories">
            <TNMIcon name="reading_materials" size={38} animated />
            <span><strong>Góc học tập</strong><small>Mẹo học và tài liệu</small></span>
            <ArrowRight size={17}/>
          </a>
        </div>

        {/* Quick Finder Section */}
        <section className="public-section public-finder" id="finder">
          <div className="public-wrap">
            <div className="public-finder__intro">
              <div>
                <span className="public-kicker">TÌM NHANH THEO NHU CẦU</span>
                <h2>Tìm gia sư <em>đúng nhu cầu</em></h2>
                <p>Chọn trình độ và mục tiêu để bắt đầu với nhóm gia sư phù hợp.</p>
              </div>
              <span className="public-finder__note">
                Tìm nhanh trong 30 giây<br/>
                <small>Chọn vài thông tin — TutorNearMe lo phần còn lại.</small>
              </span>
            </div>
            <div className="public-finder__fields">
              <label>Bạn đang học
                <select value={level} onChange={(e) => setLevel(e.target.value)}>
                  <option>THCS · Lớp 6–9</option>
                  <option>THPT · Lớp 10–12</option>
                  <option>Đại học</option>
                  <option>Người đi làm</option>
                </select>
              </label>
              <label>Mục tiêu
                <select value={goal} onChange={(e) => setGoal(e.target.value)}>
                  <option>Củng cố kiến thức</option>
                  <option>Luyện thi</option>
                  <option>Mất gốc</option>
                  <option>Nâng cao</option>
                </select>
              </label>
              <button className="public-btn public-btn--red" onClick={goSearch}>
                Khám phá gia sư <ArrowRight size={18}/>
              </button>
            </div>
            <p className="public-finder__hint">Gợi ý: {level} · {goal} · Địa chỉ cụ thể trong hồ sơ</p>
          </div>
        </section>

        {/* 12-Subject Showcase with Coral Bloom 3D Icons */}
        <section className="public-section public-subjects" id="subjects">
          <div className="public-wrap">
            <SectionHead
              kicker="KHÁM PHÁ THEO MÔN HỌC"
              title="Đa dạng môn học, tìm gia sư đúng chuyên ngành."
              text="Chọn môn học để khám phá đội ngũ sinh viên gia sư giỏi từ các trường đại học hàng đầu."
            />
            <div className="public-subjects__grid">
              {SUBJECT_SHOWCASE.map((sub) => (
                <Link
                  key={sub.id}
                  to={`/learner/search?subject=${encodeURIComponent(sub.name)}`}
                  className={`public-subject-card tone-${sub.tone}`}
                >
                  <div className="public-subject-card__icon">
                    <TNMIcon name={sub.id} size={54} animated />
                  </div>
                  <h3>{sub.name}</h3>
                  <p>{sub.desc}</p>
                  <span className="public-subject-card__link">
                    Xem gia sư <ArrowRight size={14} />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* Goal Needs Section */}
        <section className="public-section public-needs" id="needs">
          <div className="public-wrap">
            <SectionHead
              kicker="GIA SƯ CHO MỌI MỤC TIÊU"
              title="Mỗi mục tiêu, một cách học phù hợp."
              text="Bắt đầu từ vấn đề thực tế: mất gốc, luyện thi, ngoại ngữ hoặc học nâng cao."
            />
            <div className="public-needs__grid">
              {needs.map(([tag, title, description, img, tone]) => (
                <Link to="/learner/search" className={`public-need-card public-need-card--${tone}`} key={title}>
                  <img src={img} alt="" loading="lazy"/>
                  <div>
                    <span>{tag}</span>
                    <h3>{title}</h3>
                    <p>{description}</p>
                    <b>Tìm gia sư phù hợp <ArrowRight size={16}/></b>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* Value Proposition Highlights */}
        <section className="public-section public-values">
          <div className="public-wrap">
            <SectionHead
              kicker="GIẢI PHÁP HỌC TẬP TOÀN DIỆN"
              title="Vì sao học viên & phụ huynh tin tưởng TutorNearMe?"
              text="Chúng tôi xây dựng môi trường kết nối văn minh, an toàn và đặt hiệu quả học tập lên hàng đầu."
            />
            <div className="public-values__grid">
              {VALUE_PROPS.map((vp) => (
                <div key={vp.id} className="public-value-card">
                  <div className="public-value-card__icon">
                    <TNMIcon name={vp.id} size={52} animated />
                  </div>
                  <h3>{vp.title}</h3>
                  <p>{vp.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Featured Tutors Section */}
        <section className="public-section public-featured" id="tutors">
          <div className="public-wrap">
            <div className="public-featured__head">
              <SectionHead
                kicker="GIA SƯ TIÊU BIỂU"
                title="Hồ sơ rõ ràng. Chọn gia sư tự tin hơn."
                text="Dữ liệu dưới đây là nội dung minh họa cho prototype giao diện."
              />
              <DemoLink to="/learner/search" className="public-btn--outline-blue">Xem tất cả</DemoLink>
            </div>
            <div className="public-featured__grid">
              {publicTutors.slice(0, 3).map((tutor, i) => (
                <PublicTutorCard
                  key={tutor.id}
                  tutor={tutor}
                  to={`/tutors/${tutor.id}`}
                  featured={i === 0}
                  saved={saved.includes(tutor.id)}
                  onSave={toggleSave}
                  onOpen={(item) => openInfo(item.name, `${item.bio} Mở màn tìm kiếm để xem thêm thông tin và gửi yêu cầu học demo.`)}
                />
              ))}
            </div>
          </div>
        </section>

        {/* Community Proof */}
        <section className="public-section public-community">
          <div className="public-wrap public-community__grid">
            <div>
              <SectionHead
                kicker="CỘNG ĐỒNG HỌC TẬP"
                title="Mỗi buổi học tốt là một bước tiến."
                text="TutorNearMe tập trung vào trải nghiệm học thật: đúng mục tiêu, đúng nhịp độ và đúng người đồng hành."
                light
              />
              <div className="public-community__numbers">
                <span><strong>15.000+</strong> buổi học minh họa</span>
                <span><strong>20+</strong> môn học</span>
                <span><strong>5 km</strong> phạm vi ví dụ</span>
              </div>
            </div>
            <div className="public-community__image">
              <img src={photo.community} alt="Nhóm học viên trong môi trường học tập"/>
              <span>“Củng cố kiến thức trước kỳ thi”</span>
            </div>
          </div>
        </section>

        {/* Flexible Learning Modes Section */}
        <section className="public-section public-map-section" id="learning-modes">
          <div className="public-wrap public-map-section__grid">
            <div>
              <SectionHead
                kicker="HÌNH THỨC HỌC LINH HOẠT"
                title="Học tại nhà hoặc trực tuyến phù hợp lịch trình của bạn."
                text="Chọn gia sư theo môn học, lịch rảnh, hình thức học (Online / Trực tiếp) và địa chỉ cụ thể khi đặt lớp."
              />
              <ol>
                <li><b>01</b><span><strong>Địa chỉ cụ thể</strong><small>Quản lý địa chỉ học rõ ràng, bảo mật.</small></span></li>
                <li><b>02</b><span><strong>Hình thức</strong><small>Tại nhà, online hoặc kết hợp.</small></span></li>
                <li><b>03</b><span><strong>Lịch rảnh</strong><small>So sánh trước khi gửi yêu cầu.</small></span></li>
              </ol>
              <DemoLink to="/learner/search" className="public-btn--blue">Xem gia sư gần tôi</DemoLink>
            </div>
            <div className="public-values__grid" style={{ gridTemplateColumns: '1fr' }}>
              <div className="public-value-card">
                <div className="public-value-card__icon">
                  <TNMIcon name="in_person_lesson" size={56} animated />
                </div>
                <h3>Học trực tiếp 1 kèm 1</h3>
                <p>Gia sư đến tận nơi theo địa chỉ đăng ký của học viên với quy trình điểm danh và an toàn minh bạch.</p>
              </div>
              <div className="public-value-card">
                <div className="public-value-card__icon">
                  <TNMIcon name="video_call" size={56} animated />
                </div>
                <h3>Học trực tuyến tương tác cao</h3>
                <p>Linh hoạt thời gian, tiết kiệm di chuyển, theo dõi lộ trình và tài liệu học tập ngay trên hệ thống.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Consultation Form Section */}
        <section className="public-section public-consult" id="consult">
          <div className="public-wrap public-consult__grid">
            <div className="public-consult__photo">
              <img src="https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=1100&q=82" alt="Phụ huynh và học viên trao đổi kế hoạch học tập"/>
              <span>Chưa biết chọn gia sư thế nào?<br/>Bắt đầu bằng nhu cầu của bạn.</span>
            </div>
            <form className="public-consult__form" onSubmit={(e) => { e.preventDefault(); setConsulted(true); }}>
              <span className="public-kicker">NHẬN TƯ VẤN TÌM GIA SƯ</span>
              <h2>Chia sẻ nhu cầu. Nhận gợi ý phù hợp.</h2>
              <p>Form này chỉ minh họa giao diện, không gửi dữ liệu thật.</p>
              <div>
                <label>Họ và tên<input required placeholder="Tên của bạn"/></label>
                <label>Số điện thoại<input required inputMode="tel" placeholder="Số điện thoại demo"/></label>
                <label>Môn học
                  <select>
                    <option>Toán</option>
                    <option>Tiếng Anh</option>
                    <option>Vật lý</option>
                    <option>Hóa học</option>
                    <option>Ngữ văn</option>
                  </select>
                </label>
                <label>Địa chỉ cụ thể<input autoComplete="street-address" placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố" /></label>
              </div>
              <label>Nhu cầu học tập<textarea rows="3" placeholder="Mục tiêu, lịch học phù hợp..."/></label>
              <button className="public-btn public-btn--blue" type="submit">
                Nhận gợi ý phù hợp <ArrowRight size={17}/>
              </button>
              {consulted && <p role="status" className="public-form-success">Đã ghi nhận thông tin trong giao diện demo.</p>}
            </form>
          </div>
        </section>

        {/* Demo Offer Banner */}
        <section className="public-section public-offer" id="offers">
          <div className="public-wrap public-offer__grid">
            <div>
              <span className="public-kicker">ƯU ĐÃI DEMO · HỌC VIÊN MỚI</span>
              <h2>Buổi đầu nhẹ nhàng hơn.<br/>Khởi đầu tự tin hơn.</h2>
              <p>Minh họa chương trình giảm 20% cho buổi học đầu tiên khi kết nối qua TutorNearMe.</p>
              <button className="public-btn public-btn--yellow" onClick={() => openInfo('Ưu đãi minh họa', 'Đây là nội dung demo để thể hiện giao diện, chưa phải chương trình khuyến mãi thật.')}>
                Khám phá ưu đãi <ArrowRight size={17}/>
              </button>
              <small>* Nội dung khuyến mãi là dữ liệu demo.</small>
            </div>
            <strong className="public-offer__number">20<span>%</span></strong>
          </div>
        </section>

        {/* 3 Steps to Start with Coral Bloom Icons */}
        <section className="public-section public-steps">
          <div className="public-wrap">
            <SectionHead
              kicker="3 BƯỚC ĐỂ BẮT ĐẦU"
              title="Từ nhu cầu đến buổi học đầu tiên."
              text="Quy trình rõ ràng giúp phụ huynh, học viên và gia sư phối hợp dễ dàng."
            />
            <div className="public-steps__grid">
              {[
                ['01', 'find_tutor', 'Tìm', 'Chọn môn học, địa chỉ cụ thể, lịch, hình thức và học phí.'],
                ['02', 'compare_tutors', 'Kết nối', 'Xem hồ sơ, đánh giá, lịch trống và gửi yêu cầu.'],
                ['03', 'one_on_one_tutoring', 'Bắt đầu học', 'Thống nhất lịch học và bắt đầu buổi đầu tiên an toàn.'],
              ].map(([n, iconName, t, d]) => (
                <div key={n} className="public-step-card">
                  <div className="public-step-card__top">
                    <b>{n}</b>
                    <TNMIcon name={iconName} size={46} animated />
                  </div>
                  <h3>{t}</h3>
                  <p>{d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Stories / Learning Corner */}
        <section className="public-section public-stories" id="stories">
          <div className="public-wrap">
            <SectionHead kicker="GÓC HỌC TẬP" title="Mẹo học dễ áp dụng mỗi ngày."/>
            <div className="public-stories__grid">
              <article>
                <img src={photo.story} alt="Học sinh đang học" loading="lazy"/>
                <span>PHƯƠNG PHÁP HỌC</span>
                <h3>5 câu hỏi nên đặt ra trước khi chọn một gia sư.</h3>
                <p>Đừng chỉ nhìn học phí. Hãy xem mục tiêu, cách dạy, lịch và mức độ phù hợp.</p>
              </article>
              <article>
                <span>ÔN THI</span>
                <h3>Cách chia lộ trình 8 tuần trước kỳ thi.</h3>
                <p>Một kế hoạch vừa sức sẽ giúp việc học đều đặn hơn.</p>
              </article>
              <article>
                <span>NGOẠI NGỮ</span>
                <h3>Học 1-1 khác gì lớp nhóm?</h3>
                <p>Hiểu cách học nào phù hợp với mục tiêu hiện tại.</p>
              </article>
            </div>
          </div>
        </section>

        {/* Become a Tutor Callout */}
        <section className="public-section public-become">
          <div className="public-wrap public-become__grid">
            <div>
              <span className="public-kicker">DÀNH CHO GIA SƯ</span>
              <h2>Bạn giỏi một môn học?<br/>Có người đang cần bạn.</h2>
              <p>Xây hồ sơ chuyên môn, chủ động lịch dạy và kết nối học viên phù hợp theo địa chỉ và lịch dạy.</p>
              <DemoLink to="/tutor" className="public-btn--yellow">Trở thành gia sư</DemoLink>
            </div>
            <div className="public-become__icon">
              <TNMIcon name="create_offering" size={88} animated />
              <span>Chủ động lịch dạy<br/>Kết nối học viên gần bạn</span>
            </div>
          </div>
        </section>

        {/* Final CTA Banner */}
        <section className="public-final">
          <div className="public-wrap">
            <span>BẮT ĐẦU NGAY HÔM NAY</span>
            <h2>Sẵn sàng tìm gia sư phù hợp?</h2>
            <DemoLink to="/learner/search" className="public-btn--yellow">Tìm gia sư ngay</DemoLink>
          </div>
        </section>
      </main>

      <PublicFooter/>
      {dialog && <PublicDialog {...dialog} onClose={() => setDialog(null)}/>}
    </div>
  );
}
