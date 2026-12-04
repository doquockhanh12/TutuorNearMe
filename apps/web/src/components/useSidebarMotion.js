import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { computePillGeometry, resolveSidebarKeyIndex } from './sidebarMotionUtils.js';

const LAST_PILL_BY_ROLE = new Map();

/**
 * Coordinates the Lucian #417 sliding active pill + arrow keyboard navigation
 * for desktop sidebars across both dashboard shells and page shells.
 */
export default function useSidebarMotion({ role, navRef, activeKey, collapsed }) {
  const initialCacheRef = useRef(undefined);
  if (initialCacheRef.current === undefined) {
    const cached = LAST_PILL_BY_ROLE.get(role);
    initialCacheRef.current = cached ? { ...cached } : null;
  }

  const [pill, setPill] = useState(() => ({
    top: initialCacheRef.current?.top ?? 0,
    height: initialCacheRef.current?.height ?? 40,
    visible: Boolean(initialCacheRef.current?.visible),
    animate: false,
  }));
  const didMountRef = useRef(false);
  const rafRef = useRef(null);

  const measureAndSync = useCallback(() => {
    const navEl = navRef?.current;
    if (!navEl) return;
    const activeEl = navEl.querySelector('.is-active, [aria-current="page"]');
    const geom = computePillGeometry(activeEl);

    if (!geom.visible) {
      initialCacheRef.current = null;
      LAST_PILL_BY_ROLE.set(role, { ...geom });
      setPill((prev) => (prev.visible ? { ...prev, visible: false, animate: true } : prev));
      didMountRef.current = true;
      return;
    }

    const glideFrom = initialCacheRef.current;
    const shouldGlideFromCache =
      Boolean(glideFrom && glideFrom.visible) &&
      (glideFrom.top !== geom.top || glideFrom.height !== geom.height);

    LAST_PILL_BY_ROLE.set(role, { ...geom });

    if (shouldGlideFromCache && typeof window !== 'undefined') {
      setPill({
        top: glideFrom.top,
        height: glideFrom.height,
        visible: true,
        animate: false,
      });
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = window.requestAnimationFrame(() => {
        initialCacheRef.current = null;
        setPill({
          top: geom.top,
          height: geom.height,
          visible: true,
          animate: true,
        });
      });
    } else {
      initialCacheRef.current = null;
      setPill({
        top: geom.top,
        height: geom.height,
        visible: true,
        animate: didMountRef.current,
      });
    }

    didMountRef.current = true;
  }, [navRef, role]);

  useLayoutEffect(() => {
    measureAndSync();
    return () => {
      if (rafRef.current && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, [measureAndSync, activeKey, collapsed]);

  useEffect(() => {
    const navEl = navRef?.current;
    if (!navEl || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      measureAndSync();
    });
    observer.observe(navEl);
    return () => observer.disconnect();
  }, [navRef, measureAndSync]);

  const pillStyle = useMemo(
    () => ({
      '--py': `${pill.top}px`,
      '--ph': `${pill.height}px`,
      opacity: pill.visible ? 1 : 0,
    }),
    [pill.top, pill.height, pill.visible],
  );

  const handleNavKeyDown = useCallback(
    (event) => {
      const navEl = navRef?.current;
      if (!navEl) return;
      const links = Array.from(navEl.querySelectorAll('a[href]'));
      if (!links.length) return;
      const currentIdx = links.indexOf(document.activeElement);
      if (currentIdx === -1) return;
      const nextIdx = resolveSidebarKeyIndex(event.key, currentIdx, links.length);
      if (nextIdx !== -1 && links[nextIdx]) {
        event.preventDefault();
        links[nextIdx].focus();
      }
    },
    [navRef],
  );

  return {
    pillStyle,
    pillVisible: pill.visible,
    pillAnimate: pill.animate,
    handleNavKeyDown,
  };
}
