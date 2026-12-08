import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  DollarSign,
  GraduationCap,
  Home,
  Laptop,
  MapPin,
  Navigation,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import CinematicScene from '../../review/CinematicScene.jsx';
import { PublicDialog, PublicFooter, PublicHeader, SectionHead } from './PublicChrome.jsx';
import LandingPortalGate from './portal/LandingPortalGate.jsx';
import PublicCatalog from './PublicCatalog.jsx';
import { money, publicRequests } from '../../data/public.js';
import { isApiMode } from '../../api/mode.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';

const DAYS_OF_WEEK = [
  { id: 'T2', name: 'Thứ 2' },
  { id: 'T3', name: 'Thứ 3' },
  { id: 'T4', name: 'Thứ 4' },
  { id: 'T5', name: 'Thứ 5' },
  { id: 'T6', name: 'Thứ 6' },
  { id: 'T7', name: 'Thứ 7' },
  { id: 'CN', name: 'Chủ Nhật' },
];

const SHIFTS = [
  { id: 'sang', name: 'Sáng', time: '08:00 – 11:30' },
  { id: 'chieu', name: 'Chiều', time: '14:00 – 17:30' },
  { id: 'toi', name: 'Tối', time: '18:30 – 21:00' },
];

const DEFAULT_SLOTS = [
  'T2-toi',
  'T3-toi',
  'T4-chieu',
  'T5-toi',
  'T6-toi',
  'T7-sang',
  'T7-chieu',
  'CN-sang',
];

const ALL_SUBJECTS = 'Tất cả môn';
const ALL_AREAS = 'Tất cả khu vực';
const ALL_TIMES = 'Mọi khung giờ';

export default function TutorLanding() {
  const apiMode = isApiMode();
  const { hash } = useLocation();
  const { user } = useDemoAuth();
  const isTutor = user?.role === 'tutor';
  const findOrRegisterPath = isTutor ? '/tutor/find-students' : '/tutor/register';
  const profileOrRegisterPath = isTutor ? '/tutor/profile' : '/tutor/register';

  const [subject, setSubject] = useState(ALL_SUBJECTS);
  const [area, setArea] = useState(ALL_AREAS);
  const [distance, setDistance] = useState('all');
  const [format, setFormat] = useState('all');
  const [time, setTime] = useState(ALL_TIMES);
  const [minFee, setMinFee] = useState('0');
  const [sort, setSort] = useState('fit');

  const [fee, setFee] = useState(250000);
  const [sessions, setSessions] = useState(4);
  const [selectedSlots, setSelectedSlots] = useState(DEFAULT_SLOTS);
  const [selectedClass, setSelectedClass] = useState(null);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);

  useEffect(() => {
    if (!hash) return undefined;
    const targetId = hash.replace(/^#/, '');
    const scrollTarget = () => {
      const el = document.getElementById(targetId);
      if (el) el.scrollIntoView({ behavior: 'auto', block: 'start' });
    };
    const frameId = requestAnimationFrame(scrollTarget);
    const timerId = setTimeout(scrollTarget, 120);
    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(timerId);
    };
  }, [hash]);

  const subjectOptions = useMemo(
    () => [...new Set(publicRequests.map((r) => r.subject).filter(Boolean))],
    []
  );
  const areaOptions = useMemo(
    () => [...new Set(publicRequests.map((r) => r.area).filter(Boolean))],
    []
  );
  const formatOptions = useMemo(
    () => [...new Set(publicRequests.map((r) => r.format).filter(Boolean))],
    []
  );
  const timeOptions = useMemo(
    () => [...new Set(publicRequests.map((r) => r.time).filter(Boolean))],
    []
  );

  const filtered = useMemo(() => {
    return publicRequests
      .filter((r) => {
        const matchSubject = subject === ALL_SUBJECTS || r.subject === subject;
        const matchArea = area === ALL_AREAS || r.area === area;
        const matchTime = time === ALL_TIMES || r.time === time;
        const matchFee = r.fee >= Number(minFee);
        const matchFormat = format === 'all' || r.format === format;
        const matchDistance =
          distance === 'all' || (r.distanceKm != null && r.distanceKm <= Number(distance));
        return matchSubject && matchArea && matchTime && matchFee && matchFormat && matchDistance;
      })
      .sort((a, b) => {
        if (sort === 'fee') return b.fee - a.fee;
        if (sort === 'distance') return (a.distanceKm || 0) - (b.distanceKm || 0);
        if (sort === 'recent') return publicRequests.indexOf(a) - publicRequests.indexOf(b);
        return b.fit - a.fit;
      });
  }, [subject, area, distance, format, time, minFee, sort]);

  const hasActiveFilters =
    subject !== ALL_SUBJECTS ||
    area !== ALL_AREAS ||
    distance !== 'all' ||
    format !== 'all' ||
    time !== ALL_TIMES ||
    minFee !== '0';

  const resetFilters = () => {
    setSubject(ALL_SUBJECTS);
    setArea(ALL_AREAS);
    setDistance('all');
    setFormat('all');
    setTime(ALL_TIMES);
    setMinFee('0');
    setSort('fit');
  };

  const toggleSlot = (slotKey) => {
    setSelectedSlots((prev) =>
      prev.includes(slotKey) ? prev.filter((x) => x !== slotKey) : [...prev, slotKey]
    );
  };

  const selectAllEvenings = () => {
    const evenings = DAYS_OF_WEEK.map((d) => `${d.id}-toi`);
    setSelectedSlots((prev) => Array.from(new Set([...prev, ...evenings])));
  };

  const selectWeekends = () => {
    const weekendSlots = ['T7-sang', 'T7-chieu', 'T7-toi', 'CN-sang', 'CN-chieu', 'CN-toi'];
    setSelectedSlots((prev) => Array.from(new Set([...prev, ...weekendSlots])));
  };

  const selectAllSlots = () => {
    const all = [];
    DAYS_OF_WEEK.forEach((d) => {
      SHIFTS.forEach((s) => all.push(`${d.id}-${s.id}`));
    });
    setSelectedSlots(all);
  };

  const clearAllSlots = () => {
    setSelectedSlots([]);
  };

  const selectedSummary = useMemo(() => {
    if (!selectedSlots.length) return 'Chưa chọn khung giờ nào.';
    const parts = [];
    DAYS_OF_WEEK.forEach((d) => {
      const dayShifts = SHIFTS.filter((s) => selectedSlots.includes(`${d.id}-${s.id}`)).map(
        (s) => s.name
      );
      if (dayShifts.length) {
        parts.push(`${d.id} (${dayShifts.join(', ')})`);
      }
    });
    return parts.join(' · ');
  }, [selectedSlots]);

  const firstRequest = publicRequests[0];

  return (
    <LandingPortalGate kind="tutor">
      {({ replayIntro }) => (
        <div className="public-page public-page--tutor nl-v4">
      <PublicHeader kind="tutor" />

      <main>
        <section className="public-hero public-hero--tutor">
          <CinematicScene kind="tutor" />
          <div className="public-wrap public-hero__grid">
            <div className="public-hero__copy">
              <span className="public-hero__eyebrow">TUTORNEARME DÀNH CHO GIA SƯ</span>
              <h1>
                Biến kiến thức của bạn thành những <em>buổi học có giá trị.</em>
              </h1>
              <p>
                Tìm lớp dạy kèm theo môn, khu vực gần nhà, lịch rảnh và mức học phí mong muốn. Chủ
                động quyết định nhận lớp và xây dựng hồ sơ gia sư chuyên nghiệp.
              </p>
              <div className="public-hero__actions">
                <Link to={findOrRegisterPath} className="public-btn public-btn--yellow">
                  {isTutor ? 'Tìm & nhận lớp ngay' : 'Đăng ký làm Gia sư ngay'}{' '}
                  <ArrowRight size={17} />
                </Link>
                <a className="public-hero__text-link" href="#profile">
                  Xem quy trình tạo hồ sơ ↘
                </a>
              </div>
              <div className="public-hero__proof">
                <span>
                  <BadgeCheck size={16} /> Lớp học xác thực
                </span>
                <span>
                  <CalendarDays size={16} /> Chủ động lịch dạy
                </span>
                <span>
                  <Zap size={16} /> Kết nối minh bạch
                </span>
                {!apiMode && <span>
                  <strong>{publicRequests.length} lớp</strong> đang tìm gia sư
                </span>}
                {!apiMode && firstRequest && (
                  <span>
                    <strong>LỚP MỚI</strong> {firstRequest.subject} · {firstRequest.area}
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>

        {apiMode ? <PublicCatalog id="setup" resultsId="opportunities" destination="/tutor/find-students" accent="yellow" /> : <>
        <section className="public-section public-tutor-setup" id="setup">
          <div className="public-wrap">
            <div className="public-tutor-setup__title">
              <b>01</b>
              <div>
                <span className="public-kicker">TÌM KIẾM LỚP HỌC PHÙ HỢP</span>
                <h2>Bộ lọc lớp học theo tiêu chí của bạn</h2>
              </div>
            </div>

            <div className="public-tutor-setup__fields public-tutor-setup__fields--enhanced">
              <label>
                Môn học
                <select value={subject} onChange={(e) => setSubject(e.target.value)}>
                  <option value={ALL_SUBJECTS}>{ALL_SUBJECTS}</option>
                  {subjectOptions.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Khu vực
                <select value={area} onChange={(e) => setArea(e.target.value)}>
                  <option value={ALL_AREAS}>{ALL_AREAS}</option>
                  {areaOptions.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Khoảng cách tối đa
                <select value={distance} onChange={(e) => setDistance(e.target.value)}>
                  <option value="all">Tất cả khoảng cách</option>
                  <option value="3">&lt; 3 km (Rất gần nhà)</option>
                  <option value="5">&lt; 5 km (Thuận tiện di chuyển)</option>
                  <option value="10">&lt; 10 km (Bán kính mở rộng)</option>
                </select>
              </label>

              <label>
                Hình thức dạy
                <select value={format} onChange={(e) => setFormat(e.target.value)}>
                  <option value="all">Tất cả hình thức</option>
                  {formatOptions.map((item) => (
                    <option key={item} value={item}>
                      {item === 'Tại nhà' ? 'Dạy tại nhà' : `Học ${item}`}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Khung giờ rảnh
                <select value={time} onChange={(e) => setTime(e.target.value)}>
                  <option value={ALL_TIMES}>{ALL_TIMES}</option>
                  {timeOptions.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Mức phí tối thiểu
                <select value={minFee} onChange={(e) => setMinFee(e.target.value)}>
                  <option value="0">Không giới hạn</option>
                  <option value="200000">Từ 200.000đ / buổi</option>
                  <option value="250000">Từ 250.000đ / buổi</option>
                  <option value="300000">Từ 300.000đ / buổi</option>
                </select>
              </label>

              <div className="public-tutor-setup__action-cell">
                {hasActiveFilters && (
                  <button
                    type="button"
                    className="public-filter-reset-btn"
                    onClick={resetFilters}
                  >
                    <RotateCcw size={14} /> Xóa bộ lọc
                  </button>
                )}
                <a
                  href="#opportunities"
                  className="public-btn public-btn--yellow public-btn--full"
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById('opportunities')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                >
                  <SlidersHorizontal size={17} /> Áp dụng bộ lọc
                </a>
              </div>
            </div>
          </div>
        </section>

        <section className="public-section public-opportunities" id="opportunities">
          <div className="public-wrap">
            <div className="public-opportunities__header-bar">
              <div className="public-opportunities__headline">
                <span className="public-kicker">CƠ HỘI NHẬN LỚP MỚI NHẤT</span>
                <h2>Danh sách lớp học đang tìm Gia sư</h2>
                <p>
                  Các yêu cầu học kèm được kiểm duyệt thông tin và cập nhật liên tục từ phụ huynh
                  &amp; học viên.
                </p>
              </div>

              <div className="public-results-head__tools">
                <span className="public-results-counter">
                  <strong>{filtered.length}</strong> lớp học phù hợp
                </span>

                <label>
                  Sắp xếp:
                  <select value={sort} onChange={(e) => setSort(e.target.value)}>
                    <option value="fit">Độ phù hợp cao nhất</option>
                    <option value="distance">Gần tôi nhất</option>
                    <option value="fee">Học phí cao nhất</option>
                    <option value="recent">Mới đăng gần đây</option>
                  </select>
                </label>

                {hasActiveFilters && (
                  <button
                    type="button"
                    className="public-filter-reset-btn"
                    onClick={resetFilters}
                    title="Đặt lại tất cả bộ lọc"
                  >
                    <RotateCcw size={14} /> Xóa bộ lọc
                  </button>
                )}
              </div>
            </div>

            {filtered.length ? (
              <div className="public-request-grid">
                {filtered.map((request) => (
                  <article
                    className="public-request-card public-request-card--enhanced"
                    key={request.id}
                    onClick={() => setSelectedClass(request)}
                    style={{ cursor: 'pointer' }}
                  >
                    <div className="public-request-card__top">
                      <div className="public-request-card__badges">
                        <span className="public-card-badge public-card-badge--subject">
                          {request.subject}
                        </span>

                        <span className="public-card-badge public-card-badge--distance">
                          <Navigation size={13} /> Cách bạn {request.distanceKm} km
                        </span>

                        <span
                          className={`public-card-badge ${
                            request.format === 'Online'
                              ? 'public-card-badge--online'
                              : 'public-card-badge--home'
                          }`}
                        >
                          {request.format === 'Online' ? (
                            <>
                              <Laptop size={13} /> Online
                            </>
                          ) : (
                            <>
                              <Home size={13} /> Tại nhà
                            </>
                          )}
                        </span>
                      </div>

                      <small className="public-request-card__age">{request.age}</small>
                    </div>

                    <h3 className="public-request-card__title">{request.title}</h3>

                    <div className="public-request-card__facts">
                      <span>
                        <MapPin size={15} /> {request.location}
                      </span>
                      <span>
                        <Clock3 size={15} /> {request.schedule} · {request.time}
                      </span>
                      <span>
                        <GraduationCap size={15} /> {request.requirements}
                      </span>
                    </div>

                    <div className="public-request-card__bottom">
                      <div className="public-request-card__fee">
                        <small>Mức học phí</small>
                        <strong>
                          {money(request.fee)}đ <small>/ buổi</small>
                        </strong>
                      </div>

                      <button
                        type="button"
                        className="public-btn public-btn--apply"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedClass(request);
                        }}
                      >
                        Nhận lớp / Chi tiết <ArrowRight size={16} />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="public-empty">
                <h3>Không tìm thấy lớp học nào khớp bộ lọc</h3>
                <p>Thử mở rộng bán kính khoảng cách, môn học hoặc mức học phí mong muốn.</p>
                <button type="button" className="public-btn public-btn--blue" onClick={resetFilters}>
                  Xóa bộ lọc
                </button>
              </div>
            )}

            <div className="public-section__end">
              <Link to={profileOrRegisterPath} className="public-btn public-btn--outline-blue">
                {isTutor ? 'Hoàn tất hồ sơ gia sư' : 'Đăng ký hồ sơ để nhận lớp tự động'}{' '}
                <ArrowRight size={16} />
              </Link>
            </div>
          </div>
        </section>

        </>}
        <section className="public-section public-tutor-income" id="income">
          <div className="public-wrap public-tutor-income__grid">
            <div className="public-tutor-income__left">
              <SectionHead
                kicker="CHỦ ĐỘNG MỨC THU NHẬP"
                title="Ước tính thu nhập hàng tháng theo lịch dạy của bạn."
                text="Tùy chỉnh mức học phí và số buổi dạy bạn có thể duy trì mỗi tuần để hình dung doanh thu gộp tham khảo trước khi nhận lớp."
                light
              />

              <div className="public-tutor-income__features">
                <div className="public-tutor-income__feature-item">
                  <CheckCircle2 size={20} />
                  <span>Chủ động đề xuất mức học phí phù hợp năng lực giảng dạy</span>
                </div>
                <div className="public-tutor-income__feature-item">
                  <CheckCircle2 size={20} />
                  <span>Linh hoạt lựa chọn khu vực và khung giờ nhận lớp</span>
                </div>
                <div className="public-tutor-income__feature-item">
                  <CheckCircle2 size={20} />
                  <span>Thanh toán qua ký quỹ Escrow an toàn, minh bạch trên ví gia sư</span>
                </div>
              </div>

              <div className="public-income-presets">
                <span className="public-income-presets__title">Các mốc lịch dạy phổ biến:</span>
                <div className="public-income-presets__grid">
                  <button
                    type="button"
                    className={`public-income-preset-card ${
                      fee === 200000 && sessions === 3 ? 'is-popular' : ''
                    }`}
                    onClick={() => {
                      setFee(200000);
                      setSessions(3);
                    }}
                  >
                    <small>Lịch nhẹ nhàng</small>
                    <strong>{money(200000 * 3 * 4)}đ/tháng</strong>
                    <span>3 buổi/tuần · 200k/buổi</span>
                  </button>

                  <button
                    type="button"
                    className="public-income-preset-card is-popular"
                    onClick={() => {
                      setFee(250000);
                      setSessions(5);
                    }}
                  >
                    <span className="public-income-preset-tag">Phổ biến</span>
                    <small>Lịch tiêu chuẩn</small>
                    <strong>{money(250000 * 5 * 4)}đ/tháng</strong>
                    <span>5 buổi/tuần · 250k/buổi</span>
                  </button>

                  <button
                    type="button"
                    className={`public-income-preset-card ${
                      fee === 300000 && sessions === 8 ? 'is-popular' : ''
                    }`}
                    onClick={() => {
                      setFee(300000);
                      setSessions(8);
                    }}
                  >
                    <small>Lịch chuyên tâm</small>
                    <strong>{money(300000 * 8 * 4)}đ/tháng</strong>
                    <span>8 buổi/tuần · 300k/buổi</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="public-calculator public-calculator--highlighted">
              <label>
                Mức phí mong muốn mỗi buổi
                <strong className="public-calculator__val">{money(fee)}đ / buổi</strong>
                <input
                  type="range"
                  min="150000"
                  max="500000"
                  step="10000"
                  value={fee}
                  onChange={(e) => setFee(Number(e.target.value))}
                />
              </label>

              <label>
                Số buổi có thể dạy mỗi tuần
                <strong className="public-calculator__val">{sessions} buổi / tuần</strong>
                <input
                  type="range"
                  min="1"
                  max="14"
                  step="1"
                  value={sessions}
                  onChange={(e) => setSessions(Number(e.target.value))}
                />
              </label>

              <div className="public-calculator__result public-calculator__result--prominent">
                <div className="public-calculator__result-info">
                  <span className="public-calculator__result-label">
                    Doanh thu gộp dự tính hàng tháng
                  </span>
                  <small className="public-calculator__result-formula">
                    {money(fee)}đ × {sessions} buổi/tuần × 4 tuần
                  </small>
                </div>

                <div className="public-calculator__big-number">
                  <strong>{money(fee * sessions * 4)}</strong>
                  <span className="public-calculator__currency">VNĐ / tháng</span>
                </div>
              </div>

              <div className="public-calculator__footer-note">
                <CircleDollarSign size={18} />
                <span>
                  Con số tham khảo theo học phí gộp; thu nhập thực nhận sau phí nền tảng được hiển
                  thị rõ trong ví gia sư.
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className="public-section public-tutor-profile" id="profile">
          <div className="public-wrap">
            <SectionHead
              kicker="QUY TRÌNH & LỊCH LÀM VIỆC"
              title={apiMode ? 'Chuẩn bị hồ sơ và gói dạy để nhận lớp.' : 'Thiết lập lịch rảnh và sẵn sàng nhận lớp trong 3 bước.'}
              text={apiMode ? 'Bạn có thể đặt lịch đề xuất riêng cho từng gói dạy.' : 'Chủ động đánh dấu các khung giờ bạn có thể nhận lớp để kết nối những học sinh phù hợp nhất.'}
            />

            <div className="public-tutor-profile__steps">
              <div className="public-step-item">
                <span>01</span>
                <h3>Cập nhật chuyên môn</h3>
                <p>
                  Chọn môn dạy, trình độ, trường đại học và phương pháp giảng dạy thế mạnh của bạn.
                </p>
              </div>
              <div className="public-step-item">
                <span>02</span>
                <h3>{apiMode ? 'Tạo gói dạy' : 'Chọn lịch rảnh & khu vực'}</h3>
                <p>
                  {apiMode ? 'Chọn hình thức dạy, học phí và các khung giờ đề xuất cho gói.' : 'Đánh dấu các buổi rảnh trong tuần và khu vực di chuyển bạn sẵn sàng nhận dạy.'}
                </p>
              </div>
              <div className="public-step-item">
                <span>03</span>
                <h3>Xác thực &amp; Nhận lớp</h3>
                <p>
                  Xác thực thẻ sinh viên/văn bằng để tăng độ uy tín và gửi đề nghị nhận lớp phù hợp.
                </p>
              </div>
            </div>

            <div className="public-tutor-profile__lower">
              {apiMode ? <div className="public-availability public-availability--matrix-card">
                <h3>{isTutor ? 'Tiếp tục thiết lập hồ sơ gia sư' : 'Tạo hồ sơ gia sư'}</h3>
                <Link to={profileOrRegisterPath} className="public-btn public-btn--blue">
                  {isTutor ? 'Mở hồ sơ gia sư' : 'Đăng ký hồ sơ gia sư'} <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div> : <div className="public-availability public-availability--matrix-card">
                <div className="public-availability__head">
                  <div>
                    <span className="public-kicker">MA TRẬN LỊCH DẠY TRONG TUẦN</span>
                    <h3>Chọn các khung giờ bạn có thể dạy</h3>
                    <p>
                      Nhấp vào từng ô để bật/tắt lịch rảnh. Hệ thống sẽ ưu tiên lọc lớp khớp lịch
                      này.
                    </p>
                  </div>

                  <div className="public-matrix-quick-actions">
                    <button type="button" onClick={selectAllEvenings}>
                      Tất cả các tối
                    </button>
                    <button type="button" onClick={selectWeekends}>
                      Cuối tuần
                    </button>
                    <button type="button" onClick={selectAllSlots}>
                      Chọn tất cả
                    </button>
                    <button type="button" onClick={clearAllSlots}>
                      Xóa hết
                    </button>
                  </div>
                </div>

                <div className="public-matrix-wrapper">
                  <table className="public-matrix-table">
                    <thead>
                      <tr>
                        <th className="public-matrix-th-corner">Ca dạy</th>
                        {DAYS_OF_WEEK.map((day) => (
                          <th key={day.id} className="public-matrix-th-day">
                            <strong>{day.name}</strong>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {SHIFTS.map((shift) => (
                        <tr key={shift.id}>
                          <td className="public-matrix-td-shift">
                            <strong>{shift.name}</strong>
                            <small>{shift.time}</small>
                          </td>
                          {DAYS_OF_WEEK.map((day) => {
                            const slotKey = `${day.id}-${shift.id}`;
                            const isSelected = selectedSlots.includes(slotKey);
                            return (
                              <td key={slotKey} className="public-matrix-td-cell">
                                <button
                                  type="button"
                                  className={`public-matrix-cell-btn ${
                                    isSelected ? 'is-active' : ''
                                  }`}
                                  aria-pressed={isSelected}
                                  onClick={() => toggleSlot(slotKey)}
                                  title={`${day.name} - ${shift.name} (${shift.time})`}
                                >
                                  {isSelected ? (
                                    <>
                                      <Check size={16} />
                                      <span>Rảnh</span>
                                    </>
                                  ) : (
                                    <span className="public-matrix-cell-empty">+</span>
                                  )}
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="public-availability__summary-bar">
                  <div style={{ display: 'grid', gap: '6px' }}>
                    <div className="public-availability__badge">
                      <Sparkles size={16} />
                      <span>
                        Đã chọn <strong>{selectedSlots.length} / 21</strong> khung giờ trong tuần
                      </span>
                    </div>
                    <small>{selectedSummary}</small>
                  </div>
                  <Link
                    to={profileOrRegisterPath}
                    state={{ selectedSlots }}
                    className="public-btn public-btn--blue"
                  >
                    {isTutor ? 'Hoàn tất hồ sơ' : 'Lưu hồ sơ mẫu & Đăng ký'}{' '}
                    <ArrowRight size={16} />
                  </Link>
                </div>
              </div>}

              <div className="public-privacy-card">
                <ShieldCheck size={40} />
                <span className="public-kicker">AN TOÀN &amp; BẢO MẬT</span>
                <h3>Thông tin cá nhân được bảo vệ nghiêm ngặt.</h3>
                <p>
                  Số điện thoại, địa chỉ cụ thể và giấy tờ tùy thân của bạn chỉ được xác minh nội bộ
                  và bảo mật đến khi cả hai bên thống nhất nhận lớp.
                </p>
                <div className="public-privacy-card__points">
                  <div className="public-privacy-card__point">
                    <Check size={16} />
                    <span>Bảo vệ quyền riêng tư số điện thoại &amp; địa chỉ nhà</span>
                  </div>
                  <div className="public-privacy-card__point">
                    <Check size={16} />
                    <span>Điều khoản nhận lớp &amp; ký quỹ Escrow minh bạch</span>
                  </div>
                  <div className="public-privacy-card__point">
                    <Check size={16} />
                    <span>Hỗ trợ an toàn &amp; khiếu nại xuyên suốt quá trình dạy</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="public-privacy-btn"
                  onClick={() => setPrivacyModalOpen(true)}
                >
                  Tìm hiểu chính sách bảo mật <ArrowRight size={16} />
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="public-final public-final--tutor">
          <div className="public-wrap public-final__row">
            <div className="public-final__copy">
              <span className="public-final__eyebrow">GIA NHẬP CỘNG ĐỒNG GIA SƯ UY TÍN</span>
              <h2>Sẵn sàng bắt đầu những buổi dạy có giá trị?</h2>
              <p>
                Xây dựng hồ sơ gia sư rõ ràng về môn dạy, lịch rảnh và khu vực nhận lớp — miễn phí
                và dễ cập nhật bất cứ lúc nào.
              </p>
              <div className="public-final__perks">
                <span>✓ Chủ động chọn lớp phù hợp</span>
                <span>✓ Minh bạch mức phí &amp; lịch học</span>
                <span>✓ Hỗ trợ kết nối an toàn</span>
              </div>
            </div>
            <div className="public-final__cta-box">
              <Link
                to={findOrRegisterPath}
                className="public-btn public-btn--yellow public-btn--cta-large"
              >
                {isTutor ? 'Đăng ký nhận lớp' : 'Đăng ký làm Gia sư ngay'}{' '}
                <ArrowRight size={20} />
              </Link>
              <small>
                {isTutor
                  ? 'Mở danh sách lớp học phù hợp với lịch của bạn'
                  : 'Chưa có tài khoản? Đăng ký hoàn toàn miễn phí'}
              </small>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter onReplayIntro={replayIntro} />

      {selectedClass && (
        <PublicDialog
          title={selectedClass.title}
          kicker="CHI TIẾT LỚP HỌC"
          className="public-dialog--class-detail"
          hideDefaultAction={true}
          onClose={() => setSelectedClass(null)}
        >
          <div className="public-dialog__header-tags">
            <span className="public-card-badge public-card-badge--subject">
              {selectedClass.subject}
            </span>
            <span className="public-card-badge public-card-badge--distance">
              <Navigation size={13} /> Cách bạn {selectedClass.distanceKm} km
            </span>
            <span
              className={`public-card-badge ${
                selectedClass.format === 'Online'
                  ? 'public-card-badge--online'
                  : 'public-card-badge--home'
              }`}
            >
              {selectedClass.format === 'Online' ? (
                <>
                  <Laptop size={13} /> Dạy Online
                </>
              ) : (
                <>
                  <Home size={13} /> Dạy tại nhà
                </>
              )}
            </span>
          </div>

          <div className="public-dialog__info-grid">
            <div className="public-dialog__info-row">
              <MapPin size={18} className="public-dialog__icon" />
              <div>
                <strong>Địa điểm học tập:</strong>
                <p>{selectedClass.location}</p>
              </div>
            </div>

            <div className="public-dialog__info-row">
              <Clock3 size={18} className="public-dialog__icon" />
              <div>
                <strong>Thời gian &amp; Lịch học:</strong>
                <p>
                  {selectedClass.schedule} · {selectedClass.time}
                </p>
              </div>
            </div>

            <div className="public-dialog__info-row">
              <DollarSign size={18} className="public-dialog__icon" />
              <div>
                <strong>Mức học phí:</strong>
                <p className="public-dialog__fee-highlight">
                  {money(selectedClass.fee)}đ / buổi
                </p>
              </div>
            </div>

            <div className="public-dialog__info-row">
              <GraduationCap size={18} className="public-dialog__icon" />
              <div>
                <strong>Yêu cầu đối với gia sư:</strong>
                <p>{selectedClass.requirements}</p>
              </div>
            </div>

            <div className="public-dialog__info-row">
              <Users size={18} className="public-dialog__icon" />
              <div>
                <strong>Thông tin học viên &amp; Mục tiêu:</strong>
                <p>{selectedClass.learner}</p>
              </div>
            </div>
          </div>

          <div className="public-dialog__actions">
            <Link to={findOrRegisterPath} className="public-btn public-btn--yellow">
              {isTutor ? 'Đăng ký nhận lớp' : 'Đăng ký nhận lớp này ngay'} <ArrowRight size={17} />
            </Link>
            <button
              type="button"
              className="public-btn public-btn--outline"
              onClick={() => setSelectedClass(null)}
            >
              Đóng
            </button>
          </div>
        </PublicDialog>
      )}

      {privacyModalOpen && (
        <PublicDialog
          title="Quyền riêng tư & An toàn hồ sơ Gia sư"
          kicker="CHÍNH SÁCH BẢO MẬT"
          onClose={() => setPrivacyModalOpen(false)}
        >
          <div>
            <p>
              1. <strong>Bảo mật danh tính:</strong> Số điện thoại, giấy tờ tùy thân và địa chỉ nhà
              riêng của gia sư không hiển thị công khai trên trang tìm kiếm.
            </p>
            <p>
              2. <strong>Kết nối có kiểm duyệt:</strong> Chỉ sau khi hai bên xác nhận lớp học và hoàn
              tất ký quỹ an toàn, thông tin liên hệ cần thiết mới được mở theo quy định.
            </p>
            <p>
              3. <strong>Hỗ trợ đảm bảo:</strong> Nền tảng ghi nhận lịch sử check-in an toàn và hỗ
              trợ xử lý tranh chấp minh bạch cho cả học viên lẫn gia sư.
            </p>
          </div>
        </PublicDialog>
      )}
        </div>
      )}
    </LandingPortalGate>
  );
}
