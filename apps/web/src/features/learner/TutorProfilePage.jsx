import { useLayoutEffect, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, Bookmark, Clock3, MapPin, Star } from 'lucide-react';
import Avatar from '../../components/Avatar.jsx';
import Brand from '../../components/Brand.jsx';
import { tutors } from '../../data/tutors.js';
import { profileReviews, tutorProfiles } from '../../data/tutorProfiles.js';
import ProfileCalendar from './ProfileCalendar.jsx';
import ProfileChoices from './ProfileChoices.jsx';
import { removeSelectedRange } from './profileSelection.js';
import useDemoStorage from '../../hooks/useDemoStorage.js';
import LearnerHeader from './LearnerHeader.jsx';
import TutorRequestForm from './TutorRequestForm.jsx';
import './search.css';
import './profile.css';

export default function TutorProfilePage() {
  const { id } = useParams();
  const { hash } = useLocation();
  useLayoutEffect(() => {
    const target = hash && document.getElementById(hash.slice(1));
    if (target) target.scrollIntoView({ behavior: 'instant' });
    else window.scrollTo({ top: 0, behavior: 'instant' });
  }, [id, hash]);
  return <div className="public-page public-page--learner learner-page learner-search-page density-comfortable"><LearnerHeader />
    <main className="learner-container tutor-profile-page"><nav className="profile-breadcrumb" aria-label="Đường dẫn"><Link to="/learner/search"><ArrowLeft size={17} /> Tìm gia sư</Link><span>/</span><span>Hồ sơ gia sư</span></nav>
      {tutors.find((tutor) => tutor.id === id) ? <ProfileContent key={id} tutor={tutors.find((tutor) => tutor.id === id)} /> : <section className="learner-empty"><h1>Không tìm thấy gia sư</h1><p>Hồ sơ này không có trong dữ liệu minh họa.</p><Link className="button button--primary button--md" to="/learner/search">Trở về tìm kiếm</Link></section>}
    </main><footer className="learner-footer"><div className="learner-container"><Brand compact /><p>Kết nối đúng người. Học theo cách của bạn.</p><span>Hồ sơ và đánh giá minh họa · TutorNearMe</span></div></footer>
  </div>;
}

function ProfileContent({ tutor }) {
  const [saved, setSaved] = useDemoStorage('tnm.savedTutors', []);
  const [params] = useSearchParams();
  const [selection, setSelection] = useState(() => ({ subjects: [...new Set(params.getAll('subject').filter((subject) => tutor.subjects.includes(subject)))], levels: [], slots: [], formats: [], areas: [] }));
  const toggleChoice = (key, value) => setSelection((current) => ({ ...current, [key]: current[key].includes(value) ? current[key].filter((item) => item !== value) : [...current[key], value] }));
  const removeRange = (range) => setSelection((current) => ({ ...current, slots: removeSelectedRange(current.slots, range) }));
  const profile = tutorProfiles[tutor.id];
  const isSaved = saved.includes(tutor.id);
  return <div className="tutor-profile-layout"><div className="tutor-profile-main">
    <section className="profile-identity"><Avatar initials={tutor.initials} name={tutor.name} tone={tutor.avatarTone} size="xl" /><div className="profile-identity__info"><span className="eyebrow">HỒ SƠ GIA SƯ · DEMO</span><h1>{tutor.name}</h1><span className={`profile-verification ${tutor.verified ? 'is-verified' : ''}`}><BadgeCheck size={16} />{tutor.verified ? 'Hồ sơ demo đã xác minh' : 'Hồ sơ demo chưa xác minh'}</span><p>{tutor.university} · {tutor.experience}</p><span className="profile-rating"><Star size={17} fill="currentColor" /> <strong>{tutor.rating}/5</strong> · {tutor.reviews} đánh giá</span></div><div className="profile-identity__action"><strong>{new Intl.NumberFormat('vi-VN').format(tutor.price)}đ <small>/ buổi</small></strong><span><Clock3 size={15} /> {profile.duration} phút / buổi</span><button className="button button--secondary button--sm" aria-pressed={isSaved} onClick={() => setSaved((ids) => isSaved ? ids.filter((value) => value !== tutor.id) : [...ids, tutor.id])}><Bookmark size={17} fill={isSaved ? 'currentColor' : 'none'} /> {isSaved ? 'Đã lưu hồ sơ' : 'Lưu hồ sơ'}</button></div></section>
    <section className="profile-section"><h2>Giới thiệu</h2><p>{tutor.intro}</p><h3>Phương pháp đồng hành</h3><p>{profile.approach}</p></section>
    <section className="profile-section" id="profile-subjects"><h2>Môn dạy & cấp độ</h2><p>Chọn một hoặc nhiều môn. Các lựa chọn tự thêm vào form gửi yêu cầu.</p><ProfileChoices title="Môn học" options={tutor.subjects} selected={selection.subjects} onToggle={(value) => toggleChoice('subjects', value)} /><ProfileChoices title="Cấp độ (tùy chọn)" options={profile.levels} selected={selection.levels} onToggle={(value) => toggleChoice('levels', value)} /></section>
    <ProfileCalendar tutor={tutor} selected={selection.slots} onToggle={(value) => toggleChoice("slots", value)} />
    <section className="profile-section" id="profile-location"><h2><MapPin size={21} /> Khu vực & hình thức dạy</h2><ProfileChoices title="Hình thức học" options={profile.formats} selected={selection.formats} onToggle={(value) => toggleChoice('formats', value)} /><ProfileChoices title="Khu vực học" options={profile.areas} selected={selection.areas} onToggle={(value) => toggleChoice('areas', value)} /><p>Có thể chọn nhiều phương án phù hợp. Địa điểm cụ thể sẽ được trao đổi khi gia sư phản hồi.</p></section>
  </div><aside className="tutor-profile-aside"><TutorRequestForm tutor={tutor} selection={selection} onToggle={toggleChoice} onRemoveRange={removeRange} /><section className="profile-reviews"><h2>Đánh giá gần đây</h2><p className="profile-reviews__note">Nhận xét minh họa cho giao diện.</p>{profileReviews.map((review) => <article key={review.id}><Avatar initials={review.initials} name={review.name} size="sm" /><div><div className="profile-review__meta"><strong>{review.name}</strong><time>{review.date}</time></div><span className="profile-rating"><Star size={14} fill="currentColor" />{review.rating}/5</span><p>{review.text}</p></div></article>)}</section></aside></div>;
}
