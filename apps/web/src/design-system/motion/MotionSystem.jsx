import { Suspense, useEffect } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Outlet, useLocation } from 'react-router-dom';
import RouteLoadingFallback from '../../components/RouteLoadingFallback.jsx';
import './motion-3d.css';

const EASE_SMOOTH = [0.22, 1, 0.36, 1];

/**
 * 2D Scroll-Reveal container (fade + gentle vertical rise, once: true so sections like #subjects never fade back out).
 */
export function ScrollReveal({
  children,
  as = 'div',
  variant: _variant,
  delay = 0,
  duration = 0.24,
  amount = 0.01,
  once = true,
  className = '',
  style,
  ...rest
}) {
  const prefersReduced = useReducedMotion();
  const MotionTag = motion[as] || motion.div;

  if (prefersReduced) {
    const Tag = as || 'div';
    return (
      <Tag className={`tnm-scroll-reveal is-inview ${className}`.trim()} style={style} {...rest}>
        {children}
      </Tag>
    );
  }

  return (
    <MotionTag
      initial={{ opacity: 0.75, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once, amount }}
      transition={{ duration, delay: Math.min(delay, 0.06), ease: EASE_SMOOTH }}
      className={`tnm-scroll-reveal is-inview ${className}`.trim()}
      style={style}
      {...rest}
    >
      {children}
    </MotionTag>
  );
}

export function StaggerGroup({
  children,
  as = 'div',
  stagger: _stagger,
  delayChildren: _delayChildren,
  once: _once,
  amount: _amount,
  className = '',
  style,
  ...rest
}) {
  const Tag = as || 'div';
  return (
    <Tag className={`tnm-stagger-group is-inview ${className}`.trim()} style={style} {...rest}>
      {children}
    </Tag>
  );
}

export function StaggerItem({
  children,
  as = 'div',
  className = '',
  style,
  ...rest
}) {
  const prefersReduced = useReducedMotion();
  const MotionTag = motion[as] || motion.div;

  if (prefersReduced) {
    const Tag = as || 'div';
    return (
      <Tag className={`tnm-stagger-item ${className}`.trim()} style={style} {...rest}>
        {children}
      </Tag>
    );
  }

  return (
    <MotionTag
      initial={{ opacity: 0.75, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.01 }}
      transition={{ duration: 0.24, ease: EASE_SMOOTH }}
      className={`tnm-stagger-item ${className}`.trim()}
      style={style}
      {...rest}
    >
      {children}
    </MotionTag>
  );
}

export function Interactive3DCard({
  children,
  as = 'article',
  maxTilt: _maxTilt,
  liftPx: _liftPx,
  hoverScale: _hoverScale,
  bobbing: _bobbing,
  disabled: _disabled,
  className = '',
  style,
  onMouseEnter,
  onMouseMove,
  onMouseLeave,
  ...rest
}) {
  const Tag = as || 'article';
  return (
    <Tag
      onMouseEnter={onMouseEnter}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      style={style}
      className={['tnm-flat-card', className].filter(Boolean).join(' ')}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export function ParallaxHero({
  children,
  as = 'div',
  offset: _offset,
  className = '',
  style,
  ...rest
}) {
  const Tag = as || 'div';
  return (
    <Tag style={style} className={className} {...rest}>
      {children}
    </Tag>
  );
}

export function ViewportMotionOrchestrator() {
  return null;
}

/**
 * Clean coordinated route wrapper preserving scroll-to-top on navigation.
 */
export function AnimatedRouteLayout() {
  const location = useLocation();

  useEffect(() => {
    if (typeof window !== 'undefined' && !window.location.hash) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [location.pathname]);

  return (
    <div className="tnm-route-wrapper tnm-route-enter">
      <Suspense fallback={<RouteLoadingFallback />}>
        <Outlet />
      </Suspense>
    </div>
  );
}

export { default as RouteLoadingFallback } from '../../components/RouteLoadingFallback.jsx';
