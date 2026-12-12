import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DOOR_FULL_EMERGE_MS,
  getBookPortalFrameState,
  getIntroQuoteId,
  getIntroSeekMs,
  hasSeenPortalIntro,
  markPortalIntroSeen,
  PORTAL_INTRO_DURATION_MS,
  PORTAL_REDUCED_MOTION_MS,
  resetPortalIntroSeen,
  shouldAutoSkipIntro,
} from '../src/features/public/portal/bookPortalTimeline.js';
import {
  findKnowledgeQuoteById,
  KNOWLEDGE_QUOTES,
  pickNextLandingQuote,
  pickRandomKnowledgeQuote,
  QUOTE_DOMAIN_LABELS,
} from '../src/features/public/portal/knowledgeQuotes.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const webSrc = path.resolve(dirname, '../src');

test('timeline holds antique cover, flips 3 pages, expands magic circle, reveals quote, and finishes at 8.3s', () => {
  const cover = getBookPortalFrameState(500);
  assert.equal(cover.phase, 'cover');
  assert.equal(cover.coverOpenAngle, 0);
  assert.equal(cover.doorRiseProgress, 0);
  assert.equal(cover.quoteOpacity, 0);

  const midFlip = getBookPortalFrameState(1750);
  assert.equal(midFlip.phase, 'flip');
  assert.ok(midFlip.coverOpenAngle >= Math.PI - 0.05);
  assert.ok(midFlip.pageFlipProgress[0] > 0.7);

  const midRise = getBookPortalFrameState(3500);
  assert.equal(midRise.phase, 'door_rise');
  assert.equal(midRise.bookTiltX, 0);
  assert.ok(midRise.magicCircleIntensity > 0.85);
  assert.ok(midRise.doorRiseProgress > 0.35 && midRise.doorRiseProgress < 0.7);

  const fullEmerge = getBookPortalFrameState(DOOR_FULL_EMERGE_MS);
  assert.equal(fullEmerge.doorRiseProgress, 1);
  assert.equal(fullEmerge.magicCircleIntensity, 0);
  assert.equal(fullEmerge.emergenceRingIntensity, 0);

  const quoteShown = getBookPortalFrameState(5800);
  assert.equal(quoteShown.phase, 'quote_reveal');
  assert.equal(quoteShown.quoteOpacity, 1);
  assert.ok(quoteShown.doorLeafAngle > 1.0);

  const entering = getBookPortalFrameState(7850);
  assert.equal(entering.phase, 'portal_enter');
  assert.ok(entering.bloomOpacity > 0.4);

  const done = getBookPortalFrameState(PORTAL_INTRO_DURATION_MS + 10);
  assert.equal(done.phase, 'complete');
  assert.equal(done.overlayOpacity, 0);
  assert.equal(done.landingRevealProgress, 1);
});

test('reduced motion timeline degrades gracefully without 3D spin/tilt and completes quickly', () => {
  const mid = getBookPortalFrameState(400, true);
  assert.equal(mid.phase, 'quote_reveal');
  assert.equal(mid.bookTiltX, 0);
  assert.equal(mid.magicCircleIntensity, 0);
  assert.equal(mid.doorRiseProgress, 1);
  assert.ok(mid.quoteOpacity > 0.9);

  const done = getBookPortalFrameState(PORTAL_REDUCED_MOTION_MS, true);
  assert.equal(done.phase, 'complete');
  assert.equal(done.overlayOpacity, 0);
  assert.equal(done.landingRevealProgress, 1);
});

test('query parameter helpers parse skipIntro, autostart, introAt, and quoteId cleanly', () => {
  assert.equal(shouldAutoSkipIntro('?autostart=1'), true);
  assert.equal(shouldAutoSkipIntro('?skipIntro=1'), true);
  assert.equal(shouldAutoSkipIntro('', '#features'), true);
  assert.equal(shouldAutoSkipIntro('?introAt=450', '#features'), false);
  assert.equal(shouldAutoSkipIntro('?replayIntro=1', '#features'), false);
  assert.equal(shouldAutoSkipIntro(''), false);

  const seenBacking = new Map();
  const mockSeenStorage = {
    getItem: (k) => (seenBacking.has(k) ? seenBacking.get(k) : null),
    setItem: (k, v) => seenBacking.set(k, String(v)),
    removeItem: (k) => seenBacking.delete(k),
  };
  assert.equal(hasSeenPortalIntro(mockSeenStorage), false);
  markPortalIntroSeen(mockSeenStorage);
  assert.equal(hasSeenPortalIntro(mockSeenStorage), true);
  resetPortalIntroSeen(mockSeenStorage);
  assert.equal(hasSeenPortalIntro(mockSeenStorage), false);

  assert.equal(getIntroSeekMs('?introAt=7400'), 7400);
  assert.equal(getIntroSeekMs('?introAt=-10'), null);
  assert.equal(getIntroSeekMs('?foo=bar'), null);

  assert.equal(getIntroQuoteId('?quoteId=ho-chi-minh-trong-nguoi'), 'ho-chi-minh-trong-nguoi');
  assert.equal(getIntroQuoteId(''), null);
});

test('expanded famous quote library has >= 60 unique quotes spanning all 7 domains and preserves original quotes', () => {
  assert.ok(
    KNOWLEDGE_QUOTES.length >= 60,
    `Expected at least 60 famous quotes, got ${KNOWLEDGE_QUOTES.length}`
  );

  const ids = new Set();
  const texts = new Set();
  const domainCounts = {};

  for (const quote of KNOWLEDGE_QUOTES) {
    assert.ok(quote.id && quote.id.trim().length > 0);
    assert.ok(quote.text && quote.text.trim().length > 0);
    assert.ok(quote.author && quote.author.trim().length > 0);
    assert.ok(QUOTE_DOMAIN_LABELS[quote.domain], `Unknown domain ${quote.domain}`);
    assert.equal(ids.has(quote.id), false, `Duplicate quote id: ${quote.id}`);
    assert.equal(texts.has(quote.text), false, `Duplicate quote text: ${quote.text}`);
    ids.add(quote.id);
    texts.add(quote.text);
    domainCounts[quote.domain] = (domainCounts[quote.domain] || 0) + 1;
  }

  for (const domain of Object.keys(QUOTE_DOMAIN_LABELS)) {
    assert.ok(
      (domainCounts[domain] || 0) >= 4,
      `Expected >= 4 quotes in domain "${domain}", got ${domainCounts[domain] || 0}`
    );
  }

  // Original core quotes preserved verbatim
  assert.ok(texts.has('Tri thức là sức mạnh.'));
  assert.ok(
    texts.has(
      'Trí tưởng tượng quan trọng hơn kiến thức. Kiến thức là hữu hạn, còn trí tưởng tượng bao trùm cả thế giới.'
    )
  );
  assert.ok(
    texts.has(
      'Sách là kho tàng tri thức của nhân loại, và việc đọc sách sẽ giúp bạn khám phá thế giới xung quanh mình.'
    )
  );
  assert.ok(findKnowledgeQuoteById('ho-chi-minh-trong-nguoi'));
});

test('pickRandomKnowledgeQuote and pickNextLandingQuote avoid repeats across consecutive landings', () => {
  const excluded = KNOWLEDGE_QUOTES[0].id;
  for (let i = 0; i < 10; i += 1) {
    const picked = pickRandomKnowledgeQuote(excluded, () => i / 10);
    assert.notEqual(picked.id, excluded);
  }

  // Clamps invalid RNG values safely
  assert.equal(pickRandomKnowledgeQuote(undefined, () => -0.5).id, KNOWLEDGE_QUOTES[0].id);
  assert.equal(
    pickRandomKnowledgeQuote(undefined, () => 1.5).id,
    KNOWLEDGE_QUOTES[KNOWLEDGE_QUOTES.length - 1].id
  );

  // Rolling sessionStorage history guarantees 20 consecutive unique quotes across page transitions
  const backing = new Map();
  const mockStorage = {
    getItem: (k) => (backing.has(k) ? backing.get(k) : null),
    setItem: (k, v) => backing.set(k, String(v)),
  };
  const seen = new Set();
  for (let i = 0; i < 20; i += 1) {
    const q = pickNextLandingQuote({ storage: mockStorage, rng: () => 0 });
    assert.equal(seen.has(q.id), false, `Repeated quote ${q.id} within 20 openings`);
    seen.add(q.id);
  }

  // Explicit preferredId override works cleanly
  const forced = pickNextLandingQuote({
    preferredId: 'mandela-education',
    storage: mockStorage,
  });
  assert.equal(forced.id, 'mandela-education');
});

test('all 3 landing pages integrate LandingPortalGate cleanly without importing temporary inner pages', () => {
  const landingChecks = [
    ['features/public/HomePage.jsx', 'kind="home"'],
    ['features/public/LearnerLanding.jsx', 'kind="learner"'],
    ['features/public/TutorLanding.jsx', 'kind="tutor"'],
  ];

  for (const [rel, expectedKind] of landingChecks) {
    const source = fs.readFileSync(path.join(webSrc, rel), 'utf8');
    assert.match(source, /import LandingPortalGate from '\.\/portal\/LandingPortalGate\.jsx'/);
    assert.ok(source.includes(expectedKind), `${rel} must mount LandingPortalGate with ${expectedKind}`);
    assert.match(source, /<PublicFooter\s+onReplayIntro=\{replayIntro\}\s*\/>/);
    assert.doesNotMatch(source, /TrialBookingForm|TutorProfileModal|cổ-tích-nguyệt-lâm/);
  }

  const requiredAssets = [
    'antique_book_cover_1795475694244.jpg',
    'antique_parchment_vellum_1795567178110.jpg',
    'mossy_ancient_wood_planks_1795722458036.jpg',
    'carved_antique_wood_relief_1795722458972.jpg',
    'mossy_ancient_stone_arch_1795722459253.jpg',
  ];
  for (const asset of requiredAssets) {
    assert.equal(
      fs.existsSync(path.join(webSrc, 'features/public/portal/assets', asset)),
      true,
      `Missing portal texture ${asset}`
    );
  }
});


test('portalQualityProfile resolves hardware tiers, overrides, and adaptive watchdog accurately', async () => {
  const {
    parsePortalQualityOverride,
    detectPreContextLowPower,
    resolvePortalQualityProfile,
    createAdaptiveFrameWatchdog,
  } = await import('../src/features/public/portal/portalQualityProfile.js');
  const { getPortalQualityOverride } = await import(
    '../src/features/public/portal/bookPortalTimeline.js'
  );

  assert.equal(parsePortalQualityOverride('?portalQuality=low'), 'low');
  assert.equal(parsePortalQualityOverride('?portalQuality=MEDIUM'), 'medium');
  assert.equal(parsePortalQualityOverride('?portalQuality=high'), 'high');
  assert.equal(parsePortalQualityOverride('?portalQuality=invalid'), null);
  assert.equal(getPortalQualityOverride('?portalQuality=low'), 'low');

  assert.equal(
    detectPreContextLowPower({
      hardwareConcurrency: 2,
      deviceMemory: 2,
      viewportWidth: 1440,
      saveData: false,
      override: null,
    }),
    true
  );
  assert.equal(
    detectPreContextLowPower({
      hardwareConcurrency: 8,
      deviceMemory: 16,
      viewportWidth: 1440,
      saveData: false,
      override: 'low',
    }),
    true
  );
  assert.equal(
    detectPreContextLowPower({
      hardwareConcurrency: 8,
      deviceMemory: 16,
      viewportWidth: 1440,
      saveData: false,
      override: 'high',
    }),
    false
  );
  assert.equal(
    detectPreContextLowPower({
      hardwareConcurrency: 4,
      deviceMemory: 4,
      viewportWidth: 540,
      saveData: true,
      override: 'ultra',
    }),
    false
  );

  const high = resolvePortalQualityProfile({
    gpuRenderer: 'NVIDIA GeForce RTX 4070',
    isSoftwareGl: false,
    hardwareConcurrency: 12,
    deviceMemory: 16,
    viewportWidth: 1440,
    devicePixelRatio: 2,
    saveData: false,
    override: null,
  });
  const medium = resolvePortalQualityProfile({
    gpuRenderer: 'AMD Radeon RX 560',
    isSoftwareGl: false,
    hardwareConcurrency: 6,
    deviceMemory: 8,
    viewportWidth: 1366,
    devicePixelRatio: 1.5,
    saveData: false,
    override: null,
  });
  const low = resolvePortalQualityProfile({
    gpuRenderer: 'Google SwiftShader',
    isSoftwareGl: true,
    hardwareConcurrency: 4,
    deviceMemory: 8,
    viewportWidth: 1440,
    devicePixelRatio: 2,
    saveData: false,
    override: null,
  });

  assert.equal(high.tier, 'high');
  assert.equal(medium.tier, 'medium');
  assert.equal(low.tier, 'low');
  assert.equal(low.useSimpleMaterials, true);
  assert.equal(low.useEnvironmentMap, false);
  assert.equal(low.useNormalMaps, false);
  assert.equal(low.useShaderVortex, false);
  assert.equal(low.useShaderMandala, false);
  assert.ok(low.moteCount < high.moteCount);
  assert.ok(low.maxPixelRatio <= medium.maxPixelRatio);
  assert.ok(medium.maxPixelRatio <= high.maxPixelRatio);

  let degradeCalls = 0;
  const watchdog = createAdaptiveFrameWatchdog({
    slowFrameThresholdMs: 36,
    sampleWindow: 4,
    onDegrade: () => {
      degradeCalls += 1;
    },
  });
  // Fast frames do not degrade
  watchdog.recordFrame(0);
  watchdog.recordFrame(16);
  watchdog.recordFrame(32);
  watchdog.recordFrame(48);
  watchdog.recordFrame(64);
  assert.equal(watchdog.isDegraded(), false);
  assert.equal(degradeCalls, 0);

  // Consecutive slow frames (>36ms rolling average) trigger degrade once
  assert.equal(watchdog.recordFrame(120), false);
  const triggered = watchdog.recordFrame(180);
  assert.equal(triggered, true);
  assert.equal(watchdog.recordFrame(240), false);
  assert.equal(watchdog.isDegraded(), true);
  assert.equal(degradeCalls, 1);

  watchdog.reset();
  assert.equal(watchdog.isDegraded(), false);
});


test('cinema video portal assets and media helpers enforce zero-Three.js runtime and bounded quote placement', async () => {
  const {
    PORTAL_MEDIA_SPECS,
    selectPortalMediaSpec,
    computePortalQuoteAnchor,
  } = await import('../src/features/public/portal/portalMediaConfig.js');

  const publicPortalDir = path.resolve(dirname, '../public/portal');
  const expectedFiles = [
    'book-portal-desktop.webm',
    'book-portal-mobile.webm',
    'book-portal-desktop-poster.jpg',
    'book-portal-desktop-door.jpg',
    'book-portal-mobile-poster.jpg',
    'book-portal-mobile-door.jpg',
  ];

  for (const fileName of expectedFiles) {
    const filePath = path.join(publicPortalDir, fileName);
    assert.equal(fs.existsSync(filePath), true, `Missing portal media ${fileName}`);
    assert.ok(fs.statSync(filePath).size > 10_000, `Empty portal media ${fileName}`);
  }

  const combinedWebmBytes =
    fs.statSync(path.join(publicPortalDir, 'book-portal-desktop.webm')).size +
    fs.statSync(path.join(publicPortalDir, 'book-portal-mobile.webm')).size;
  assert.ok(
    combinedWebmBytes <= 6 * 1024 * 1024,
    `Combined WebM size too large: ${combinedWebmBytes} bytes`
  );

  assert.equal(selectPortalMediaSpec(1440, 900).id, 'desktop');
  assert.equal(selectPortalMediaSpec(1920, 1080).id, 'desktop');
  assert.equal(selectPortalMediaSpec(390, 844).id, 'mobile');
  assert.equal(selectPortalMediaSpec(640, 900).id, 'mobile');

  for (const [w, h, spec] of [
    [1920, 1080, PORTAL_MEDIA_SPECS.desktop],
    [1680, 850, PORTAL_MEDIA_SPECS.desktop],
    [1440, 900, PORTAL_MEDIA_SPECS.desktop],
    [1366, 768, PORTAL_MEDIA_SPECS.desktop],
    [1024, 768, PORTAL_MEDIA_SPECS.desktop],
    [768, 1024, PORTAL_MEDIA_SPECS.mobile],
    [390, 844, PORTAL_MEDIA_SPECS.mobile],
    [375, 812, PORTAL_MEDIA_SPECS.mobile],
  ]) {
    const boxH = 160;
    const anchor = computePortalQuoteAnchor(w, h, spec, boxH);
    const topMargin = w <= 640 ? 64 : 22;
    assert.equal(anchor.x, w * 0.5);
    assert.ok(
      anchor.y >= boxH + topMargin,
      `Quote top clipped for ${w}x${h}: y=${anchor.y}`
    );
    assert.ok(
      anchor.y <= h * 0.48,
      `Quote intrudes into doorway for ${w}x${h}: y=${anchor.y}`
    );
  }

  const introSrc = fs.readFileSync(
    path.join(webSrc, 'features/public/portal/BookPortalIntro.jsx'),
    'utf8'
  );
  assert.doesNotMatch(introSrc, /createBookPortalScene|portalQualityProfile|from\s+['"]three/);

  const cssSrc = fs.readFileSync(
    path.join(webSrc, 'features/public/portal/book-portal-intro.css'),
    'utf8'
  );
  assert.match(cssSrc, /object-fit:\s*cover/);
  assert.doesNotMatch(cssSrc, /object-fit:\s*contain/);
  assert.doesNotMatch(cssSrc, /mask-image|-webkit-mask-image/);
  assert.match(cssSrc, /\[data-intro-phase='portal_enter'\]\s+\.tnm-book-portal__scrim/);
});
