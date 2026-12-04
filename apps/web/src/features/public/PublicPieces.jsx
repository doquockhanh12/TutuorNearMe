import { ArrowRight, Bookmark, Clock3, MapPin, Star } from 'lucide-react';
import { money } from '../../data/public.js';
import { AuthLink } from '../auth/AuthNavigation.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

export function PublicTutorCard({ tutor, saved, onSave, onOpen, to, featured = false }) {
  return (
    <article
      data-3d-surface="true"
      className={`public-tutor-card ${featured ? 'public-tutor-card--featured' : ''}`}
    >
      <div className={`public-tutor-card__portrait tone-${tutor.tone} card-3d-layer-media`}>
        {tutor.image && (
          <img
            src={tutor.image}
            alt={`Ảnh minh họa gia sư ${tutor.name}`}
            loading="lazy"
            onError={(event) => {
              event.currentTarget.hidden = true;
            }}
          />
        )}
        <span aria-hidden="true">{tutor.initials}</span>
      </div>
      <div className="public-tutor-card__content">
        <div className="public-tutor-card__top">
          <span className="public-tag">
            {tutor.verified && (
              <TNMIcon name="id_verified" size={32} confirmed={true} animated={false} style={{ marginRight: 4 }} />
            )}
            {tutor.verified ? 'Hồ sơ demo đã xác minh' : 'Hồ sơ demo'}
          </span>
          <button
            type="button"
            className={`public-save ${saved ? 'is-saved' : ''}`}
            aria-label={saved ? `Bỏ lưu ${tutor.name}` : `Lưu ${tutor.name}`}
            aria-pressed={saved}
            onClick={() => onSave(tutor.id)}
          >
            <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        </div>
        <h3>{tutor.name}</h3>
        <p className="public-tutor-card__university">{tutor.university}</p>
        <div className="public-tutor-card__rating">
          <Star size={16} fill="currentColor" aria-hidden="true" /> <strong>{tutor.rating}</strong>
          <span>{tutor.reviews} đánh giá</span>
        </div>
        <p className="public-tutor-card__bio">{tutor.bio}</p>
        <div className="public-tutor-card__facts">
          <span>{tutor.subject}</span>
          <span><MapPin size={15} aria-hidden="true" />{tutor.area}</span>
          <span><Clock3 size={15} aria-hidden="true" />{tutor.time}</span>
        </div>
        <div className="public-tutor-card__bottom">
          <div>
            <strong>{money(tutor.fee)}đ</strong>
            <small>/ buổi</small>
          </div>
          {to ? (
            <AuthLink to={to} className="public-btn public-btn--blue card-3d-layer-cta">
              Xem hồ sơ <ArrowRight size={16} aria-hidden="true" />
            </AuthLink>
          ) : (
            <button
              type="button"
              onClick={() => onOpen(tutor)}
              className="public-btn public-btn--blue card-3d-layer-cta"
            >
              Xem hồ sơ <ArrowRight size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export function DemoLink({ to, children, className = '' }) {
  return (
    <AuthLink className={`public-btn ${className}`} to={to}>
      {children} <ArrowRight size={17} aria-hidden="true" />
    </AuthLink>
  );
}
