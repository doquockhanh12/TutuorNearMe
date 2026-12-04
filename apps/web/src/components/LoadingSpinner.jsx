import { Lottie } from 'lottie-react';
import { useReducedMotion } from 'framer-motion';
import './components.css';

// Lightweight Coral Blossom pulsing ring Lottie animation (no external network fetch)
const CORAL_LOADER_ANIMATION = {
  v: '5.7.4',
  fr: 30,
  ip: 0,
  op: 60,
  w: 64,
  h: 64,
  nm: 'CoralLoader',
  ddd: 0,
  assets: [],
  layers: [
    {
      ddd: 0,
      ind: 1,
      ty: 4,
      nm: 'OuterRing',
      sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 1, k: [{ t: 0, s: [0] }, { t: 60, s: [360] }] },
        p: { a: 0, k: [32, 32, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      shapes: [
        {
          ty: 'el',
          p: { a: 0, k: [0, 0] },
          s: { a: 0, k: [42, 42] },
          nm: 'Circle',
        },
        {
          ty: 'st',
          c: { a: 0, k: [0.847, 0.239, 0.18, 1] },
          o: { a: 0, k: 100 },
          w: { a: 0, k: 6 },
          lc: 2,
          lj: 2,
          nm: 'Stroke',
          d: [
            { n: 'd', nm: 'dash', v: { a: 0, k: 82 } },
            { n: 'g', nm: 'gap', v: { a: 0, k: 54 } },
          ],
        },
      ],
      ip: 0,
      op: 60,
      st: 0,
    },
    {
      ddd: 0,
      ind: 2,
      ty: 4,
      nm: 'InnerDot',
      sr: 1,
      ks: {
        o: { a: 1, k: [{ t: 0, s: [55] }, { t: 30, s: [100] }, { t: 60, s: [55] }] },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [32, 32, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 1, k: [{ t: 0, s: [82, 82, 100] }, { t: 30, s: [108, 108, 100] }, { t: 60, s: [82, 82, 100] }] },
      },
      shapes: [
        {
          ty: 'el',
          p: { a: 0, k: [0, 0] },
          s: { a: 0, k: [14, 14] },
          nm: 'Dot',
        },
        {
          ty: 'fl',
          c: { a: 0, k: [0.996, 0.855, 0.459, 1] },
          o: { a: 0, k: 100 },
          nm: 'Fill',
        },
      ],
      ip: 0,
      op: 60,
      st: 0,
    },
  ],
};

export default function LoadingSpinner({
  size = 'md',
  label = 'Đang tải…',
  className = '',
  color = 'var(--brand-primary, #d83d2e)',
  useLottie = true,
  ...rest
}) {
  const prefersReducedMotion = useReducedMotion();
  const sizeMap = { sm: 18, md: 28, lg: 44, xl: 60 };
  const px = sizeMap[size] || 28;
  const canRenderLottie =
    useLottie && Boolean(Lottie) && !prefersReducedMotion && typeof window !== 'undefined' && px >= 24;

  return (
    <span
      role="status"
      aria-busy="true"
      aria-live="polite"
      className={`tnm-spinner tnm-spinner--${size} ${className}`.trim()}
      {...rest}
    >
      {canRenderLottie ? (
        <span style={{ width: px, height: px, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }} aria-hidden="true">
          <Lottie src={CORAL_LOADER_ANIMATION} loop autoplay style={{ width: px, height: px }} />
        </span>
      ) : (
        <svg
          width={px}
          height={px}
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="tnm-spinner__svg"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" stroke="var(--coral-100, #fff0ed)" strokeWidth="3" />
          <path d="M12 2a10 10 0 0 1 10 10" stroke={color} strokeWidth="3" strokeLinecap="round" />
        </svg>
      )}
      <span className="sr-only">{label}</span>
    </span>
  );
}
