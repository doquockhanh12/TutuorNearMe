/**
 * Pure persistence & keyboard helpers for the Lucian #417 Collapsible Sidebar Rail.
 */

export function readSidebarCollapsed(storageKey) {
  try {
    return (
      typeof window !== 'undefined' &&
      window.localStorage?.getItem(storageKey) === 'true'
    );
  } catch {
    return false;
  }
}

export function writeSidebarCollapsed(storageKey, collapsed) {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem(storageKey, String(Boolean(collapsed)));
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function resolveSidebarKeyIndex(key, currentIndex, itemCount) {
  if (!Number.isInteger(itemCount) || itemCount <= 0) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return itemCount - 1;
  if (key !== 'ArrowDown' && key !== 'ArrowUp') return -1;

  const base = Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < itemCount
    ? currentIndex
    : 0;
  const next = key === 'ArrowDown' ? base + 1 : base - 1;
  if (next < 0 || next >= itemCount) return -1;
  return next;
}

export function computePillGeometry(activeEl) {
  if (!activeEl) {
    return { top: 0, height: 40, visible: false };
  }
  const top = Number.isFinite(activeEl.offsetTop) ? activeEl.offsetTop : 0;
  const height = Number.isFinite(activeEl.offsetHeight) && activeEl.offsetHeight > 0
    ? activeEl.offsetHeight
    : 40;
  return { top, height, visible: true };
}
