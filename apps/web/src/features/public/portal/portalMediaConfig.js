export const PORTAL_MEDIA_SPECS = Object.freeze({
  desktop: Object.freeze({
    id: 'desktop',
    src: '/portal/book-portal-desktop.webm',
    poster: '/portal/book-portal-desktop-poster.jpg',
    doorPoster: '/portal/book-portal-desktop-door.jpg',
    width: 1920,
    height: 1080,
    doorApexNormY: 0.2255,
  }),
  mobile: Object.freeze({
    id: 'mobile',
    src: '/portal/book-portal-mobile.webm',
    poster: '/portal/book-portal-mobile-poster.jpg',
    doorPoster: '/portal/book-portal-mobile-door.jpg',
    width: 720,
    height: 1280,
    doorApexNormY: 0.3099,
  }),
});

export function selectPortalMediaSpec(viewportW = 1440, viewportH = 900) {
  const safeW = Number.isFinite(viewportW) && viewportW > 0 ? viewportW : 1440;
  const safeH = Number.isFinite(viewportH) && viewportH > 0 ? viewportH : 900;
  if (safeW <= 640 || safeH > safeW * 1.15) {
    return PORTAL_MEDIA_SPECS.mobile;
  }
  return PORTAL_MEDIA_SPECS.desktop;
}

export function computePortalQuoteAnchor(
  viewportW = 1440,
  viewportH = 900,
  mediaSpec = PORTAL_MEDIA_SPECS.desktop,
  boxHeight = 160
) {
  const safeW = Number.isFinite(viewportW) && viewportW > 0 ? viewportW : 1440;
  const safeH = Number.isFinite(viewportH) && viewportH > 0 ? viewportH : 900;
  const safeBoxH = Number.isFinite(boxHeight) && boxHeight > 0 ? boxHeight : 160;
  const spec = mediaSpec || PORTAL_MEDIA_SPECS.desktop;

  const scale = Math.max(safeW / spec.width, safeH / spec.height);
  const renderH = spec.height * scale;
  const offsetY = (safeH - renderH) * 0.5;
  const apexY = offsetY + renderH * spec.doorApexNormY;

  const topMargin = safeW <= 640 ? 64 : 22;
  const safeBottomY = Math.max(safeBoxH + topMargin, Math.min(safeH * 0.48, apexY - 14));

  return {
    x: safeW * 0.5,
    y: safeBottomY,
  };
}
