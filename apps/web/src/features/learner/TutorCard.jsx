import { ArrowUpRight, Bookmark, Clock3, Star } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { learnerDemoPortraits } from './learnerDemoPortraits.js';
import Avatar from '../../components/Avatar.jsx';
import Badge from '../../components/Badge.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { usePublicTutorSchedule } from '../tutor/TutorWorkspaceState.jsx';
import { rangesSummary } from '../../data/tutorSchedule.js';
import { distanceLabel } from '../../api/distance.js';

const money = (value) =>
  value === null || value === undefined
    ? 'Chưa có giá'
    : `${new Intl.NumberFormat('vi-VN').format(value)}đ`;

export function getSubjectIconName(subjectName) {
  if (!subjectName || typeof subjectName !== 'string') return 'find_tutor';
  const s = subjectName.toLowerCase().trim();
  if (s.includes('địa')) return 'geography';
  if (s.includes('sử')) return 'subject_history';
  if (s.includes('toán')) return 'mathematics';
  if (s.includes('anh') || s.includes('english')) return 'english';
  if (s.includes('vật lý') || s.includes('vật lí') || s.includes('lý') || s.includes('lí')) return 'physics';
  if (s.includes('hóa')) return 'chemistry';
  if (s.includes('sinh')) return 'biology';
  if (s.includes('văn') || s.includes('tiếng việt')) return 'literature';
  if (s.includes('tin') || s.includes('lập trình') || s.includes('python') || s.includes('code')) return 'computer_science';
  if (s.includes('nhạc')) return 'music';
  if (s.includes('mỹ thuật') || s.includes('hội họa') || s.includes('vẽ') || s.includes('art')) return 'art';
  if (s.includes('kinh tế') || s.includes('pháp luật')) return 'economics_business';
  if (s.includes('nhảy') || s.includes('dance')) return 'dance';
  return 'find_tutor';
}

export default function TutorCard({ tutor, saved, onSave, highlighted = false, onHighlight }) {
  const { ranges } = usePublicTutorSchedule(tutor);
  const [imageFailed, setImageFailed] = useState(false);
  const offeringId = tutor.selectedOffering?.id || tutor.offerings?.[0]?.id || tutor.id;
  const offering = tutor.selectedOffering || tutor.offerings?.find((item) => item.id === offeringId);
  const profileUrl = `/tutors/${tutor.tutorId || tutor.id}?offering=${encodeURIComponent(offeringId)}`;
  const savedId = tutor.apiRecord ? offeringId : (tutor.tutorId || tutor.id);

  const isVerified = Boolean(tutor.verified && tutor.apiRecord);
  const singleSubject = tutor.subject || offering?.subject || tutor.subjects?.[0] || 'Môn học';
  const classTitle = tutor.classTitle || offering?.title || `${singleSubject} · ${tutor.name}`;
  const briefLevel = tutor.level || offering?.level || (tutor.levels || [])[0] || '';
  const sessionFee = tutor.apiRecord ? offering?.feePerSessionMinor : tutor.price;
  const formatText = tutor.format || offering?.format || (tutor.formats || [])[0] || 'Chưa có hình thức học';
  const isOnline = formatText.toLowerCase().includes('online') || formatText.toLowerCase().includes('trực tuyến');
  const scheduleOverview = tutor.apiRecord
    ? `${offering?.sessionMinutes || 'Chưa có thời lượng'} phút / buổi · Xem lịch trong gói dạy`
    : tutor.scheduleSummary || rangesSummary(ranges);
  const summaryIntro = tutor.apiRecord ? offering?.description || tutor.intro : tutor.intro;

  return (
    <article
      id={`tutor-card-${tutor.id}`}
      onMouseEnter={() => onHighlight?.(tutor.id)}
      onFocus={() => onHighlight?.(tutor.id)}
      className={`tutor-card ${tutor.featured ? 'tutor-card--featured' : ''} ${
        highlighted ? 'is-highlighted' : ''
      }`}
    >
      <div className="tutor-card__top">
        <div className="tutor-card__avatar-wrap">
          {tutor.image && !imageFailed ? (
            <img
              className="stitch-tutor-photo"
              src={learnerDemoPortraits[tutor.tutorId || tutor.id] || tutor.image}
              alt={`Ảnh minh họa hồ sơ ${tutor.name}`}
              loading="lazy"
              onError={() => setImageFailed(true)}
            />
          ) : (
            <Avatar initials={tutor.initials} name={tutor.name} tone={tutor.avatarTone} size="lg" />
          )}
          {tutor.featured && (
            <span className="tutor-card__badge-top coral-badge-3d coral-badge-3d--featured" title="Lớp nổi bật">
              <TNMIcon name="success_badge" size={18} confirmed={true} decorative />
            </span>
          )}
        </div>

        <div className="tutor-card__identity">
          <h3>
            <Link to={profileUrl}>{tutor.name}</Link>
          </h3>
          <p>{tutor.university}</p>
        </div>

        <button
          className={`icon-button tutor-card__save ${saved ? 'is-saved' : ''}`}
          type="button"
          disabled={!savedId}
          onClick={() => onSave(savedId)}
          aria-label={
            saved
              ? `Bỏ lưu ${classTitle}`
              : `Lưu ${classTitle}`
          }
          aria-pressed={saved}
        >
          <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
      </div>

      <div className="tutor-card__meta">
        {Number.isFinite(tutor.rating) ? (
          <span className="tutor-card__rating">
            <Star size={15} fill="currentColor" aria-hidden="true" />
            <strong>{tutor.rating}</strong>
            <span>({tutor.reviews} đánh giá)</span>
          </span>
        ) : (
          <span>Chưa có đánh giá</span>
        )}
        <span className={`coral-badge-3d ${isVerified ? 'coral-badge-3d--verified' : 'coral-badge-3d--neutral'}`}>
          {isVerified ? (
            <TNMIcon name="certificate_verified" size={18} confirmed={true} decorative />
          ) : (
            <TNMIcon name="tutor_profile" size={18} decorative />
          )}
          {tutor.apiRecord ? 'Hồ sơ từ API' : 'Hồ sơ minh họa'}
        </span>
      </div>

      <h4 className="tutor-card__offering-title">
        <Link to={profileUrl}>{classTitle}</Link>
      </h4>

      <div className="tutor-card__subjects" aria-label="Môn học và cấp độ">
        <Badge>{singleSubject}</Badge>
        {briefLevel && <span className="tutor-card__level-chip">{briefLevel}</span>}
      </div>

      <p className="tutor-card__intro">{summaryIntro}</p>

      <div className="tutor-card__facts">
        {tutor.apiRecord && <span>{distanceLabel(tutor)}</span>}
        <span className={`tutor-card__format-pill ${isOnline ? 'is-online' : 'is-inperson'}`}>
          {formatText}
        </span>
        <span>
          <Clock3 size={16} aria-hidden="true" />
          {scheduleOverview}
        </span>
      </div>

      <div className="tutor-card__bottom">
        <div className="tutor-card__fee">
          <strong>
            {sessionFee == null ? 'Chưa có học phí' : money(tutor.apiRecord ? BigInt(sessionFee) : sessionFee)}
          </strong>
          {sessionFee != null && <span>/ buổi</span>}
        </div>
        <Link
          className={`button button--${tutor.featured ? 'primary' : 'secondary'} button--sm`}
          to={profileUrl}
        >
          Xem chi tiết lớp
          <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
