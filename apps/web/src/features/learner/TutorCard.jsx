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

export default function TutorCard({ tutor, saved, onSave, highlighted = false, onHighlight }) {
  const { ranges } = usePublicTutorSchedule(tutor);
  const [imageFailed, setImageFailed] = useState(false);
  const offeringId = tutor.selectedOffering?.id || tutor.offerings?.[0]?.id;
  const offering = tutor.selectedOffering || tutor.offerings?.find((item) => item.id === offeringId);
  const profileUrl = `/tutors/${tutor.tutorId || tutor.id}${
    tutor.apiRecord && offeringId ? `?offering=${encodeURIComponent(offeringId)}` : ''
  }`;
  const savedId = tutor.apiRecord ? offeringId : tutor.id;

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
              src={learnerDemoPortraits[tutor.id] || tutor.image}
              alt={`Ảnh minh họa hồ sơ ${tutor.name}`}
              loading="lazy"
              onError={() => setImageFailed(true)}
            />
          ) : (
            <Avatar initials={tutor.initials} name={tutor.name} tone={tutor.avatarTone} size="lg" />
          )}
          {tutor.featured && (
            <span className="tutor-card__badge-top" title="Gia sư nổi bật">
              <TNMIcon name="success_badge" size={18} decorative />
            </span>
          )}
        </div>

        <div className="tutor-card__identity">
          <h3>
            <Link to={`/tutors/${tutor.tutorId || tutor.id}`}>{tutor.name}</Link>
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
              ? `Bỏ lưu ${tutor.apiRecord ? offering?.title || tutor.name : tutor.name}`
              : `Lưu ${tutor.apiRecord ? offering?.title || tutor.name : tutor.name}`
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
        <span className="tutor-card__verified">
          <TNMIcon name="certificate_verified" size={15} decorative />
          {tutor.apiRecord ? 'Hồ sơ từ API' : 'Hồ sơ minh họa'}
        </span>
      </div>

      {tutor.apiRecord && offering?.title && (
        <h4 className="tutor-card__offering-title">
          <Link to={profileUrl}>{offering.title}</Link>
        </h4>
      )}

      <p className="tutor-card__intro">{tutor.apiRecord ? offering?.description || tutor.intro : tutor.intro}</p>

      <div className="tutor-card__subjects" aria-label="Môn dạy">
        {tutor.subjects.map((subject) => (
          <Badge key={subject}>{subject}</Badge>
        ))}
      </div>

      <div className="tutor-card__facts">
        {tutor.apiRecord && <span>{distanceLabel(tutor)}</span>}
        <span>{(tutor.formats || []).join(' · ') || 'Chưa có hình thức học'}</span>
        <span>
          <Clock3 size={16} aria-hidden="true" />
          {tutor.apiRecord
            ? `${offering?.sessionMinutes || 'Chưa có thời lượng'} phút / buổi · Xem lịch trong gói dạy`
            : rangesSummary(ranges)}
        </span>
      </div>

      <div className="tutor-card__bottom">
        <div className="tutor-card__fee">
          <strong>
            {money(
              tutor.apiRecord && offering?.feePerSessionMinor != null
                ? BigInt(offering.feePerSessionMinor)
                : tutor.price
            )}
          </strong>
          <span>/ buổi</span>
        </div>
        <Link
          className={`button button--${tutor.featured ? 'primary' : 'secondary'} button--sm`}
          to={profileUrl}
        >
          {tutor.apiRecord ? 'Xem gói dạy' : 'Xem hồ sơ'}
          <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
