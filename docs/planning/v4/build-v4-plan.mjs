import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import {
  VERTICAL_SLICES,
  V4_GATES,
  FLOW_BLUEPRINTS,
  E2E_BLUEPRINTS,
  ACCEPTANCE_CASES,
  CALLER_REFACTOR_RULES,
  CROSS_CUTTING_TESTS,
  SDD_WORKFLOW_STEPS,
} from './v4-domain-knowledge.mjs';
import { writeXlsxFile, writeDocxFile } from './v4-ooxml.mjs';

const OUT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(OUT_DIR, '../../..');
const V3_SCRATCH_XL = process.env.TNM_V3_XL_DIR || 'C:/Users/dell/.gemini/antigravity/brain/c59b82bb-3fc7-4d44-a763-f28d80a7bce8/scratch/v3_xlsx/xl';
const CHARITY_BALANCE_PATH = '/api/charity-fund/balance';
const CHARITY_BALANCE_API_ID = 'API-306';
const SCOPE_DECISIONS = [
  ['Đăng ký và eKYC', 'OTP stub, trạng thái danh tính và chứng cứ eKYC dùng fixture trong DB test. Web chỉ đọc status. Giữ nguyên guard kích hoạt; start, SMS thật và SDK để sau.', 'TF-SIGNUP-01, TF-IDENTITY-01..04, TE-E01-01, TE-E01-04, TE-E08-01'],
  ['Số dư Quỹ Trẻ Em', 'Yêu cầu phiên đăng nhập nghiệp vụ hợp lệ để xem số dư VND đã ghi sổ trên Staging. Khách chỉ thấy thông tin giới thiệu và lời mời đăng nhập.', 'API-306, FIN-22, TE-E11-04'],
  ['Rating gia sư', 'Web V4 dùng rating từ các lớp học. Điểm và thang sao năng lực đầu vào, công thức trộn điểm, AI và bảo chứng chất lượng định lượng đóng ở giai đoạn này.', 'REQ-078, REQ-110, TF-DONE-01..04'],
];

// ---------------------------------------------------------------------------
// 1. Parse V3 Extracted Excel XML
// ---------------------------------------------------------------------------
function decodeXml(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function colToIdx(ref) {
  const letters = ref.replace(/[0-9]+$/, '');
  let idx = 0;
  for (let i = 0; i < letters.length; i++) idx = idx * 26 + (letters.charCodeAt(i) - 64);
  return idx - 1;
}

function loadV3Workbook() {
  const ssPath = path.join(V3_SCRATCH_XL, 'sharedStrings.xml');
  const ss = [];
  if (fs.existsSync(ssPath)) {
    const ssXml = fs.readFileSync(ssPath, 'utf8');
    for (const m of ssXml.matchAll(/<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g)) {
      const ts = [...m[1].matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(x => decodeXml(x[1]));
      ss.push(ts.join(''));
  }
  }
  const wbXml = fs.readFileSync(path.join(V3_SCRATCH_XL, 'workbook.xml'), 'utf8');
  const relsXml = fs.readFileSync(path.join(V3_SCRATCH_XL, '_rels/workbook.xml.rels'), 'utf8');
  const relMap = {};
  for (const rm of relsXml.matchAll(/<Relationship\b([^>]+)>/g)) {
    const id = /\bId="([^"]+)"/.exec(rm[1])?.[1];
    const tgt = /\bTarget="([^"]+)"/.exec(rm[1])?.[1];
    if (id && tgt) relMap[id] = tgt.replace(/^\/?xl\//, '');
  }

  const sheets = {};
  for (const shM of wbXml.matchAll(/<(?:\w+:)?sheet\b([^>]+)>/g)) {
    const attrs = shM[1];
    const name = decodeXml(/\bname="([^"]+)"/.exec(attrs)?.[1] || '');
    const rid = /\br:id="([^"]+)"/.exec(attrs)?.[1];
    if (!name || !rid || !relMap[rid]) continue;
    const xml = fs.readFileSync(path.join(V3_SCRATCH_XL, relMap[rid]), 'utf8');
    const rows = [];
    for (const rowM of xml.matchAll(/<(?:\w+:)?row\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
      const rNum = Number(/\br="(\d+)"/.exec(rowM[1])?.[1] || (rows.length + 1));
      const cells = [];
      for (const cM of rowM[2].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const cAttrs = cM[1], body = cM[2] || '';
        const refM = /\br="([A-Z]+\d+)"/.exec(cAttrs);
        const tM = /\bt="([^"]+)"/.exec(cAttrs);
        const idx = refM ? colToIdx(refM[1]) : cells.length;
        while (cells.length <= idx) cells.push('');
        const type = tM ? tM[1] : '';
        let val = '';
        if (type === 's') {
          const vM = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body);
          if (vM) val = ss[Number(vM[1])] ?? '';
        } else if (type === 'inlineStr') {
          val = [...body.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(x => decodeXml(x[1])).join('');
        } else {
          const vM = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body);
          if (vM) val = decodeXml(vM[1]);
        }
        cells[idx] = val.trim();
      }
      rows.push({ rNum, cells });
    }
    sheets[name] = rows;
  }
  return sheets;
}

// ---------------------------------------------------------------------------
// 2. Normalize Paths & Scan Live Codebase
// ---------------------------------------------------------------------------
function normalizeEndpointKey(method, rawPath) {
  let p = String(rawPath || '').trim();
  p = p.replace(/\{([^}]+)\}/g, ':$1');
  p = p.replace(/:[^/]+/g, ':param');
  p = p.replace(/\/+/g, '/');
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  let m = String(method || '').toUpperCase().trim();
  if (m === 'GET SSE' || m === 'SSE') m = 'GET';
  return `${m} ${p}`;
}

function walkFiles(dir, predicate, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === 'dist' || ent.name === 'generated') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, predicate, acc);
    else if (predicate(full)) acc.push(full);
  }
  return acc;
}

function extractStringArrayOrSingle(rawArg) {
  const s = (rawArg || '').trim();
  if (!s) return [''];
  if (s.startsWith('[')) {
    return [...s.matchAll(/['"`]([^'"`]*)['"`]/g)].map(m => m[1]);
  }
  if (s.startsWith('{')) {
    const pathM = /path\s*:\s*(\[[^\]]*\]|['"`][^'"`]*['"`])/.exec(s);
    if (pathM) return extractStringArrayOrSingle(pathM[1]);
    return [''];
  }
  const strM = /['"`]([^'"`]*)['"`]/.exec(s);
  return strM ? [strM[1]] : [''];
}

function parseDecoratorMeta(blockText) {
  const isPublic = /@Public\s*\(/.test(blockText);
  const isNative = /@NativeAuth\s*\(/.test(blockText);
  const isExcluded = /@ApiExcludeController\s*\(/.test(blockText) || /@ApiExcludeEndpoint\s*\(/.test(blockText);
  const roles = [];
  for (const rm of blockText.matchAll(/@Roles\s*\(([^)]*)\)/g)) {
    for (const sm of rm[1].matchAll(/['"`]([^'"`]+)['"`]/g)) roles.push(sm[1]);
  }
  const guards = [];
  for (const gm of blockText.matchAll(/@UseGuards\s*\(([^)]*)\)/g)) {
    const gList = gm[1].split(',').map(x => x.trim()).filter(Boolean);
    guards.push(...gList);
  }
  const httpCode = /@HttpCode\s*\(([^)]+)\)/.exec(blockText)?.[1]?.trim() || null;
  return { isPublic, isNative, isExcluded, roles, guards, httpCode };
}

function joinApiPath(ctrlPath, methodPath) {
  const parts = ['api', ctrlPath, methodPath]
    .map(s => String(s || '').replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);
  return '/' + parts.join('/');
}

function scanBackendControllers() {
  const apiSrc = path.join(REPO_ROOT, 'apps/api/src');
  const moduleFiles = walkFiles(apiSrc, f => f.endsWith('.module.ts'));
  const moduleByName = new Map();
  for (const mf of moduleFiles) {
    const mtxt = fs.readFileSync(mf, 'utf8');
    const modName = /export\s+class\s+(\w+Module)\b/.exec(mtxt)?.[1];
    if (!modName) continue;
    const importedMods = [];
    const impM = /imports\s*:\s*\[([\s\S]*?)\]\s*,/m.exec(mtxt);
    if (impM) {
      for (const id of impM[1].matchAll(/\b([A-Za-z0-9_]+Module)\b/g)) {
        importedMods.push(id[1]);
      }
    }
    const ctrls = [];
    for (const cm of mtxt.matchAll(/controllers\s*:\s*\[([^\]]*)\]/gs)) {
      for (const id of cm[1].matchAll(/\b([A-Za-z0-9_]+)\b/g)) ctrls.push(id[1]);
    }
    moduleByName.set(modName, { importedMods, ctrls });
  }

  const mountedClasses = new Set();
  const visitedModules = new Set();
  const visitModule = (name) => {
    if (visitedModules.has(name)) return;
    visitedModules.add(name);
    const mod = moduleByName.get(name);
    if (!mod) return;
    for (const c of mod.ctrls) mountedClasses.add(c);
    for (const dep of mod.importedMods) visitModule(dep);
  };
  visitModule('AppModule');

  const files = walkFiles(apiSrc, f => f.endsWith('.ts') && !/\.(spec|test)\.ts$/.test(f));
  const endpoints = [];
  const globalGuards = 'Global Pipeline: AuthAdmissionGuard → SupabaseAuthGuard → CsrfGuard → RolesGuard';

  for (const f of files) {
    const rel = path.relative(REPO_ROOT, f).replace(/\\/g, '/');
    const txt = fs.readFileSync(f, 'utf8');
    if (!/@Controller\s*\(/.test(txt)) continue;

    // Locate every @Controller(...) class declaration in the file (supports multi-controller files)
    const ctrlHeaders = [];
    const ctrlClassRe = /@Controller\s*\(([^)]*)\)([\s\S]{0,280}?)export\s+class\s+(\w+)/g;
    let cm;
    while ((cm = ctrlClassRe.exec(txt))) {
      // Capture any stacked decorators immediately preceding @Controller on the same class
      const preStart = Math.max(0, cm.index - 250);
      const preSlice = txt.slice(preStart, cm.index);
      const preBound = Math.max(preSlice.lastIndexOf('}'), preSlice.lastIndexOf(';'));
      const fullHeader = (preBound >= 0 ? preSlice.slice(preBound + 1) : preSlice) + cm[0];
      const className = cm[3];
      if (!mountedClasses.has(className)) continue;
      ctrlHeaders.push({
        startPos: cm.index,
        bodyStart: cm.index + cm[0].length,
        ctrlPaths: extractStringArrayOrSingle(cm[1]),
        className,
        classMeta: parseDecoratorMeta(fullHeader),
      });
    }
    if (!ctrlHeaders.length) continue;

    // Find every HTTP / SSE method decorator and bind to the nearest preceding @Controller class
    const methodRe = /@(Get|Post|Put|Patch|Delete|All|Head|Options|Sse)\s*\(([^)]*)\)/g;
    let m;
    while ((m = methodRe.exec(txt))) {
      const pos = m.index;
      let owner = null;
      for (let i = ctrlHeaders.length - 1; i >= 0; i--) {
        if (pos >= ctrlHeaders[i].bodyStart) { owner = ctrlHeaders[i]; break; }
      }
      if (!owner) continue;

      const httpRaw = m[1].toUpperCase();
      const method = httpRaw === 'SSE' ? 'GET' : httpRaw;
      const isSse = httpRaw === 'SSE';
      const methodPaths = extractStringArrayOrSingle(m[2]);
      const lineNum = txt.slice(0, pos).split(/\r?\n/).length;

      // Decorators stacked BEFORE @Get/@Post (e.g. `@Header(...) @Post(...)`)
      const beforeStart = Math.max(owner.bodyStart, pos - 400);
      const rawBefore = txt.slice(beforeStart, pos);
      const lastBoundary = Math.max(rawBefore.lastIndexOf('}'), rawBefore.lastIndexOf(';'), rawBefore.lastIndexOf('{'));
      const decBlock = lastBoundary >= 0 ? rawBefore.slice(lastBoundary + 1) : rawBefore;

      // Decorators & signature AFTER @Get/@Post up to method body `{` (skip `{limit:...}` inside @Throttle/@UseInterceptors)
      const afterSlice = txt.slice(pos, Math.min(txt.length, pos + 900));
      const sigEndM = /\)\s*(?::\s*[^{]+)?\{/.exec(afterSlice.replace(/@Throttle\s*\([^)]*\)/g, '').replace(/@UseInterceptors\s*\([^)]*\)/g, ''));
      const sigBlock = sigEndM ? afterSlice.slice(0, Math.min(afterSlice.length, sigEndM.index + 80)) : afterSlice.slice(0, 400);

      const methodMeta = parseDecoratorMeta(decBlock + '\n' + sigBlock);
      const isPublic = methodMeta.isPublic || owner.classMeta.isPublic;
      const roles = methodMeta.roles.length ? methodMeta.roles : owner.classMeta.roles;
      const extraGuards = [...new Set([...owner.classMeta.guards, ...methodMeta.guards])];

      let resolvedRole = 'authenticated (session)';
      if (roles.length) resolvedRole = [...new Set(roles)].join(', ');
      else if (isPublic) resolvedRole = 'public (@Public)';
      else if (rel.includes('sms-hook')) resolvedRole = 'provider_hook (SmsHookGuard)';
      else if (rel.includes('webhooks') || owner.className.toLowerCase().includes('webhook')) resolvedRole = 'provider_webhook (HMAC/Signature)';
      else if (owner.classMeta.isNative || methodMeta.isNative) resolvedRole = 'authenticated (@NativeAuth)';

      const guardSummary = [
        isPublic ? '@Public (bypass JWT)' : globalGuards,
        extraGuards.length ? `Local: ${extraGuards.join(', ')}` : null,
      ].filter(Boolean).join(' | ');

      const dtoMatches = [...sigBlock.matchAll(/@(Body|Query|Param)\s*\([^)]*\)[\s\S]{0,60}?:\s*([A-Za-z0-9_<>{}[\]\s|]+)/g)]
        .map(dm => `${dm[1]}: ${dm[2].trim().replace(/\s+/g, ' ').slice(0, 45)}`);

      for (const cp of owner.ctrlPaths) {
        for (const mp of methodPaths) {
          const fullPath = joinApiPath(cp, mp);
          const key = normalizeEndpointKey(method, fullPath);
          endpoints.push({
            key,
            method,
            isSse,
            path: fullPath,
            file: rel,
            line: lineNum,
            className: owner.className,
            role: resolvedRole,
            guardSummary,
            isPublic,
            isExcluded: owner.classMeta.isExcluded || methodMeta.isExcluded,
            dtoParams: [...new Set(dtoMatches)].join('; ') || 'No explicit Body/Query DTO',
            httpCode: methodMeta.httpCode,
          });
        }
      }
    }
  }
  return { controllerCount: new Set(endpoints.map(e => e.file)).size, endpoints };
}

function scanOpenApiFiles() {
  const result = { main: new Set(), operations: new Map(), authV5: new Set(), attendance: new Set(), mainRawCount: 0, authCount: 0, attCount: 0 };
  const readSet = (file, targetSet) => {
    const p = path.join(REPO_ROOT, 'docs/api', file);
    if (!fs.existsSync(p)) return 0;
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    let cnt = 0;
    for (const [ep, methods] of Object.entries(j.paths || {})) {
      for (const m of Object.keys(methods)) {
        if (['get', 'post', 'put', 'patch', 'delete', 'options', 'head'].includes(m.toLowerCase())) {
          const key = normalizeEndpointKey(m, ep);
          targetSet.add(key);
          if (file === 'openapi.json') result.operations.set(key, methods[m]);
          cnt++;
        }
      }
    }
    return cnt;
  };
  result.mainRawCount = readSet('openapi.json', result.main);
  result.authCount = readSet('auth-v5.openapi.json', result.authV5);
  result.attCount = readSet('attendance.openapi.json', result.attendance);
  return result;
}

function scanApiTests() {
  const apiDir = path.join(REPO_ROOT, 'apps/api');
  const testFiles = walkFiles(apiDir, f => /\.(spec|e2e-spec|test)\.ts$/.test(f));
  const parsed = testFiles.map(f => ({
    rel: path.relative(REPO_ROOT, f).replace(/\\/g, '/'),
    content: fs.readFileSync(f, 'utf8'),
  }));
  return { count: testFiles.length, parsed };
}

function scanWebCodebase() {
  const appPath = path.join(REPO_ROOT, 'apps/web/src/App.jsx');
  const appTxt = fs.readFileSync(appPath, 'utf8');
  const routeTags = [...appTxt.matchAll(/<Route\b[^>]*path="([^"]+)"/g)].map(m => m[1]);
  const uniqueRoutes = [...new Set(routeTags)];

  const apiRegistryPath = path.join(REPO_ROOT, 'apps/web/src/api/apiRegistry.js');
  const regTxt = fs.readFileSync(apiRegistryPath, 'utf8');
  const regEntries = new Set();
  for (const rm of regTxt.matchAll(/endpoint:\s*'([^']+)',\s*method:\s*'([^']+)'/g)) {
    regEntries.add(normalizeEndpointKey(rm[2], rm[1]));
  }

  const webTestsDir = path.join(REPO_ROOT, 'apps/web/tests');
  const webTestFiles = walkFiles(webTestsDir, f => /\.(test|spec)\.(js|mjs|jsx)$/.test(f))
    .map(f => path.relative(REPO_ROOT, f).replace(/\\/g, '/'));

  const pwConfigPath = path.join(REPO_ROOT, 'apps/web/playwright.api.config.js');
  const pwConfigTxt = fs.readFileSync(pwConfigPath, 'utf8');
  const configuredSpecs = [...pwConfigTxt.matchAll(/'([^']+\.spec\.js)'/g)].map(m => m[1]);
  const missingConfiguredSpecs = configuredSpecs.filter(
    sp => !fs.existsSync(path.join(REPO_ROOT, 'apps/web/tests/e2e', sp))
  );

  // Scan web src/api/*.js and features for literal /api/... references
  const webSrcFiles = walkFiles(path.join(REPO_ROOT, 'apps/web/src'), f => /\.(js|jsx)$/.test(f))
    .map(f => ({ rel: path.relative(REPO_ROOT, f).replace(/\\/g, '/'), content: fs.readFileSync(f, 'utf8') }));

  return {
    routeTagCount: routeTags.length,
    uniqueRouteCount: uniqueRoutes.length,
    uniqueRoutes,
    registryLiveCount: regEntries.size,
    regEntries,
    webTestCount: webTestFiles.length,
    webTestFiles,
    configuredSpecs,
    missingConfiguredSpecs,
    webSrcFiles,
  };
}

// ---------------------------------------------------------------------------
// 3. Classify APIs & Generate Concrete Per-API Test Cases (V4)
// ---------------------------------------------------------------------------
function classifyScope(v3Scope, apiPath, flow) {
  if (apiPath === '/api/identity/verification/start') return 'OUT_OF_WEB_NATIVE_KYC';
  if (v3Scope === 'NỘI BỘ / PROVIDER') return 'BACKEND_INTERNAL_PROVIDER';
  if (v3Scope === 'NGỪNG · HTTP 410') return 'RETIRED_410_GUARD';
  if (v3Scope === 'HOÃN V2' || flow === 'DEFER') return 'DEFERRED_V2_GUARD';
  if (v3Scope === 'NGOÀI WEB · native/provider') return 'OUT_OF_WEB_NATIVE_KYC';
  if (v3Scope === 'LEGACY · không mount ở rebuild' || v3Scope === 'KHÁC NHÁNH') {
    return 'NON_MOUNTED_LEGACY_OR_OTHER_BRANCH';
  }
  return 'WEB_CORE_V1';
}

function getSliceForFlow(flow) {
  for (const s of VERTICAL_SLICES) {
    if (s.flows.includes(flow)) return s.id;
  }
  return 'S6';
}

function mapLegacyCaseToSlice({ v3Task, flow, title, condition }) {
  const text = `${title || ''} ${condition || ''}`.toLowerCase();
  if (v3Task === 'G0-MAP' || flow === 'OPS') return 'S0';
  if (v3Task === 'G1-CORE') {
    return /(chat|nhắn tin|conversation|commercial-offer|hội thoại|defer|hoãn|v2)/.test(text) ? 'S0' : 'S1';
  }
  if (v3Task === 'G1-AUTH') return 'S1';
  if (v3Task === 'G2-PUB' || v3Task === 'G3-LRN' || v3Task === 'G3-TUT') return 'S2';
  if (v3Task === 'G4-MATCH') return 'S3';
  if (v3Task === 'G4-LES') {
    return /(báo vắng|vắng|no-show|chấm dứt|hủy lớp|gia hạn|absence|termination|renewal|kháng cáo)/.test(text) ? 'S5' : 'S3';
  }
  if (v3Task === 'G4-FIN') {
    return /(kháng cáo|tranh chấp|hậu quyết toán|khiếu nại|dispute|appeal|post-settlement)/.test(text) ? 'S5' : 'S4';
  }
  if (v3Task === 'G5-ADM' || v3Task === 'G7-REG' || v3Task === 'G7-NF') return 'S6';
  const firstFlow = String(flow || '').split(/[;,]/)[0]?.trim();
  return firstFlow ? getSliceForFlow(firstFlow) : 'S6';
}

function describeOpenApi(operation) {
  const success = Object.entries(operation?.responses || {}).filter(([status]) => /^2\d\d$/.test(status)).map(([status, response]) => ({
    status,
    media: Object.entries(response.content || {}).map(([type, value]) => [type, value.schema?.$ref || value.schema?.format || value.schema?.type || 'schema inline']),
  }));
  return {
    success,
    request: Object.entries(operation?.requestBody?.content || {}).map(([type, value]) => [type, value.schema?.$ref || value.schema?.type || 'schema inline']),
    query: (operation?.parameters || []).filter(p => p.in === 'query').map(p => p.name),
  };
}

function retiredOrDeniedOutcome(id, scope, mounted) {
  if (id === 'API-168') return '400 EMPTY_TUTOR_SUBJECT_UPDATE khi môn thuộc Tutor; 404 khi chưa đăng ký. Chỉnh thuộc tính thương mại trên Offering.';
  if (id === 'API-297') return 'Staging bật: 409 PRE_MATCH_FUNDING_REQUIRED, không giữ theo từng lesson; dùng /requests/:requestId/fund.';
  if (id === 'API-298') return 'Staging bật: 403 LEARNER_CONFIRMATION_REQUIRED với escrow của chính Tutor. Cấu hình sandbox tắt trả 503; không ghi ledger. Quyết toán theo lifecycle.';
  if (id === 'API-121') return '410 SHARED_AVAILABILITY_RETIRED; chỉ dùng lịch theo Offering.';
  if (['API-129', 'API-299'].includes(id)) return '410 GLOBAL_AVAILABILITY_REMOVED với request hợp lệ; chỉ dùng lịch theo Offering.';
  if (scope === 'RETIRED_410_GUARD') return '410 IDENTITY_BLIND_REVIEW_REQUIRED khi Admin đủ quyền gọi route cũ.';
  if (!mounted && scope === 'NON_MOUNTED_LEGACY_OR_OTHER_BRANCH') return '404 với phiên hợp lệ; route đã bỏ hoặc không mount.';
  return '';
}

const API_STATE_ASSERTIONS = {
  'API-204': '200 {status: active, reloginRequired: true}, revoke onboarding; đăng nhập lại để có business session. Thiếu phone/eKYC fixture/tuổi/hồ sơ/hai receipts hiện hành: 409 AUTH_ONBOARDING_INCOMPLETE.',
  'API-223': 'Chọn đúng ứng viên, tạo pending/admission và reserve một lần. Chỉ BIND mới matched và sinh Lesson. paymentConsent thiếu/false 400; thiếu tiền 409 INSUFFICIENT_BALANCE, không lưu lựa chọn/request/reserve.',
  'API-226': '200 queued cho báo đầu cùng revision; replay hoặc cùng actor không tăng đếm. Hai actor độc lập thì hidden; revision cũ 409, actor tự báo/chưa đủ điều kiện 403.',
  'API-275': '200 pending và hạn fund sau consent của Tutor. 0 escrow/0 Lesson, chưa lộ thông tin theo quan hệ; cùng consent lặp không tạo reservation.',
  'API-277': 'Fund trước consent 409 TUTOR_CONSENT_REQUIRED. Fund hợp lệ reserve đúng N×fee và enqueue một lần. Hủy trước BIND nhả đúng một khoản; chưa BIND thì chưa accepted hoặc có Lesson.',
  'API-284': 'Đối chiếu report qua expectedRevision và operationId, đếm actor độc lập; lần đầu queued, replay giữ nguyên, actor thứ hai hidden. Không hiển thị Offering ẩn trên search.',
  'API-264': 'Dùng cùng endpoint process theo profile. Trong simulator, replay giữ đúng một ghi có; PayOS mock đối chiếu provider/link/amount trước ghi, return/cancel URL theo role không tự ghi có.',
  'API-269': 'Fixture confirmed earnings và điểm đến đã xác minh. Kiểm khoản dưới 1 VND thuộc nhánh no-payout, khoản dương khi provider rút tắt trả 503 EXTERNAL_PAYOUT_BLOCKED, quá thu nhập bị chặn; kiểm reserve/cancel/UNKNOWN từng bút toán.',
  'API-034': '200 trả current assignment hoặc null theo hợp đồng, tham số phân trang ngoài NoQueryDto trả 400.',
  'API-035': 'Chứng cứ nhị phân theo kind, chỉ chủ assignment hợp lệ xem được. Kiểm MIME, không lưu cache công khai và lease hết hạn bị chặn.',
  'API-048': 'Chứng chỉ truyền bytes đúng MIME và quyền lease. Đọc ngoài lease/role hoặc sau thu hồi không nhận bytes.',
  'API-052': 'Đọc bằng chứng video theo lease; kiểm full/range và quyền sau hết lease theo hợp đồng stream.',
  'API-093': 'Evidence thuộc đúng lesson/action và quyền đọc. Kiểm headers và bytes theo hợp đồng; không phơi tài nguyên của lớp khác.',
};

function buildApiAcceptanceCriteria(api) {
  if (api.path === CHARITY_BALANCE_PATH) {
    return 'GET yêu cầu phiên nghiệp vụ hợp lệ. Khách hoặc phiên sai account/context trả 401; phiên giới hạn trả 403. Đọc duy nhất currency=VND và balanceExact có hai chữ số thập phân từ sổ cái posted Staging. Lỗi nguồn trả 503.';
  }
  const oaNote = api.scopeClass === 'WEB_CORE_V1'
    ? (api.inMainOpenApi ? 'Đã có trong openapi.json' : 'Bắt buộc bổ sung vào openapi.json tại S0')
    : 'Ngoại lệ / ranh giới theo manifest';
  if (api.scopeClass === 'WEB_CORE_V1') {
    const detail = API_STATE_ASSERTIONS[api.id];
    if (detail) return detail + ' Bắt buộc khớp guard, DTO và luồng/E2E đã nối.';
    return `${api.method} ${api.path} khớp hợp đồng (${oaNote}); kiểm quyền [${api.resolvedRole}] và trạng thái ghi nhận theo route. Chạy đủ ca áp dụng cho API; nếu có CTA kiểm giá trị UI và lỗi; nếu là bước backend dùng chứng cứ từ luồng tích hợp.`;
  }


  if (api.scopeClass === 'BACKEND_INTERNAL_PROVIDER') {
    return `[L1+Provider] Chỉ chạy nội bộ / server-to-server; xác thực chữ ký HMAC/Guard hoặc health readiness; 0 rò rỉ connection string/secret; replay webhook idempotent 100%.`;
  }
  if (api.scopeClass === 'DEFERRED_V2_GUARD') {
    return `[V1 Boundary] 0 request phát sinh từ mọi màn Web V1 (kể cả thông báo/link cũ); truy cập /messages redirect đúng role; gọi trực tiếp từ ngoài bị chặn theo ranh giới DEFER.`;
  }
  if (api.scopeClass === 'RETIRED_410_GUARD') {
    return `[410 Guard] Backend trả 410 GONE ổn định; 0 request phát sinh từ giao diện Web mới (đã thay bằng luồng Blind Review / Offering mới).`;
  }
  if (api.scopeClass === 'OUT_OF_WEB_NATIVE_KYC') {
    return `[Ngoài phạm vi Web - AGENTS.md] KYC/CCCD/NFC/face native SDK không triển khai trên Web; xác nhận 0 request phát sinh từ Browser, Web chỉ đọc status từ backend.`;
  }
  return `[Không mount trên rebuildallsrouce] Không tồn tại route tại nhánh tích hợp chính (404); 0 phụ thuộc từ giao diện Web.`;
}

function generateApiTestCases(api) {
  const id = api.id;
  const m = api.method;
  const p = api.path;
  const targetTestFile = `apps/api/test/v4/${api.slice.toLowerCase()}-${api.flow.toLowerCase()}.v4.spec.ts`;
  const webAdapterFile = `apps/web/tests/v4/${api.slice.toLowerCase()}-${api.flow.toLowerCase()}.api.test.js`;
  const actor = api.resolvedRole;
  const dto = [api.dtoActual || api.requestObserved, ...api.contract.request.map(parts => parts.join(' → '))].filter(Boolean).join(' / ') || 'Không có body theo hợp đồng';
  const cases = [];
  const success = api.contract.success.map(({ status, media }) => [status, ...media.map(parts => parts.join(' → '))].join(' ')).join(' / ');
  const stateAssertion = API_STATE_ASSERTIONS[id];

  const mk = (suffix, tier, kind, cond, input, steps, expect, file) => ({
    testId: `T-${id}-${suffix}`,
    apiId: id,
    slice: api.slice,
    flow: api.flow,
    tier,
    kind,
    methodPath: `${m} ${p}`,
    precondition: cond,
    input,
    steps,
    expect,
    testFile: file,
    status: 'CHƯA CHẠY',
    evidence: '',
  });

  if (p === CHARITY_BALANCE_PATH) {
    const httpSpec = 'apps/api/src/tutor-rewards/charity-fund.spec.ts';
    return [
      mk('AUTH', 'L1-Supertest', 'Phiên đăng nhập bắt buộc', 'Khách, phiên sai context và phiên giới hạn.', 'Không có credentials hoặc phiên không đúng phạm vi.', `Gọi GET ${p} và thử đường dẫn cũ.`, '401 cho khách/sai context, 403 cho phiên giới hạn, 404 cho đường dẫn công khai cũ; không truy vấn sổ cái.', httpSpec),
      mk('BALANCE', 'L1-Supertest', 'Số dư VND đã ghi sổ', 'Có số phát sinh đã posted và pending, tiền ở tài khoản khác, và phiên nghiệp vụ hợp lệ.', 'Phiên nghiệp vụ và account/context khớp, không có query.', `Gọi GET ${p}.`, '200; đúng currency=VND và balanceExact; không tính pending, tiền khác hoặc dữ liệu cá nhân. Cache-Control: private, no-store.', httpSpec),
      mk('EMPTY', 'L1-Supertest', 'Quỹ rỗng', 'Ledger Staging sẵn sàng, không có bút toán quỹ đã posted.', 'Phiên nghiệp vụ hợp lệ.', `Gọi GET ${p}.`, '200; balanceExact="0.00".', httpSpec),
      mk('ERROR', 'L1-Supertest', 'Query ngoài hợp đồng và nguồn lỗi', 'DB lỗi hoặc môi trường không phải Staging.', '?accountId=123 hoặc không query.', `Gửi query ngoài hợp đồng rồi gọi GET ${p} khi nguồn không khả dụng.`, '400 cho query ngoài hợp đồng; 503 khi nguồn không khả dụng; không thay số lỗi bằng 0.', httpSpec),
      mk('WEB', 'L3-Playwright', 'Hiển thị số dư sau đăng nhập', 'Đã nối ba lối vào trang quỹ qua API có xác thực.', 'Khách, Learner và Tutor.', 'Khách mở /charity, sau đó đăng nhập và đối chiếu các trạng thái 200, 0 và 503.', 'Khách thấy yêu cầu đăng nhập và không thấy số dư; người dùng hợp lệ thấy số dư đúng API; 503 hiển thị chưa có dữ liệu, không tải Demo.', 'apps/web/tests/e2e/live-v4-e11.spec.js'),
    ];
  }

  if (api.guardOutcome && api.mountedInCodebase) {
    return [
      mk('GUARD', 'L1-Supertest', 'Ranh giới route còn mount', `Actor [${actor}] và request hợp lệ.`, dto,
        `Gọi ${m} ${p} và kiểm tra DB/Ledger trước và sau.`, api.guardOutcome, targetTestFile),
      mk('WEB-0CALL', 'L2-WebAdapter', 'Web dùng luồng thay thế', 'VITE_DATA_MODE=API.', 'Mở Website đúng vai trò',
        `Chạy luồng ${api.flow} và đối chiếu network trace.`, `0 lời gọi từ browser tới ${m} ${p}; đi theo luồng tích hợp đã chốt.`, webAdapterFile),
    ];
  }

  if (api.scopeClass === 'BACKEND_INTERNAL_PROVIDER' && api.flow === 'OPS') {
    return [
      mk('OK', 'L1-Supertest', 'Health/readiness', 'App đã build, DB test sạch.', 'GET không cần body.',
        `Gọi ${p} và kiểm schema health.`, `200 và trạng thái đúng route; không chứa connection string hoặc secret.`, targetTestFile),
      mk('DB-FAIL', 'L1-Supertest', 'Sự cố DB cô lập', 'Cắt DB fixture.', 'Không thay đổi dịch vụ ngoài test.',
        `Gọi ${p} khi DB lỗi.`, 'Đối chiếu liveness độc lập với DB và readiness fail khi phụ thuộc DB; không lộ thông tin.', targetTestFile),
    ];
  }

  if (['API-199', 'API-267', 'API-268'].includes(id)) {
    const outcomes = {
      'API-199': ['Hook ký hợp lệ với SMS test stub trả 200 {}; xác nhận receipt theo trạng thái gửi.', 'Guard từ chối fixture chữ ký sai. Replay không gửi SMS thật hoặc tạo delivery trùng.'],
      'API-267': ['Profile PayOS tắt trả 401, không side effect. Mock cô lập mới xác nhận đường hợp lệ theo verifier và đối soát link/amount.', 'Chữ ký sai bị chặn trong mock. Replay không ghi thêm bút toán.'],
      'API-268': ['Staging simulator: fixture ký hợp lệ ghi nhận đúng intent và số tiền một lần.', 'Sai signature trả 401 INVALID_PROVIDER_SIGNATURE. Replay không ghi có hai lần.'],
    };
    return [
      mk('PROFILE', 'L1-Supertest', 'Đúng profile kiểm thử', 'Chỉ fixtures và test stubs.', dto, `Gọi ${m} ${p} theo profile của API.`, outcomes[id][0], targetTestFile),
      mk('REPLAY', 'L4-Security', 'Chữ ký và replay', 'Test DB cô lập.', dto, 'Chạy fixture xác thực thất bại và lặp sự kiện hợp lệ.', outcomes[id][1], targetTestFile),
    ];
  }
  if (api.scopeClass === 'BACKEND_INTERNAL_PROVIDER') {
    cases.push(
      mk('OK', 'L1-Supertest', 'Provider / Health Hợp lệ', `Môi trường test DB sạch; secret/HMAC provider test kit.`, dto, `Gọi ${m} ${p} với payload/chữ ký sandbox hợp lệ.`, `HTTP 200; DB/status cập nhật đúng contract không lộ URL/secret.`, targetTestFile),
      mk('SEC', 'L4-Security', 'Sai chữ ký / Mất kết nối', `Sai X-Provider-Signature hoặc ngắt DB test tạm thời.`, `Payload sai HMAC hoặc timeout.`, `Gọi ${m} ${p} trong tình huống lỗi chữ ký hoặc dependency down.`, `Từ chối 401/403 (webhook) hoặc 503 degraded sạch (health), 0 stacktrace/secret.`, targetTestFile),
      mk('IDEMP', 'L1-Supertest', 'Replay Idempotency', `Đã xử lý thành công sự kiện cùng eventId/txId trước đó.`, `Gửi lại cùng event/webhook payload 3 lần liên tiếp.`, `Bắn lặp ${m} ${p} đồng thời và tuần tự.`, `Xử lý tối đa 1 lần trên Ledger/DB; các lần sau trả 200 idempotent không ghi đúp.`, targetTestFile),
    );
    return cases;
  }

  if (api.scopeClass === 'DEFERRED_V2_GUARD') {
    cases.push(
      mk('WEB-0CALL', 'L3-Playwright', 'Zero-Call từ Web V1', `Mọi vai trò đăng nhập ở VITE_DATA_MODE=API.`, `Quét toàn bộ route UI & /messages.`, `Mở các màn lớp, hồ sơ, thông báo, /messages; theo dõi Network tab.`, `0 request tới ${p}; /messages redirect sạch về dashboard role.`, `apps/web/tests/e2e/live-v4-e02.spec.js`),
      mk('BOUNDARY', 'L1-Supertest', 'Chặn tạo giao dịch chat V2', `Token Learner/Tutor hợp lệ.`, `Gọi trực tiếp ${m} ${p}.`, `Phát request trực tiếp tới backend.`, `Backend giữ trạng thái chặn/hạn chế V1 theo contract; không tạo giao dịch ngoài Request/ClassPost.`, targetTestFile),
    );
    return cases;
  }

  if (api.scopeClass === 'RETIRED_410_GUARD') {
    cases.push(
      mk('GONE-410', 'L1-Supertest', 'Xác nhận HTTP 410 GONE', `Tài khoản ${actor} hợp lệ.`, `Param/Query mẫu.`, `Gọi trực tiếp ${m} ${p}.`, `Backend trả chính xác HTTP 410 GONE cùng ApiErrorFilter chuẩn.`, targetTestFile),
      mk('WEB-0CALL', 'L2-WebAdapter', 'Web không còn gọi API 410', `Quét apps/web/src/ ở API mode.`, `N/A`, `Kiểm tra luồng UI mới (${api.flow}) trên trình duyệt.`, `0 request phát tới đường dẫn 410 đã ngừng.`, webAdapterFile),
    );
    return cases;
  }

  if (api.scopeClass === 'OUT_OF_WEB_NATIVE_KYC') {
    cases.push(
      mk('WEB-0CALL', 'L3-Playwright', 'Zero-Call Native KYC từ Web', `Tài khoản test pending KYC mở Web.`, `N/A`, `Mở /account/security và /learner/wallet, quan sát Network.`, `Web chỉ đọc /status; 0 request tới ${p} hoặc provider eKYC.`, `apps/web/tests/e2e/live-v4-e01.spec.js`),
      mk('SCOPE-DOC', 'L1-Supertest', 'Ranh giới quyền nội bộ eKYC', `User browser thông thường.`, `Gọi thử ${m} ${p}.`, `Kiểm tra endpoint không mở cho trình duyệt khách thông thường.`, `Tuân thủ guard native/internal, không rò rỉ bí mật upload provider.`, targetTestFile),
    );
    return cases;
  }

  if (api.scopeClass === 'NON_MOUNTED_LEGACY_OR_OTHER_BRANCH') {
    cases.push(
      mk('UNMOUNTED', 'L1-Supertest', 'Xác nhận không mount ở rebuild', `AppModule rebuildallsrouce.`, `N/A`, `Gọi ${m} ${p} và quét toàn bộ apps/web/src/.`, `Backend trả 404 (chỉ nhánh khác/legacy); Frontend V4 có 0 lời gọi tới endpoint này.`, targetTestFile),
    );
    return cases;
  }

  // WEB_CORE_V1: tailors strictly to GET vs Mutation, Public vs Protected, :id param vs Collection
  if (!api.isMutation) {
    cases.push(
      mk(
        'CONTRACT',
        'L1-Supertest',
        api.isSse ? 'SSE Stream & Schema' : 'Happy Path & OpenAPI Schema',
        `Actor [${actor}] hợp lệ; seed DB có bản ghi thuộc phạm vi.`,
        dto,
        api.isSse
          ? `Mở EventSource ${p} với cookie phiên hợp lệ → kích hoạt sự kiện nghiệp vụ.`
          : `Gọi ${m} ${p} → đối chiếu HTTP status, response schema OpenAPI và đối chiếu bản ghi DB.`,
        api.isSse
          ? `HTTP 200 text/event-stream; nhận event đúng payload của account hiện hành; đóng sạch khi unmount.`
          : stateAssertion || `HTTP ${success || api.expectedSuccessCode}; đối chiếu schema/media cho phản hồi thành công và chỉ trả dữ liệu đúng quyền.`,
        targetTestFile
      ),
      mk(
        'AUTH-RBAC',
        'L1-Supertest',
        api.isPublic ? 'Guest Boundary & PII Check' : 'Xác thực (401) & Phân quyền (403)',
        api.isPublic
          ? `Truy cập ẩn danh (không cookie) vs tài khoản đã đăng nhập.`
          : `1) Không cookie/token hết hạn; 2) Tài khoản khác role ngoài [${actor}].`,
        `Token thiếu/hết hạn hoặc role trái phép.`,
        `Gọi ${m} ${p} lần lượt với guest và từng vai trò ngoài phạm vi.`,
        api.isPublic
          ? `HTTP 200 chỉ trả dữ liệu public an toàn, 0 lộ SĐT/email/địa chỉ chi tiết/phí nội bộ.`
          : `Trả 401 khi thiếu/hết hạn phiên; trả 403 ApiError khi sai role; super_admin & admin tách biệt đúng scope.`,
        targetTestFile
      )
    );

    if (api.hasPathParam) {
      cases.push(
        mk(
          'SCOPE-ID',
          'L1-Supertest',
          'Cách ly Ownership theo :id',
          `Hai tài khoản A và B cùng role [${actor}] (hoặc cùng UID khác role).`,
          `ID tài nguyên thuộc tài khoản B hoặc ID UUID không tồn tại.`,
          `Tài khoản A gọi ${m} ${p} với :id của tài khoản B.`,
          `Từ chối 403/404 chuẩn ApiErrorFilter; không rò rỉ dữ liệu hay xác nhận tồn tại tài nguyên của B.`,
          targetTestFile
        )
      );
    }

    if (api.contract.query.length || id === 'API-034') {
      cases.push(
        mk(
          'QUERY-EDGE',
          'L1-Supertest',
          'Lọc, Phân trang & Tham số biên',
          `Số bản ghi theo route; actor [${actor}].`,
          api.contract.query.length ? `Kiểm từng field ${api.contract.query.join(', ')} theo enum/biên của OpenAPI và tổ hợp filter có hỗ trợ.` : 'Query phân trang ngoài NoQueryDto.',
          `Gọi ${m} ${p} với lần lượt các query biên & filter kết hợp.`,
          stateAssertion || `Dữ liệu tuân thủ filter, kiểu và biên; query sai trả 400 theo DTO. Chỉ kỳ vọng paging meta nếu contract định nghĩa.`,
          targetTestFile
        )
      );
    }

    cases.push(
      mk(
        'WEB-LIVE',
        'L2-WebAdapter',
        'Nối UI API-Mode & Zero-Demo',
        `VITE_DATA_MODE=API; hàm gọi tại ${api.callerHint}.`,
        `Render route ${api.webEntryHint} trên dữ liệu thật & khi API lỗi 500.`,
        `Mở route tương ứng bằng tài khoản [${actor}] → kiểm tra UI khớp DB → bơm lỗi 500 tạm thời.`,
        `UI gọi đúng ${p} (không dynamic path mù); hiển thị đúng dữ liệu DB; khi 500 hiện thông báo lỗi kèm requestId, KHÔNG rơi về canonicalDemoData.`,
        webAdapterFile
      )
    );
  } else {
    // Mutation: POST / PUT / PATCH / DELETE
    cases.push(
      mk(
        'MUTATION',
        'L1-Supertest',
        'Happy Mutation & DB State',
        `Actor [${actor}]; đúng tiền điều kiện trạng thái; có CSRF token phiên hợp lệ.`,
        `Payload DTO hợp lệ (${dto}).`,
        `Gửi ${m} ${p} kèm X-CSRF-Token → đọc lại GET tương ứng & bảng DB/Ledger liên quan.`,
        [success && `Schema thành công ${success}.`, stateAssertion || 'So response và trạng thái trước/sau với điều kiện và biến thể của luồng. Chỉ kiểm ledger/audit ở route có side effect tương ứng.'].filter(Boolean).join(' '),
        targetTestFile
      ),
      mk(
        'AUTH-CSRF',
        'L1-Supertest',
        api.isPublic ? 'Biên bảo mật xác thực public/flow' : 'Phiên, CSRF và vai trò theo guard',
        api.isPublic ? 'Chạy đúng token/flow/challenge của endpoint public, không yêu cầu cookie nghiệp vụ.' : `Sai hoặc thiếu phiên, role và CSRF khi áp dụng cho ${p}.`,
        `Cùng payload hợp lệ.`,
        `Gọi ${m} ${p} với từng điều kiện bảo mật áp dụng, kiểm state và bằng chứng của guard thực tế.`,
        api.isPublic ? 'Chỉ chấp nhận proof/flow theo hợp đồng; không tạo phiên hoặc ghi dữ liệu ngoài phạm vi.' : 'Thiếu phiên 401; vi phạm CSRF/role 403 khi áp dụng; không ghi dữ liệu.',
        targetTestFile
      ),
      mk(
        'DTO-400',
        'L1-Supertest',
        'Validation DTO & Field thừa (400)',
        `ValidationPipe (whitelist + forbidNonWhitelisted).`,
        `Thiếu field bắt buộc, sai kiểu, vượt min/max độ dài/giá trị, kèm field lạ không có trong DTO.`,
        `Gửi từng biến thể payload sai tới ${m} ${p}.`,
        `Trả HTTP 400 ApiErrorFilter ({statusCode:400, code, message, requestId}); UI map thông báo tiếng Việt sạch không lộ tên trường kỹ thuật.`,
        targetTestFile
      )
    );

    if (!api.isPublic) {
      cases.push(
        mk(
          'SCOPE-OWN',
          'L1-Supertest',
          'Ownership Isolation khi ghi',
          `Actor B cùng role [${actor}] cố ghi lên tài nguyên hoặc account context của Actor A.`,
          `Resource ID của A hoặc giả mạo header X-Account-Id.`,
          `Actor B gửi ${m} ${p} lên tài nguyên của A.`,
          `Từ chối 403/404; tài nguyên và sổ cái của A nguyên vẹn 100%.`,
          targetTestFile
        )
      );
    }

    cases.push(
      mk(
        'RACE-STATE',
        'L1-Supertest',
        'Sai Trạng thái (409) & Race / Idempotency',
        `Tài nguyên ở trạng thái không hợp lệ hoặc 2 request bắn song song / replay cùng operationId / expectedRevision.`,
        `Payload đúng nhưng stale revision / wrong state / duplicate concurrent request.`,
        `1) Gửi khi state không hợp lệ; 2) Bắn Promise.all 2 request đồng thời; 3) Gửi lại cùng operationId.`,
        stateAssertion || `Nếu route hỗ trợ state/revision hoặc operationId, áp dụng đúng mã lỗi và hiệu ứng retry theo hợp đồng. Side effect không vượt số lần được mô tả; đính kèm oracle theo flow.`,
        targetTestFile
      ),
      mk(
        'WEB-SYNC',
        'L3-Playwright',
        'Thao tác CTA thật & Đồng bộ liên màn',
        `VITE_DATA_MODE=API trên route ${api.webEntryHint}.`,
        `Thao tác thật từ Form/Modal trên trình duyệt.`,
        `Thực hiện action → kiểm tra UI không pre-render role="alert" (LGC-06) → chuyển qua các màn liên quan & reload F5.`,
        `Web trace gọi đúng ${m} ${p} trực tiếp hoặc qua luồng orchestration đã ghi. Trạng thái, counters, error state liên quan cùng khớp backend; 0 fallback Demo.`,
        webAdapterFile
      )
    );
  }

  // Các caller nhập từ V3 chỉ là tham chiếu lịch sử; gate S0 đọc caller hiện hành.




  return cases;
}

// ---------------------------------------------------------------------------
// 4. Main Build Pipeline
// ---------------------------------------------------------------------------
function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const gitSha = execSync('git rev-parse --short HEAD', { cwd: REPO_ROOT }).toString().trim();
  const gitBranch = execSync('git rev-parse --abbrev-ref HEAD', { cwd: REPO_ROOT }).toString().trim();

  const v3 = loadV3Workbook();
  const backend = scanBackendControllers();
  const openApi = scanOpenApiFiles();
  const apiTests = scanApiTests();
  const web = scanWebCodebase();

  // Map V3 API sheet + Việc API sheet
  const apiSheetRows = (v3['API'] || []).filter(r => /^API-\d+$/.test(r.cells[1]));
  const charityBalanceRow = Array(21).fill('');
  Object.assign(charityBalanceRow, {
    1: CHARITY_BALANCE_API_ID, 2: 'G4', 3: 'REWARDS', 4: 'GET', 5: CHARITY_BALANCE_PATH,
    6: 'CORE V1', 8: 'API §4.18 và quyết định V4 ngày 2026-12-06', 12: 'NoQueryDto',
    14: '/charity, /learner/charity, /tutor/charity', 16: 'Nối số dư VND từ sổ cái Staging sau khi xác thực phiên đăng nhập.',
  });
  apiSheetRows.push({ cells: charityBalanceRow });
  const workSheetRows = (v3['Việc API'] || []).filter(r => /^API-\d+$/.test(r.cells[1]));
  const workById = Object.fromEntries(workSheetRows.map(r => [r.cells[1], r.cells]));

  // Map live controllers by normalized METHOD + path
  const liveByKey = new Map();
  for (const ep of backend.endpoints) {
    if (!liveByKey.has(ep.key)) liveByKey.set(ep.key, []);
    liveByKey.get(ep.key).push(ep);
  }

  // Parse V3 Lời gọi UI (173)
  const rawCalls = (v3['Lời gọi UI'] || []).filter(r => /^CALL-\d+$/.test(r.cells[1]));
  const calls = rawCalls.map(r => {
    const c = r.cells;
    const file = c[5];
    const rawExpr = c[4];
    const needsRefactor = c[9].includes('Chưa khớp');
    const rule = CALLER_REFACTOR_RULES.find(x => file.includes(x.match));
    return {
      id: c[1],
      normPath: c[2],
      method: c[3],
      rawExpr,
      file,
      snapshotLine: c[6],
      flow: c[7],
      candidateApis: c[8],
      v3Status: c[9],
      needsRefactor,
      refactorTarget: needsRefactor
        ? (rule ? rule.target : `Thay chuỗi động tại ${file} bằng hàm tĩnh khai báo trong apps/web/src/api/ và gắn vào apiRegistry.js.`)
        : 'Đã khớp pattern tĩnh — giữ nguyên và kiểm tra DTO theo OpenAPI.',
    };
  });

  // Build inventory from V3 plus approved V4 additions.
  let liveMatchedCount = 0;
  let coreInMainOa = 0;
  let coreMissingMainOa = 0;
  let allApiTestCases = [];

  const apis = apiSheetRows.map(r => {
    const c = r.cells;
    const id = c[1];
    const v3Gate = c[2];
    const flow = c[3];
    const method = (c[4] === 'GET SSE' ? 'GET' : c[4]).toUpperCase();
    const isSse = c[4].toUpperCase().includes('SSE');
    const apiPath = c[5];
    const v3Scope = c[6];
    const scopeClass = classifyScope(v3Scope, apiPath, flow);
    const earlyDependencies = ['API-093', 'API-256', 'API-257'];
    const slice = earlyDependencies.includes(id) ? 'S3' : id === 'API-275' ? 'S2' : getSliceForFlow(flow);
    const key = normalizeEndpointKey(method, apiPath);
    const liveMatches = liveByKey.get(key) || [];
    const primaryLive = liveMatches[0] || null;
    if (primaryLive) liveMatchedCount++;

    const inMainOpenApi = openApi.main.has(key);
    const inAuthOpenApi = openApi.authV5.has(key);
    const inAttOpenApi = openApi.attendance.has(key);
    const inAnyOpenApi = inMainOpenApi || inAuthOpenApi || inAttOpenApi;

    if (scopeClass === 'WEB_CORE_V1') {
      if (inMainOpenApi) coreInMainOa++;
      else coreMissingMainOa++;
    }

    const workRow = workById[id] || [];
    const v3Role = c[10];
    const resolvedRole = primaryLive
      ? primaryLive.role
      : (v3Role && !v3Role.includes('cần khóa') ? v3Role : (scopeClass === 'OUT_OF_WEB_NATIVE_KYC' ? 'Native/External eKYC' : 'Không mount ở nhánh hiện tại'));
    const guardShort = primaryLive
      ? primaryLive.guardSummary
      : (scopeClass === 'OUT_OF_WEB_NATIVE_KYC' ? 'Ngoài phạm vi Web (Regula/Native)' : 'Không mount trên rebuildallsrouce');

    // Find existing API tests in apps/api matching this path fragment
    const pathSlug = apiPath.replace(/^\/api\/?/, '').replace(/:[^/]+/g, '');
    const shortSlug = pathSlug.split('/').filter(Boolean).slice(0, 2).join('/');
    const matchedTests = [];
    if (shortSlug) {
      for (const tf of apiTests.parsed) {
        if (tf.content.includes(shortSlug)) matchedTests.push(tf.rel);
        if (matchedTests.length >= 2) break;
      }
    }

    // Match UI calls referencing this API ID or path
    const callsForApi = calls.filter(cl => (cl.candidateApis || '').includes(id));
    const callerFiles = [...new Set(callsForApi.map(cl => cl.file))];

    const hasPathParam = /:[^/]+/.test(apiPath);
    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    const isListOrQuery = method === 'GET' && apiPath !== CHARITY_BALANCE_PATH && !hasPathParam && !isSse && !apiPath.endsWith('/me') && !apiPath.endsWith('/status') && !apiPath.endsWith('/csrf') && !apiPath.endsWith('/health');
    const isAdminSurface = /^\/api\/(admin|super-admin)\b/.test(apiPath);

    const operation = openApi.operations.get(key);
    const contract = describeOpenApi(operation);
    const guardOutcome = retiredOrDeniedOutcome(id, scopeClass, Boolean(primaryLive));
    const apiObj = {
      id,
      slice,
      v3Gate,
      flow,
      priority: workRow[4] || (isMutation ? 'P0' : 'P1'),
      method: c[4],
      normalizedMethod: method,
      isSse,
      isMutation,
      hasPathParam,
      isListOrQuery,
      isPublic: primaryLive?.isPublic || false,
      isAdminSurface,
      path: apiPath,
      normalizedKey: key,
      v3Scope,
      scopeClass,
      sourceRule: c[8],
      controllerActual: primaryLive ? `${primaryLive.file}:${primaryLive.line} (${primaryLive.className})` : c[9],
      mountedInCodebase: Boolean(primaryLive),
      resolvedRole,
      guardShort,
      dtoActual: primaryLive?.dtoParams || c[12],
      requestObserved: c[12],
      expectedSuccessCode: guardOutcome ? '' : contract.success.map(result => result.status).join('/') || primaryLive?.httpCode || '',
      guardOutcome,
      contract,
      inMainOpenApi,
      inAuthOpenApi,
      inAttOpenApi,
      inAnyOpenApi,
      inApiRegistryJs: web.regEntries.has(key),
      webEntryHint: c[14],
      callerHint: callerFiles.length ? callerFiles.join(', ') : (isAdminSurface ? 'apps/web/src/features/admin/AdminApiWorkspace.jsx' : 'apps/web/src/api/'),
      workSummary: workRow[7] || c[16] || `${method} ${apiPath}`,
      integrationTask: c[16] || workRow[12] || '',
      existingApiTests: matchedTests,
      v3TestCount: Number(c[20]) || 0,
    };
    apiObj.acceptanceCriteria = buildApiAcceptanceCriteria(apiObj);
    if (guardOutcome) apiObj.acceptanceCriteria = guardOutcome + ' Web không có CTA gọi trực tiếp.';
    if (['API-093', 'API-256', 'API-257'].includes(id)) apiObj.integrationTask += ' Kiểm ở S3 trước ATT/DONE; S6 chạy lại trong FilePolicy và ma trận quyền.';
    const tcs = generateApiTestCases(apiObj);
    apiObj.testCases = tcs;
    apiObj.v4TestCount = tcs.length;
    allApiTestCases.push(...tcs);
    return apiObj;
  });

  // Check any mounted endpoint missing from V3 (e.g., GET /api/auth/realtime vs GET SSE /api/auth/realtime)
  const v3NormKeys = new Set(apis.map(a => a.normalizedKey));
  const extraMountedNotInV3 = backend.endpoints.filter(ep => !v3NormKeys.has(ep.key));

  // Build 33 Flows + 132 specialized flow tests
  const v3FlowRows = (v3['Luồng'] || []).filter(r => r.rNum >= 6 && /^[A-Z]+$/.test(r.cells[1] || ''));
  const allFlowTestCases = [];
  const flows = v3FlowRows.map(r => {
    const c = r.cells;
    const code = c[1];
    const bp = FLOW_BLUEPRINTS[code];
    if (!bp) throw new Error(`Missing FLOW_BLUEPRINTS for ${code}`);
    const flowApis = apis.filter(a => a.flow === code);
    const webCoreApis = flowApis.filter(a => a.scopeClass === 'WEB_CORE_V1');

    const flowCases = [
      {
        testId: `TF-${code}-01`,
        flow: code,
        slice: bp.slice,
        kind: 'Đường chuẩn xuyên tầng FE→BE→DB→UI',
        actors: c[4],
        apiChain: flowApis.map(a => a.id).join(', ') || 'Cross-route WebQA',
        precondition: `VITE_DATA_MODE=API; DB seeded chuẩn luồng ${code}; đủ actor [${c[4]}].`,
        steps: bp.happySteps,
        expect: bp.happyExpect,
        testFile: `apps/web/tests/v4/flow-${code.toLowerCase()}.test.js`,
        status: 'CHƯA CHẠY',
      },
      {
        testId: `TF-${code}-02`,
        flow: code,
        slice: bp.slice,
        kind: 'Cách ly quyền, Dữ liệu & Lỗi nghiệp vụ đặc thù',
        actors: c[4],
        apiChain: webCoreApis.map(a => a.id).join(', ') || flowApis.map(a => a.id).join(', '),
        precondition: `Hai tài khoản cùng/khác role; payload vi phạm rule đặc thù luồng ${code}.`,
        steps: bp.negSteps,
        expect: bp.negExpect,
        testFile: `apps/web/tests/v4/flow-${code.toLowerCase()}.test.js`,
        status: 'CHƯA CHẠY',
      },
      {
        testId: `TF-${code}-03`,
        flow: code,
        slice: bp.slice,
        kind: 'Tranh chấp đồng thời, Retry, Reload & Phục hồi',
        actors: c[4],
        apiChain: webCoreApis.filter(a => a.isMutation).map(a => a.id).join(', ') || flowApis.map(a => a.id).join(', '),
        precondition: `Clock control / multi-tab / network interruption harness.`,
        steps: bp.raceSteps,
        expect: bp.raceExpect,
        testFile: `apps/web/tests/v4/flow-${code.toLowerCase()}.test.js`,
        status: 'CHƯA CHẠY',
      },
      {
        testId: `TF-${code}-04`,
        flow: code,
        slice: bp.slice,
        kind: 'Đồng bộ liên màn hình, Zero-Demo & UI Hygiene (DF/LGC-06)',
        actors: c[4],
        apiChain: flowApis.map(a => a.id).join(', ') || 'All Web Routes',
        precondition: `Mở song song các màn hình ${c[5]}; kiểm tra cả kịch bản API trả 500.`,
        steps: bp.syncSteps,
        expect: bp.syncExpect,
        testFile: `apps/web/tests/v4/flow-${code.toLowerCase()}.test.js`,
        status: 'CHƯA CHẠY',
      },
    ];
    for (const [id, sourceRef, apiChain, e2e, steps, expect, slice, owner = id.split('-')[1]] of ACCEPTANCE_CASES) {
      if (owner !== code) continue;
      flowCases.push({
        testId: id, flow: code, slice: slice || bp.slice, kind: 'Nghiệm thu biên nghiệp vụ có oracle', actors: c[4],
        apiChain: apiChain || flowApis.map(a => a.id).join(', '),
        precondition: `Test DB cô lập, role và clock đúng nghiệp vụ · ${sourceRef}`,
        steps, expect, sourceRef, e2e,
        testFile: `apps/web/tests/v4/flow-${code.toLowerCase()}.test.js`, status: 'CHƯA CHẠY',
      });
    }
    allFlowTestCases.push(...flowCases);

    return {
      code,
      slice: bp.slice,
      v3Gate: c[2],
      name: c[3],
      actors: c[4],
      entryPoints: c[5],
      sourceRef: c[6],
      sequence: bp.seq,
      apiCount: flowApis.length,
      webCoreCount: webCoreApis.length,
      apiIds: flowApis.map(a => a.id),
      e2eSuites: E2E_BLUEPRINTS.filter(suite => suite.flows.includes(code)).map(suite => suite.code).join(', '),
      flowAcceptanceCriteria: bp.ac,
      testCaseIds: flowCases.map(tc => tc.testId),
      status: 'CHƯA CHẠY',
    };
  });

  // Build 12 E2E suites + 48 non-duplicate E2E test cases
  const allE2eTestCases = [];
  const e2eSuites = E2E_BLUEPRINTS.map(suite => {
    const suiteCases = suite.cases.map((tc, idx) => ({
      testId: `TE-${suite.code}-0${idx + 1}`,
      suiteCode: suite.code,
      slice: tc.slice || suite.slice,
      flows: suite.flows.join(', '),
      variant: tc.variant,
      actors: suite.actors,
      setup: tc.setup,
      steps: tc.steps,
      expect: tc.expect,
      specFile: suite.file,
      status: 'CHƯA CHẠY',
    }));
    allE2eTestCases.push(...suiteCases);
    const assignment = suiteCases.map(item => `${item.testId} (${item.slice})`).join(', ');
    const acText = suite.code === 'E12'
      ? `S0 lấy evidence readiness của TE-E12-01. S6 chạy đầy đủ trên build phát hành: ${assignment}.`
      : `Chạy các ca tại lát ghi bên cạnh, sau đó chạy đủ 4 ca ở lát cuối của bộ trên Playwright Live FE+BE: ${assignment}.`;
    return {





      code: suite.code,
      slice: suite.slice,
      title: suite.title,
      flows: suite.flows.join(', '),
      actors: suite.actors,
      specFile: suite.file,
      caseCount: suiteCases.length,
      caseIds: suiteCases.map(x => x.testId).join(', '),
      acceptanceCriteria: acText,
      status: 'CHƯA CHẠY',
    };
  });

  // Build 68 UI Routes reconciled against App.jsx (80 tags / 68 unique)
  const v3UiRows = (v3['UI'] || []).filter(r => /^WEB-\d+$/.test(r.cells[1]));
  const uiRoutes = v3UiRows.map(r => {
    const c = r.cells;
    const routePath = c[3];
    const flow = c[4];
    const isInAppJsx = web.uniqueRoutes.includes(routePath);
    const isRedirectOrAlias = ['/tutor/register', '/tutor/schedule', '/messages', '*'].includes(routePath);
    const isErrorPage = routePath.startsWith('/error/');
    const isSuperAdminDup = ['/super-admin', '/super-admin/settings', '/super-admin/logs', '/reset-password', '/auth/callback', '/auth/onboarding', '/account/security', '/messages', '/error/403', '/error/500', '/error/505', '*'].includes(routePath);
    const isCharity = ['/charity', '/learner/charity', '/tutor/charity'].includes(routePath);
    return {
      id: c[1],
      route: routePath,
      slice: getSliceForFlow(flow),
      flow,
      role: c[5],
      inAppJsx: isInAppJsx,
      routeKind: isErrorPage ? 'Error Page' : isRedirectOrAlias ? 'Redirect/Guard/Fallback' : isSuperAdminDup ? 'Dual-mounted (Standard + SuperAdmin isolated)' : 'Primary App Screen',
      steps: c[8],
      candidateApis: isCharity ? CHARITY_BALANCE_API_ID : c[9],
      flowTests: `TF-${flow}-01..04`,
      e2eSuites: c[11],
      acceptanceCriteria: isCharity
        ? 'Chỉ hiển thị số dư VND từ API-306 khi có phiên đăng nhập hợp lệ. Khách thấy lời mời đăng nhập, không thấy số dư. Phân biệt 0.00 với 503 và không dùng dữ liệu Demo.'
        : `Route ${routePath} load trong VITE_DATA_MODE=API không console/pageerror; đúng RBAC role [${c[5]}]; pass F5 reload, responsive 1440/390, DF-01..06 & LGC-06.`,
      status: 'CHƯA CHẠY',
    };
  });

  // 291 Legacy Web & 162 Requirements & 13 Sources
  const legacyWeb = (v3['Legacy Web'] || []).filter(r => r.rNum >= 6 && r.cells[1]).map(r => ({
    id: r.cells[1],
    v3Task: r.cells[2],
    kind: r.cells[3],
    priority: r.cells[4],
    role: r.cells[5],
    title: r.cells[6],
    condition: r.cells[7],
    steps: r.cells[8],
    expect: r.cells[9],
    source: r.cells[10],
    origRow: r.cells[11],
    flow: r.cells[12],
    slice: mapLegacyCaseToSlice({
      v3Task: r.cells[2],
      flow: r.cells[12],
      title: r.cells[6],
      condition: r.cells[7],
    }),
    status: 'CẦN CHẠY LẠI TRÊN V4',
  }));
  Object.assign(legacyWeb.find(test => test.id === 'FIN-22'), {
    condition: 'Ledger Staging có số dư đã ghi sổ, số dư 0 và tình huống nguồn không khả dụng.',
    steps: 'Mở /charity khi chưa đăng nhập, rồi kiểm các đường dẫn trang quỹ sau khi đăng nhập và đối chiếu GET /api/charity-fund/balance.',
    expect: 'Khách thấy yêu cầu đăng nhập và không thấy số dư. Phiên nghiệp vụ xem số dư VND từ Ledger Staging, phân biệt 0 và lỗi 503; không dùng Demo hoặc dữ liệu cá nhân.',
    source: 'API-306, TE-E11-04, quyết định V4 ngày 2026-12-06',
  });
  const legacyEdits = {
    'MAT-04': { expect: 'Chọn nghiệm khả thi tối ưu theo đặc tả; chấp nhận mọi nghiệm đồng hạng. Batch sau không thay lớp đã confirmed.' },
    'LES-20': { slice: 'S5', flow: 'APPEAL' },
    'FIN-12': { expect: 'Xác nhận buổi không tự nhả HOLD. Sau class closeout, đủ điều kiện quyết toán và không còn hồ sơ mở, ghi đúng một bút toán phí/thu nhập theo snapshot. Đối chiếu TE-E07-01/03 và journal drift=0.' },
    'REG-02': { steps: 'Chạy Website theo vai trò, luồng thẳng và nhánh timeout/duyệt lại/rollback. Lặp lại ca lỗi và nhóm chịu ảnh hưởng.' },
    'REG-04': { steps: 'Smoke Website theo tất cả vai trò trên Staging đã duyệt. Diễn tập rollback artifact trong môi trường cô lập và đọc ledger, lịch, quyền trước/sau.' },
    'ADM-15': { steps: 'Dùng tab trường tại /admin/subjects. Kiểm tạo/sửa/DELETE archive theo hợp đồng catalog, trường giữ lịch sử và successor nếu dùng. Mục giáo dục dùng GET/PATCH.', expect: 'Đúng DTO/revision, audit và dữ liệu lịch sử. Không gọi route /archive hay /merge đời cũ.' },
  };
  for (const test of legacyWeb) {
    Object.assign(test, legacyEdits[test.id]);
    test.required = test.id !== 'TUT-22';
    if (!test.required) test.status = 'NGOÀI PHẠM VI WEB';
  }

  const requirements = (v3['Yêu cầu'] || []).filter(r => /^REQ-\d+$/.test(r.cells[1])).map(r => ({
    id: r.cells[1],
    sourceSection: r.cells[2],
    summary: r.cells[3],
    v3Task: r.cells[4],
    relatedCasesOrApis: r.cells[5],
    locator: r.cells[6],
    flows: r.cells[8],
    status: 'CẦN XÁC NHẬN Ở SLICE',
  }));
  for (const req of requirements) {
    const number = Number(req.id.split('-')[1]);
    if (number === 76) req.flows = 'MATCH, ATT, HOME, DONE, ABS, TERM, APPEAL, WALLET';
    if (number === 77) req.flows = 'PUBLIC, POLICY, ADM';
    if (number >= 29 && number <= 33) {
      req.relatedCasesOrApis = 'API-116, API-187, TF-RATING-01, TE-E05-01, TE-E07-01';
      req.flows = 'DONE, WALLET';
    } else if (number >= 34 && number <= 40) {
      req.relatedCasesOrApis = 'TF-ABS-05, TF-TERM-05, TF-APPEAL-05, TE-E06-01, TE-E07-03';
      req.flows = 'ABS, TERM, APPEAL, WALLET';
    }
  }
  Object.assign(requirements.find(requirement => requirement.id === 'REQ-078'), {
    summary: 'V4 giữ minh chứng và kiểm duyệt hồ sơ theo hợp đồng hiện có. Rating công khai của gia sư chỉ lấy từ đánh giá lớp học; điểm năng lực đầu vào và bảo chứng định lượng ngoài phạm vi.',
    relatedCasesOrApis: 'REQ-110, TF-DONE-01..04', status: 'ĐÃ CHỐT PHẠM VI V4',
  });
  Object.assign(requirements.find(requirement => requirement.id === 'REQ-110'), {
    relatedCasesOrApis: 'REQ-078, TF-DONE-01..04',
    status: 'ĐÃ CHỐT PHẠM VI V4',
  });

  const sources = (v3['Nguồn'] || []).filter(r => r.rNum >= 6 && /^[A-Z0-9_]+$/.test(r.cells[1] || '')).map(r => ({
    code: r.cells[1],
    name: r.cells[2],
    role: r.cells[3],
    url: r.cells[4],
    updatedAt: r.cells[5],
    revisionOrSha: r.cells[6],
    rule: r.cells[7],
  }));

  // Codebase Audit Findings (SSOT Table)
  const auditFindings = [
    { id: 'AUD-01', area: 'Git Baseline', v3Claim: 'Tham chiếu kép rebuildallsrouce 9447aa9 & redesign-vnext c5843c9', repoActual: `Branch ${gitBranch} @ ${gitSha} (đã merge redesign-vnext qua 9020887)`, gap: 'Nhiễu 92 nhãn "Chưa khớp trên redesign-vnext".', resolution: 'Chốt 1 nhánh duy nhất rebuildallsrouce; loại bỏ so sánh kép ở S0.' },
    { id: 'AUD-02', area: 'Backend Endpoints', v3Claim: '305 API (301 rebuild + 2 redesign + 2 Regula)', repoActual: `${backend.controllerCount} file nguồn / ${backend.endpoints.length} decorators thực tế; ${liveMatchedCount} mục mount, gồm API-306 đọc số dư quỹ; 2 Provisioning chưa mount, 2 khác nhánh và 2 Regula ngoài.`, gap: 'V3 có 252 API chưa khóa Guard, 26 API chưa khóa Role và chưa có API số dư quỹ.', resolution: `Đối chiếu Guard, quyền và DTO cho ${liveMatchedCount} API đang mount; API-306 đọc số dư Staging qua phiên nghiệp vụ hợp lệ.` },
    { id: 'AUD-03', area: 'OpenAPI Spec Coverage', v3Claim: 'Baseline V3 chưa gộp đủ Web Core.', repoActual: `${openApi.mainRawCount} operation, ${coreInMainOa}/${coreInMainOa + coreMissingMainOa} Web Core; ${coreMissingMainOa} thiếu.`, gap: 'API native/internal nằm ngoài C-02 theo nhãn phạm vi.', resolution: 'Giữ C-02 và C-13 trên cặp METHOD + path và xác nhận không có lại API-214, API-215, API-303.' },
    { id: 'AUD-04', area: 'Web Routes Count', v3Claim: '68 URL trong sheet UI (55-route ở Legacy Web)', repoActual: `App.jsx có ${web.routeTagCount} thẻ <Route> tương ứng ${web.uniqueRouteCount} path duy nhất (12 bản sao nằm trong khối cô lập super_admin); AGENTS.md nhắc baseline 54`, gap: 'Lệch con số giữa 54 / 55 / 68 / 80 khiến đội QA dễ hiểu nhầm thiếu route.', resolution: 'V4 đối chiếu rõ 68 unique paths = 54 màn cốt lõi + error/redirect/alias + 12 bản sao cô lập super_admin.' },
    { id: 'AUD-05', area: 'Frontend API Client & Registry', v3Claim: '173 caller snapshot V3, 48 dòng từng được gắn cờ.', repoActual: `Registry hiện có ${web.registryLiveCount} cặp mà bộ quét nhận diện. C-13 kiểm caller trong lớp API và các mốc registry cụ thể.`, gap: 'C-13 không thay thế nghiệm thu các CTA, trạng thái và permission ở trình duyệt.', resolution: 'Dùng tab caller như lịch sử; mỗi lát bổ sung evidence từ network trace Web hiện hành, gồm API-306, báo cáo tin, lỗi Admin và ranh giới Chat V2.' },
    { id: 'AUD-06', area: 'Playwright Live API Config', v3Claim: '12 bộ được đưa vào thiết kế.', repoActual: `Config hiện tham chiếu ${web.configuredSpecs.length} file, ${web.missingConfiguredSpecs.length} path bị thiếu. ${e2eSuites.filter(s => fs.existsSync(path.join(REPO_ROOT, s.specFile))).length}/12 file Live V4 đã có trên đĩa.`, gap: 'Config hợp lệ chưa cho biết các bộ V4 đã chạy.', resolution: 'Viết và khóa spec tại Pha 1, kiểm Playwright --list chứng minh ca được thu thập rồi mới chạy và ký S6.' },
    { id: 'AUD-07', area: 'Test Depth vs Boilerplate', v3Claim: '2,581 API test (rải đều RACE/RETRY lên cả GET health) + E01 trùng lặp TE-E01-02/03', repoActual: `Repo có sẵn ${apiTests.count} file API spec + ${web.webTestCount} file Web test nhưng chưa gắn mã API-xxx`, gap: 'Ca test V3 quá chung chung, trùng lặp; chưa tận dụng 375+ test sẵn có.', resolution: `Tinh gọn thành ${allApiTestCases.length} ca API sát bản chất HTTP + ${allFlowTestCases.length} ca Luồng chuyên biệt + ${allE2eTestCases.length} ca E2E tách biệt hoàn toàn.` },
    { id: 'AUD-08', area: 'Tuân thủ AGENTS.md', v3Claim: 'Giữ Regula/eKYC trong tổng 305 để truy vết', repoActual: 'AGENTS.md đưa KYC/CCCD/NFC/Face ra ngoài phạm vi nếu chưa được giao, bảo vệ Prod DB và giữ DF-01..06 & LGC-06.', gap: 'Ca cũ gộp kiểm trạng thái Web với khởi tạo và SDK Mobile.', resolution: 'Tách start và API native khỏi Web. OTP/eKYC dùng fixture phù hợp, PayOS sandbox, C-15 giữ DF-01..06 & LGC-06.' },
  ];

  // Slice summary metrics
  const slicesSummary = VERTICAL_SLICES.map(s => {
    const sApis = apis.filter(a => a.slice === s.id);
    const sCoreApis = sApis.filter(a => a.scopeClass === 'WEB_CORE_V1');
    const sFlows = flows.filter(f => f.slice === s.id);
    const sApiTests = allApiTestCases.filter(t => t.slice === s.id);
    const sFlowTests = allFlowTestCases.filter(t => t.slice === s.id);
    const sE2eTests = allE2eTestCases.filter(t => t.slice === s.id);
    const sCrossTests = CROSS_CUTTING_TESTS.filter(t => t.slice === s.id);
    const sLegacyTests = legacyWeb.filter(l => l.slice === s.id);
    const sRoutes = uiRoutes.filter(u => u.slice === s.id);
    return {
      ...s,
      apiCount: sApis.length,
      coreApiCount: sCoreApis.length,
      flowCount: sFlows.length,
      routeCount: sRoutes.length,
      apiTestCount: sApiTests.length,
      flowTestCount: sFlowTests.length,
      e2eTestCount: sE2eTests.length,
      crossCuttingCount: sCrossTests.length,
      legacyWebCount: sLegacyTests.length,
      totalTests: sApiTests.length + sFlowTests.length + sE2eTests.length + sCrossTests.length,
    };
  });

  const manifest = {
    meta: {
      version: 'V4.2',
      generatedAt: new Date().toISOString(),
      branch: gitBranch,
      gitSha,
      baseline: 'HEAD cùng working tree tại lúc sinh tài liệu; kết quả runtime cần SHA/artifact riêng.',
      title: 'TutorNearMe vNext (Website) — Kế hoạch Tích hợp FE–BE Thống nhất & Bộ Test Case V4 (SDD)',
      counts: {
        apisTotal: apis.length,
        mountedControllerFiles: backend.controllerCount,
        apisMountedLive: liveMatchedCount,
        apisCoreV1: apis.filter(a => a.scopeClass === 'WEB_CORE_V1').length,
        apisCoreInMainOpenApi: coreInMainOa,
        apisCoreMissingMainOpenApi: coreMissingMainOa,
        apisBackendInternalProvider: apis.filter(a => a.scopeClass === 'BACKEND_INTERNAL_PROVIDER').length,
        apisDeferredV2: apis.filter(a => a.scopeClass === 'DEFERRED_V2_GUARD').length,
        apisRetired410: apis.filter(a => a.scopeClass === 'RETIRED_410_GUARD').length,
        apisOutOfWebNativeKyc: apis.filter(a => a.scopeClass === 'OUT_OF_WEB_NATIVE_KYC').length,
        apisNonMounted: apis.filter(a => a.scopeClass === 'NON_MOUNTED_LEGACY_OR_OTHER_BRANCH').length,
        apiTestsTotal: allApiTestCases.length,
        flowsTotal: flows.length,
        flowTestsTotal: allFlowTestCases.length,
        e2eSuitesTotal: e2eSuites.length,
        e2eTestsTotal: allE2eTestCases.length,
        crossCuttingTotal: CROSS_CUTTING_TESTS.length,
        uiRoutesUnique: uiRoutes.length,
        appJsxRouteTags: web.routeTagCount,
        uiCallsTotal: calls.length,
        uiCallsNeedRefactor: calls.filter(c => c.needsRefactor).length,
        legacyWebTotal: legacyWeb.length,
        legacyWebRequired: legacyWeb.filter(test => test.required).length,
        requirementsTotal: requirements.length,
        sourcesTotal: sources.length,
        gatesTotal: V4_GATES.length,
        slicesTotal: slicesSummary.length,
        existingBackendSpecFiles: apiTests.count,
        existingWebTestFiles: web.webTestCount,
        v4FlowSpecs: flows.filter(flow => fs.existsSync(path.join(REPO_ROOT, `apps/web/tests/v4/flow-${flow.code.toLowerCase()}.test.js`))).length,
        v4E2eSpecs: e2eSuites.filter(suite => fs.existsSync(path.join(REPO_ROOT, suite.specFile))).length,
      },
      extraMountedNotInV3: extraMountedNotInV3.map(e => `${e.method} ${e.path} (${e.file}:${e.line})`),
    },
    auditFindings,
    scopeDecisions: SCOPE_DECISIONS,
    sddWorkflow: SDD_WORKFLOW_STEPS,
    gates: V4_GATES,
    slices: slicesSummary,
    apis,
    flows,
    flowTestCases: allFlowTestCases,
    e2eSuites,
    e2eTestCases: allE2eTestCases,
    crossCuttingTests: CROSS_CUTTING_TESTS,
    uiRoutes,
    uiCalls: calls,
    legacyWeb,
    requirements,
    sources,
  };

  // Save SSOT JSON
  const manifestPath = path.join(OUT_DIR, 'integration-manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  // Generate Markdown, XLSX, DOCX from manifest
  writeMarkdownPlan(manifest);
  writeWorkbookXlsx(manifest);
  writeWordPlanDocx(manifest);

  console.log('V4 artifacts built successfully at:', OUT_DIR);
  console.log('Summary counts:', JSON.stringify(manifest.meta.counts, null, 2));
}

// ---------------------------------------------------------------------------
// 5. Generate Unified Markdown Master Plan (V4)
// ---------------------------------------------------------------------------
function writeMarkdownPlan(m) {
  const c = m.meta.counts;
  const lines = [];
  lines.push(`# TutorNearMe vNext — Kế hoạch Tích hợp Frontend & Backend Thống nhất + Bộ Kiểm thử V4`);
  lines.push('');
  lines.push(`> **Git Baseline:** \`${m.meta.branch}\` @ \`${m.meta.gitSha}\` · **Single Source of Truth:** [integration-manifest.json](file:///d:/TutuorNearMe/docs/planning/v4/integration-manifest.json) · **Bộ Test Excel V4:** [TutorNearMe_vNext_Testcase_Web_V4.xlsx](file:///d:/TutuorNearMe/docs/planning/v4/TutorNearMe_vNext_Testcase_Web_V4.xlsx) · **Bản Word V4:** [TutorNearMe_vNext_Ke_hoach_Tich_hop_Web_V4.docx](file:///d:/TutuorNearMe/docs/planning/v4/TutorNearMe_vNext_Ke_hoach_Tich_hop_Web_V4.docx)`);
  lines.push('');
  lines.push(`## 1. Mục tiêu tối thượng & Nâng cấp cốt lõi từ V3 → V4`);
  lines.push('');
  lines.push(`Bản **${m.meta.version}** có **${c.apisTotal} dòng API** (${c.apisCoreV1} Web Core), **${c.flowsTotal} luồng**, **${c.e2eSuitesTotal} bộ E2E**, ${c.uiRoutesUnique} tuyến Website và ${c.uiCallsTotal} caller lịch sử. Số ca dưới đây là thiết kế. Hiện có ${c.v4FlowSpecs}/${c.flowsTotal} file luồng V4 và ${c.v4E2eSpecs}/${c.e2eSuitesTotal} file Live E2E V4. Evidence S0, test hiện có và nghiệm thu phát hành được ghi riêng theo SHA, snapshot, clock và profile.`);
  lines.push('');
  lines.push(`| Trục nâng cấp | V3 (Cũ) | V4 (Thống nhất & Thực thi) |`);
  lines.push(`|---|---|---|`);
  lines.push(`| **Nguồn sự thật (SSOT)** | 2 file Word + Excel rời rạc, dễ lệch ngay khi code | 1 manifest \`integration-manifest.json\` sinh tự động cả \`.md\`, \`.docx\`, \`.xlsx\` |`);
  lines.push(`| **Thứ tự triển khai** | Thác nước ngang \`G0 → G1..G5 → G6 → G7\` | **7 Lát cắt dọc (\`S0\`–\`S6\`)**: mỗi lát cắt xong trọn **API + UI + Test API + Test Luồng + E2E thật** |`);
  lines.push(`| **Khóa hợp đồng & Guard** | 252/305 API ghi *"cần đối chiếu"*, 26 API *"cần khóa role"* | Đã quét trực tiếp ${c.mountedControllerFiles} file controller thực tế + Guard pipeline \`AuthAdmission → SupabaseAuth → Csrf → Roles\` |`);
  lines.push(`| **Mẫu số OpenAPI & Route** | Chỉ dấu V3 | ${c.apisCoreInMainOpenApi}/${c.apisCoreV1} Web Core hiện có trong OpenAPI. ${c.uiRoutesUnique} path duy nhất và ${c.appJsxRouteTags} thẻ Route. |`);
  lines.push(`| **Bộ Test API (${c.apiTestsTotal} ca)** | 2,581 ca rập khuôn (rải \`RACE/RETRY\` lên cả \`GET /health\`) | Sát bản chất từng API (\`L1-Supertest\` + \`L2-WebAdapter\` + \`L3-Playwright\` + \`L4-Security\`), gắn với ${c.existingBackendSpecFiles} file spec API & ${c.existingWebTestFiles} file test Web có sẵn |`);
  lines.push(`| **Bộ Test Luồng & E2E** | Baseline V3 | ${c.flowTestsTotal} ca luồng, ${c.e2eTestsTotal} ca E2E, ${c.legacyWebRequired}/${c.legacyWebTotal} ca Legacy áp dụng Website. |`);
  lines.push(`| **Cổng nghiệm thu** | \`C-01..C-12\` | **15 Cổng \`C-01..C-15\`** (thêm \`C-13 OpenAPI↔Web Zero Drift\`, \`C-14 Zero-Demo-Fallback\`, \`C-15 DF-01..06 & LGC-06\`) |`);
  lines.push('');
  lines.push(`---`);
  lines.push('');
  lines.push(`## 2. Kết quả đối chiếu trực tiếp với Codebase (${m.meta.gitSha})`);
  lines.push('');
  lines.push(`| Hạng mục | Khai báo V3 | Thực tế repo \`d:\\TutuorNearMe\` | Hành động chốt trong V4 |`);
  lines.push(`|---|---|---|---|`);
  for (const f of m.auditFindings) {
    lines.push(`| **${f.area}** (\`${f.id}\`) | ${f.v3Claim} | ${f.repoActual} | ${f.resolution} |`);
  }
  lines.push('');
  lines.push(`---`);
  lines.push('');
  lines.push(`## 3. Kiến trúc "Lớp keo kết dính FE–BE" (Bắt buộc cho hệ thống thông suốt)`);
  lines.push('');
  lines.push(`1. **Contract Sync (C-02/C-13).** ${c.apisCoreInMainOpenApi}/${c.apisCoreV1} Web Core hiện có trong OpenAPI. Giữ export tự động và so method/path khi source đổi; gate này kiểm lớp API hiện hành, cần bổ sung trace trình duyệt theo lát.`);
  lines.push(`2. **Caller và UI.** 48 dòng có cờ thuộc snapshot V3. Đối chiếu từng CTA với caller hiện hành và route backend, bao gồm tab trường ở /admin/subjects. Giữ biên Chat V2 và thông báo lỗi Admin.`);
  lines.push(`3. **Phiên Auth V5, CSRF & Context Pinning (C-07):** Mọi request đi qua [client.js](file:///d:/TutuorNearMe/apps/web/src/api/client.js) đều ghim \`X-Account-Id\` / \`X-Account-Context\`, quay vòng CSRF qua \`/api/auth/csrf/session\`, khóa single-flight \`refreshSession\`, và vô hiệu hóa tab cũ qua sự kiện \`tnm:context-stale\`.`);
  lines.push(`4. **Cổng Zero-Demo-Fallback (C-14):** Khi \`VITE_DATA_MODE=API\` ([mode.js](file:///d:/TutuorNearMe/apps/web/src/api/mode.js)), mọi lỗi mạng/401/403/404/500 tuyệt đối không rơi về \`canonicalDemoData\` hay \`DemoDomainContext\`. Khôi phục đủ spec cho [playwright.api.config.js](file:///d:/TutuorNearMe/apps/web/playwright.api.config.js).`);
  lines.push(`5. **Đồng bộ liên màn hình & UI Hygiene (C-15):** Mọi mutation lớp/buổi học/ví/kháng cáo tự invalidate đồng bộ qua \`Lớp của tôi ↔ Chi tiết lớp ↔ Thời khóa biểu ↔ Ví ↔ NotificationBell\` đạt 100% \`DF-01..DF-06\`, đồng thời giữ pass \`LGC-06\` ([legal-compliance-ui.test.js](file:///d:/TutuorNearMe/apps/web/tests/legal-compliance-ui.test.js)).`);
  lines.push('');
  lines.push(`---`);
  lines.push('');
  lines.push(`## 4. Lộ trình 7 Lát cắt dọc (Vertical E2E Slices S0–S6)`);
  lines.push('');
  lines.push('```mermaid');
  lines.push('flowchart LR');
  lines.push('  S0["S0: OpenAPI, Harness, Zero-Demo & Defer Guard"] --> S1["S1: Auth V5, Policy, Multi-Role & SSE (E01-E02)"]');
  lines.push('  S1 --> S2["S2: Public, Search, Offering, Class & Request (E03-E04)"]');
  lines.push('  S2 --> S3["S3: Timetable, 4-Step Attendance, Homework & Rank (E05)"]');
  lines.push('  S3 --> S4["S4: Wallet, Ledger, Escrow, PayOS Sandbox & Rewards (E07)"]');
  lines.push('  S3 --> S5["S5: Absence, Termination & 24h Dispute/Appeals (E06-E07)"]');
  lines.push('  S4 --> S5');
  lines.push('  S4 --> S6["S6: Admin Blind 15m, SuperAdmin, File T1-T5, WebQA & Release (E08-E12)"]');
  lines.push('  S5 --> S6');
  lines.push('```');
  lines.push('');
  lines.push(`| Slice | Tên lát cắt | Số API (Core V1) | Luồng | Bộ E2E | Test V4 (API/Luồng/E2E/CC + Legacy) | Tiêu chí đóng lát cắt |`);
  lines.push(`|---|---|---|---|---|---|---|`);
  for (const s of m.slices) {
    lines.push(`| **${s.id}** | ${s.name} | ${s.apiCount} (${s.coreApiCount}) | ${s.flows.join(', ')} | ${s.e2e.join(', ')} | **${s.totalTests}** (${s.apiTestCount}/${s.flowTestCount}/${s.e2eTestCount}/${s.crossCuttingCount}) + ${s.legacyWebCount} Legacy | ${s.exitCriteria} |`);
  }
  lines.push('');
  lines.push(`---`);
  lines.push('');
  lines.push(`## 5. Kiến trúc Kim tự tháp Kiểm thử 4 tầng & Hạ tầng thực thi`);
  lines.push('');
  lines.push(`* **Tầng 1 — \`L1-Supertest\` (${m.meta.counts.apisTotal} API · Vitest + Supertest):** Kiểm schema OpenAPI, RBAC, Ownership \`:id\`, Validation \`400\`, Concurrency \`409\`/Idempotency, Ledger invariant và FilePolicy. Ánh xạ trực tiếp vào ${c.existingBackendSpecFiles} file spec hiện có ở \`apps/api\`.`);
  lines.push(`* **Tầng 2 — \`L2-WebAdapter\` (Node test & Component integration):** Kiểm hàm gọi tường minh trong \`apps/web/src/api/\`, mapping mã lỗi \`financialError()\`, không fallback Demo ở \`VITE_DATA_MODE=API\`, \`LGC-06\`.`);
  lines.push(`* **Tầng 3 — \`L3-Playwright\` (33 Luồng · ${c.flowTestsTotal} ca + 12 Bộ E2E · ${c.e2eTestsTotal} ca):** Chạy trình duyệt thật nối Backend thật (\`npm run test:e2e:api\`), kiểm cross-screen sync \`DF-01..06\`, multi-tab switch role, SSE reconnect, reload F5.`);
  lines.push(`* **Tầng 4 — L4-Security & Release.** Kiểm profile provider/scanner, ${c.legacyWebRequired} ca Legacy áp dụng Website, ledger từng journal và rollback.`);
  lines.push('');
  lines.push(`**Yêu cầu hạ tầng kiểm thử bắt buộc dựng ở Slice S0:**`);
  lines.push(`1. **DB Seed & Reset Deterministic:** Snapshot PostgreSQL cô lập có đủ 5 role sạch + cặp đa vai trò cùng UID + dữ liệu boundary, reset < 10 giây giữa các bộ E2E.`);
  lines.push(`2. **Clock Control Harness:** Điều khiển thời gian cho TTL capture 5 phút, checkout sau giờ kết thúc, lease blind review 15 phút, cửa sổ tranh chấp 24h và chu kỳ 4 tuần.`);
  lines.push(`3. **Sandbox Provider Test Kit:** PayOS HMAC webhook simulator, Google/Facebook OAuth mock, HERE distance fixture, Mailpit/OTP stub, File scanner EICAR fixture (tách rõ bằng chứng test vs production per \`AGENTS.md\`).`);
  lines.push('');
  lines.push(`---`);
  lines.push('');
  lines.push(`## 6. Chuẩn Điều kiện Nghiệm thu 3 Cấp`);
  lines.push('');
  lines.push(`* **Cấp 1 — Nghiệm thu từng API (Definition of Done per API):**`);
  lines.push(`  Đạt hợp đồng theo method/path, role/guard, DTO/status/media, dữ liệu trước/sau và tất cả ca áp dụng. Với endpoint có CTA, đính kèm request/response và trạng thái UI. Với bước backend hoặc route ranh giới, dùng bằng chứng của luồng hoặc ca 0-call tương ứng.`);
  lines.push(`* **Cấp 2 — Nghiệm thu từng Luồng (Definition of Done per Flow):**`);
  lines.push('Đạt tất cả ca nền và ca biên trong Test Luồng V4. Lấy kết quả API phụ thuộc từ lát được giao, giữ run ID và kiểm API thật trong các bước xuyên tầng.');
  lines.push(`* **Cấp 3 — Nghiệm thu Hệ thống & Phát hành (15 Cổng \`C-01..C-15\`):**`);
  lines.push('');
  lines.push(`| Mã cổng | Góc kiểm | Slice | Điều kiện ĐÓNG bắt buộc |`);
  lines.push(`|---|---|---|---|`);
  for (const g of m.gates) {
    lines.push(`| **${g.id}** | ${g.angle} | ${g.slice} | ${g.criteria} |`);
  }
  lines.push('');
  lines.push(`---`);
  lines.push('');
  lines.push(`## 7. Danh mục 33 Luồng nghiệp vụ & Tiêu chí nghiệm thu từng Luồng`);
  lines.push('');
  lines.push(`| Luồng | Slice | Tên luồng nghiệp vụ | Số API (Core) | Ca Luồng | Bộ E2E | Điều kiện nghiệm thu Luồng |`);
  lines.push(`|---|---|---|---|---|---|---|`);
  for (const fl of m.flows) {
    lines.push(`| **${fl.code}** | ${fl.slice} | ${fl.name} | ${fl.apiCount} (${fl.webCoreCount}) | ${fl.testCaseIds.join(', ')} | ${fl.e2eSuites} | ${fl.flowAcceptanceCriteria} |`);
  }
  lines.push('');
  lines.push(`---`);
  lines.push('');
  lines.push(`## 8. Hàng rào an toàn bắt buộc theo [AGENTS.md](file:///d:/TutuorNearMe/AGENTS.md)`);
  lines.push('');
  lines.push(`* **Không đụng Production DB / Migration Prod / Cổng tiền thật:** Toàn bộ tích hợp & E2E chạy trên DB test cô lập và PayOS sandbox HMAC simulator.`);
  lines.push(`* **Ranh giới KYC / CCCD / NFC / Face:** ${c.apisOutOfWebNativeKyc} API khởi tạo/nội bộ/native thuộc \`OUT_OF_WEB_NATIVE_KYC\`. Web chỉ đọc \`status\` và kiểm Admin Blind Review bằng fixture.`);
  lines.push(`* **Bảo toàn công việc chưa commit & tính năng nền tảng:** Không xóa tính năng đã có trong 54/68 tuyến Web, không làm giả test PASS, giữ nguyên mọi test \`DF-01..DF-06\` và \`LGC-06\`.`);
  lines.push('');
  lines.push('## 9. Phạm vi đã chốt ngày 06/12/2026', '');
  for (const [topic, decision, cases] of m.scopeDecisions) lines.push(`- **${topic}.** ${decision} Ca liên quan: ${cases}.`);
  lines.push('');
  lines.push(`## 10. Bộ Kiểm thử Xuyên tầng Phi chức năng & Bảo mật (Cross-Cutting: ${c.crossCuttingTotal} ca)`, '');
  lines.push(`| Mã ca | Nhóm | Slice | Tầng | Mục tiêu kiểm | Tiêu chí ĐẠT | File đích |`);
  lines.push(`|---|---|---|---|---|---|---|`);
  for (const cc of m.crossCuttingTests) {
    lines.push(`| **${cc.id}** | ${cc.group} | ${cc.slice} | \`${cc.tier}\` | ${cc.target} | ${cc.expect} | \`${cc.testFile}\` |`);
  }
  lines.push('');
  lines.push(`## 11. Quy trình thực thi Spec-Driven / Test-First 3 Pha (Khóa Đề → Làm Bài → Chấm Bài)`, '');
  lines.push(`> *Bắt buộc tách biệt **Người ra đề** và **Người làm bài** khi giao việc cho AI Agents. Mọi bộ test được duyệt theo từng Slice (\`docs/planning/v4/sdd-gates/\`, \`apps/api/test/v4/\`, \`apps/web/tests/v4/\`, \`apps/web/tests/e2e/live-v4-*.spec.js\`) được khóa SHA-256 trong [sdd-gates.lock.json](file:///d:/TutuorNearMe/docs/planning/v4/sdd-gates/sdd-gates.lock.json) và kiểm chứng bởi [verify-sdd-lock.mjs](file:///d:/TutuorNearMe/docs/planning/v4/sdd-gates/verify-sdd-lock.mjs).*`, '');
  lines.push(`| Pha | Vai trò phụ trách | Quy tắc bất biến | Cổng kiểm chứng |`);
  lines.push(`|---|---|---|---|`);
  for (const st of m.sddWorkflow) {
    lines.push(`| **${st.phase}** | ${st.owner} | ${st.rule} | ${st.gateCheck} |`);
  }
  lines.push('');
  lines.push('## 12. Bằng chứng bàn giao theo lát', '');
  lines.push('Mỗi ca cần ID, fixture/clock/profile, oracle trước/sau, lệnh, run ID và artifact/SHA. Một yêu cầu đạt khi từng nhánh áp dụng được chạy. Mục chưa chốt giữ OPEN; phần bị chặn giữ BLOCKED.', '');
  lines.push('- S3 dùng API-093/256/257 trước ATT/DONE. S6 chạy lại trong ma trận FilePolicy. TERM/S5 dùng lại API gia hạn thuộc REQUEST qua consent/fund/BIND mới.');
  lines.push('- Pha 1 xác nhận response Status/Media/DTO và ca role × ownership × state áp dụng từng endpoint. Ghi bằng chứng và người duyệt nếu chọn N/A; khóa SHA-256 file thực thi. Thay đổi nghiệp vụ cần đối chiếu nguồn và duyệt lại baseline.');
  lines.push('- Pha 3 gom kết quả trên cùng build, ghi riêng static, fixture/mock và Live Staging. Kiểm Playwright --list, log/trace và ledger oracle trước khi ký.', '');
  for (const s of m.slices) {
    const cases = m.e2eTestCases.filter(tc => tc.slice === s.id).map(tc => tc.testId).join(', ');
    lines.push(`- **${s.id}** — ${s.entryCriteria} Ca E2E đóng ở lát này: ${cases || 'chỉ chạy readiness TE-E12-01'}.`);
  }
  lines.push('', `Chi tiết ${c.apisTotal} API và ca nghiệm thu trong [Workbook](TutorNearMe_vNext_Testcase_Web_V4.xlsx) và [manifest](integration-manifest.json).`);

  fs.writeFileSync(path.join(OUT_DIR, 'TutorNearMe_vNext_Ke_hoach_Tich_hop_Web_V4.md'), lines.join('\n'), 'utf8');
}

// ---------------------------------------------------------------------------
// 6. Generate Excel Workbook (V4)
// ---------------------------------------------------------------------------
function writeWorkbookXlsx(m) {
  const c = m.meta.counts;
  const apiSheetName = 'Danh mục & Việc API';
  const apiTestCases = m.apis.flatMap(a => a.testCases);
  const apiLastRow = 4 + m.apis.length;
  const testApiLastRow = 4 + apiTestCases.length;
  const flowLastRow = 4 + m.flows.length;
  const testFlowLastRow = 4 + m.flowTestCases.length;
  const e2eLastRow = 4 + m.e2eSuites.length;
  const testE2eLastRow = 4 + m.e2eTestCases.length;
  const uiLastRow = 4 + m.uiRoutes.length;
  const callLastRow = 4 + m.uiCalls.length;
  const legacyLastRow = 4 + m.legacyWeb.length;
  const gateLastRow = 4 + m.gates.length;
  const crossLastRow = 4 + m.crossCuttingTests.length;

  const sheets = [
    {
      name: 'Tổng quan V4',
      title: 'TUTORNEARME vNEXT — BẢNG ĐIỀU KHIỂN TÍCH HỢP FE–BE & KIỂM THỬ V4',
      subtitle: `Baseline: ${m.meta.branch} @ ${m.meta.gitSha} | Công thức tự động cập nhật khi QA điền ĐẠT / LỖI ở các tab chi tiết.`,
      headers: ['Hạng mục theo dõi', 'Tổng mục tiêu', 'Đã ĐẠT (tự đếm)', 'Chưa xong / Lỗi', 'Ý nghĩa & Ràng buộc nghiệm thu'],
      widths: [36, 16, 18, 18, 72],
      autoFilter: false,
      rows: [
        ['Cổng nghiệm thu hệ thống (C-01..C-15)', { formula: `COUNTA('Cổng nghiệm thu (C01-C15)'!A5:A${gateLastRow})`, cached: c.gatesTotal }, { formula: `COUNTIF('Cổng nghiệm thu (C01-C15)'!E5:E${gateLastRow},"ĐẠT")`, cached: 0 }, { formula: `B5-C5`, cached: c.gatesTotal }, 'Phải ĐẠT 15/15 trước khi ký phát hành (gồm C-13 OpenAPI, C-14 Zero-Demo, C-15 DF/LGC-06).'],
        ['Tổng API trong danh mục (V3→V4)', { formula: `COUNTA('${apiSheetName}'!A5:A${apiLastRow})`, cached: c.apisTotal }, { formula: `COUNTIF('${apiSheetName}'!S5:S${apiLastRow},"ĐẠT")`, cached: 0 }, { formula: `B6-C6`, cached: c.apisTotal }, `${c.apisCoreV1} WEB_CORE_V1 + ${c.apisBackendInternalProvider} Provider + ${c.apisDeferredV2} Defer V2 + ${c.apisRetired410} Retired 410 + ${c.apisOutOfWebNativeKyc} Native KYC + ${c.apisNonMounted} Non-mounted.`],
        ['API WEB_CORE_V1 phải nối Web', { formula: `COUNTIF('${apiSheetName}'!G5:G${apiLastRow},"WEB_CORE_V1")`, cached: c.apisCoreV1 }, { formula: `COUNTIFS('${apiSheetName}'!G5:G${apiLastRow},"WEB_CORE_V1",'${apiSheetName}'!S5:S${apiLastRow},"ĐẠT")`, cached: 0 }, { formula: `B7-C7`, cached: c.apisCoreV1 }, `Hiện có ${c.apisCoreInMainOpenApi} trong openapi.json chính và ${c.apisCoreMissingMainOpenApi} cần export gộp ở Slice S0.`],
        ['Bộ Test API V4 (tổng số ca thiết kế)', { formula: `COUNTA('Test API V4'!A5:A${testApiLastRow})`, cached: c.apiTestsTotal }, { formula: `COUNTIF('Test API V4'!M5:M${testApiLastRow},"ĐẠT")`, cached: 0 }, { formula: `B8-C8`, cached: c.apiTestsTotal }, `Design Manifest: ${c.apiTestsTotal} ca sát HTTP/DTO/RBAC/Concurrency; file hiện có chỉ là gợi ý truy vết. Viết fixture và oracle cụ thể, khóa ca thực thi ở Pha 1 từng lát.`],
        ['Luồng nghiệp vụ (33 Luồng)', { formula: `COUNTA('Luồng nghiệp vụ (33)'!A5:A${flowLastRow})`, cached: c.flowsTotal }, { formula: `COUNTIF('Luồng nghiệp vụ (33)'!L5:L${flowLastRow},"ĐẠT")`, cached: 0 }, { formula: `B9-C9`, cached: c.flowsTotal }, 'Mỗi luồng đều có điều kiện nghiệm thu định lượng + 4 ca test chuyên biệt.'],
        ['Bộ Test Luồng V4', { formula: `COUNTA('Test Luồng V4'!A5:A${testFlowLastRow})`, cached: c.flowTestsTotal }, { formula: `COUNTIF('Test Luồng V4'!K5:K${testFlowLastRow},"ĐẠT")`, cached: 0 }, { formula: 'B10-C10', cached: c.flowTestsTotal }, `${c.v4FlowSpecs}/${c.flowsTotal} file V4 có trên đĩa. Bốn ca nền mỗi luồng và các ca biên bắt buộc.`],
        ['Bộ E2E trình duyệt thật (12 Bộ)', { formula: `COUNTA('Bộ E2E (12)'!A5:A${e2eLastRow})`, cached: c.e2eSuitesTotal }, { formula: `COUNTIF('Bộ E2E (12)'!I5:I${e2eLastRow},"ĐẠT")`, cached: 0 }, { formula: `B11-C11`, cached: c.e2eSuitesTotal }, 'Chạy Playwright Live FE+BE (test:e2e:api) ở VITE_DATA_MODE=API; S4 đóng E07-01,02,04 & S5 đóng E07-03 + full E07.'],
        ['Ca Test E2E V4 (4 ca tách biệt/bộ)', { formula: `COUNTA('Test E2E V4'!A5:A${testE2eLastRow})`, cached: c.e2eTestsTotal }, { formula: `COUNTIF('Test E2E V4'!J5:J${testE2eLastRow},"ĐẠT")`, cached: 0 }, { formula: `B12-C12`, cached: c.e2eTestsTotal }, 'Design Manifest: 48 ca không trùng lặp (0/12 file live-v4-e*.spec.js trên đĩa — viết & khóa ở Pha 1 từng Slice).'],
        ['Tuyến Website duy nhất (App.jsx)', { formula: `COUNTA('Tuyến UI Web (68)'!A5:A${uiLastRow})`, cached: c.uiRoutesUnique }, { formula: `COUNTIF('Tuyến UI Web (68)'!L5:L${uiLastRow},"ĐẠT")`, cached: 0 }, { formula: `B13-C13`, cached: c.uiRoutesUnique }, `68 unique paths tương ứng ${c.appJsxRouteTags} thẻ <Route> (gồm 12 bản sao cô lập super_admin) và 54-route baseline.`],
        ['Caller V3 từng gắn cờ', { formula: `COUNTIF('Lời gọi UI & Refactor'!I5:I${callLastRow},"CẦN REFACTOR")`, cached: c.uiCallsNeedRefactor }, 0, 'Theo dõi ở C-05/C-13', 'Chỉ báo lịch sử. Xem gate S0 và network trace mỗi lát để xác nhận caller hiện hành.'],
        ['Hồi quy Legacy áp dụng Website', { formula: `COUNTA('Legacy Web (291)'!A5:A${legacyLastRow})-COUNTIF('Legacy Web (291)'!M5:M${legacyLastRow},"NGOÀI PHẠM VI WEB")`, cached: c.legacyWebRequired }, { formula: `COUNTIF('Legacy Web (291)'!M5:M${legacyLastRow},"ĐẠT")`, cached: 0 }, { formula: 'B15-C15', cached: c.legacyWebRequired }, 'Giữ TUT-22 trong danh mục lịch sử để truy vết, loại khỏi mẫu số Web.'],
        ['Bộ Cross-Cutting (429 / Sec / A11y)', { formula: `COUNTA('Cross-Cutting & SDD'!A5:A${crossLastRow})`, cached: c.crossCuttingTotal }, { formula: `COUNTIF('Cross-Cutting & SDD'!J5:J${crossLastRow},"ĐẠT")`, cached: 0 }, { formula: `B16-C16`, cached: c.crossCuttingTotal }, '5 ca Rate Limit 429 + 6 ca Security (XSS/OpenRedirect/CSRF/Anti-Leak) + 5 ca A11y/Keyboard/Theme.'],
      ],
    },
    {
      name: 'Quyết định V4',
      title: 'PHẠM VI ĐÃ CHỐT NGÀY 06/12/2026',
      subtitle: 'Quyết định về phạm vi. Trạng thái chạy test được ghi trong các sheet testcase.',
      headers: ['Nghiệp vụ', 'Phạm vi đã chốt', 'Ca và yêu cầu liên quan'],
      widths: [28, 82, 66],
      rows: m.scopeDecisions,
    },
    {
      name: 'Cổng nghiệm thu (C01-C15)',
      title: '15 CỔNG NGHIỆM THU PHÁT HÀNH V4 (C-01..C-15)',
      subtitle: 'Tất cả 15 cổng phải đạt ĐẠT và có bằng chứng Git SHA / log trước khi chốt hệ thống thông suốt.',
      headers: ['Mã cổng', 'Góc kiểm tra', 'Slice', 'Tiêu chí nghiệm thu bắt buộc', 'Trạng thái', 'Reviewer & Bằng chứng'],
      widths: [12, 26, 10, 82, 16, 36],
      rows: m.gates.map(g => [g.id, g.angle, g.slice, g.criteria, { value: 'CẦN CHỐT', style: 6 }, '']),
    },
    {
      name: 'Lộ trình Slice (S0-S6)',
      title: 'LỘ TRÌNH 7 LÁT CẮT DỌC (VERTICAL E2E SLICES S0–S6)',
      subtitle: 'Mỗi lát cắt hoàn thành khép kín API + Kết nối UI + Test API + Test Luồng + E2E thật trước khi sang lát cắt tiếp theo.',
      headers: ['Slice', 'Tên lát cắt dọc', 'Wave V3 cũ', 'Các Luồng', 'Bộ E2E', 'Tổng API (Core V1)', 'Số Route Web', 'Số Test (API/Luồng/E2E/CC + Legacy)', 'Điều kiện VÀO', 'Điều kiện ĐÓNG Lát cắt (DoD)', 'Trọng tâm hạ tầng', 'Trạng thái'],
      widths: [8, 34, 12, 26, 16, 16, 12, 24, 40, 60, 36, 14],
      rows: m.slices.map(s => [
        s.id, s.name, s.legacyGates.join(', '), s.flows.join(', '), s.e2e.join(', '),
        `${s.apiCount} (${s.coreApiCount})`, s.routeCount,
        `${s.apiTestCount} / ${s.flowTestCount} / ${s.e2eTestCount} / ${s.crossCuttingCount} (= ${s.totalTests}) + ${s.legacyWebCount} Legacy`,
        s.entryCriteria, s.exitCriteria, s.infraFocus, { value: 'CHƯA BẮT ĐẦU', style: 6 },
      ]),
    },
    {
      name: 'Đối chiếu Codebase',
      title: 'BÁO CÁO ĐỐI CHIẾU KẾ HOẠCH V3 VỚI CODEBASE THỰC TẾ',
      subtitle: `Quét trực tiếp từ d:\\TutuorNearMe (nhánh ${m.meta.branch} @ ${m.meta.gitSha}).`,
      headers: ['Mã', 'Hạng mục kiểm tra', 'Khai báo trong V3', 'Thực tế trong Codebase', 'Lỗ hổng phát hiện', 'Giải pháp đã khóa trong V4'],
      widths: [10, 24, 34, 48, 42, 48],
      rows: m.auditFindings.map(f => [f.id, f.area, f.v3Claim, f.repoActual, f.gap, f.resolution]),
    },
    {
      name: apiSheetName,
      title: `DANH MỤC & ĐẦU VIỆC ${c.apisTotal} API (GUARD/ROLE & TIÊU CHÍ NGHIỆM THU V4)`,
      subtitle: `Hợp nhất sheet API và Việc API của V3, đối chiếu trực tiếp ${c.mountedControllerFiles} file controller trong apps/api/src và OpenAPI.`,
      headers: ['Mã API', 'Slice', 'Gate V3', 'Luồng', 'Method', 'API Path', 'Phạm vi V4 (ScopeClass)', 'Mount thực tế', 'Có ở openapi.json?', 'Controller & dòng thực tế', 'Role thực tế (đã khóa)', 'Guard pipeline thực tế', 'DTO / Tham số thực tế', 'Điểm vào Web dự kiến', 'File caller Web / refactor', 'File test API có sẵn', 'Số ca Test V4', 'Điều kiện Nghiệm thu Cấp API (DoD)', 'Trạng thái', 'Bằng chứng SHA'],
      widths: [11, 8, 9, 11, 10, 38, 24, 14, 15, 38, 26, 44, 34, 28, 32, 30, 12, 58, 14, 22],
      rows: m.apis.map(a => [
        a.id, a.slice, a.v3Gate, a.flow, a.method, a.path, a.scopeClass,
        a.mountedInCodebase ? 'CÓ' : 'KHÔNG',
        a.inMainOpenApi ? 'CÓ' : (a.inAnyOpenApi ? 'SPEC TÁCH RIÊNG' : 'CHƯA CÓ'),
        a.controllerActual, a.resolvedRole, a.guardShort, a.dtoActual,
        a.webEntryHint, a.callerHint,
        a.existingApiTests.join(', ') || '(tạo mới theo Slice)',
        a.v4TestCount, a.acceptanceCriteria, { value: 'CHƯA ĐẠT', style: 6 }, '',
      ]),
    },
    {
      name: 'Test API V4',
      title: 'BỘ TEST CASE CẤP API V4 (HTTP / DTO / QUYỀN / DỮ LIỆU / UI)',
      subtitle: `Tổng ${c.apiTestsTotal} ca theo hợp đồng của ${c.apisTotal} API.`,
      headers: ['Test ID', 'Mã API', 'Slice', 'Luồng', 'Tầng test', 'Loại kiểm thử', 'Method & Path', 'Tiền điều kiện & Actor', 'Đầu vào / DTO', 'Các bước thực thi', 'Tiêu chí ĐẠT (HTTP / DB / UI)', 'File test đích / hiện có', 'Trạng thái', 'SHA & Ghi chú lỗi'],
      widths: [16, 11, 8, 11, 15, 24, 34, 36, 32, 46, 52, 34, 14, 24],
      rows: apiTestCases.map(t => [
        t.testId, t.apiId, t.slice, t.flow, t.tier, t.kind, t.methodPath,
        t.precondition, t.input, t.steps, t.expect, t.testFile, { value: t.status, style: 6 }, t.evidence,
      ]),
    },
    {
      name: 'Luồng nghiệp vụ (33)',
      title: '33 LUỒNG NGHIỆP VỤ & ĐIỀU KIỆN NGHIỆM THU CẤP LUỒNG',
      subtitle: 'Mỗi luồng gắn trực tiếp vào Vertical Slice S0–S6, danh sách API phụ thuộc, ca nền/ca biên và bộ E2E.',
      headers: ['Mã Luồng', 'Slice', 'Gate V3', 'Tên luồng nghiệp vụ', 'Actor chính', 'Màn hình / Điểm vào Web', 'Số API (Core)', 'Danh sách Mã API', 'Trình tự nghiệp vụ chuẩn', 'Bộ E2E liên kết', 'Điều kiện Nghiệm thu Luồng (DoD)', 'Trạng thái'],
      widths: [12, 8, 9, 34, 24, 34, 14, 42, 48, 16, 56, 14],
      rows: m.flows.map(f => [
        f.code, f.slice, f.v3Gate, f.name, f.actors, f.entryPoints,
        `${f.apiCount} (${f.webCoreCount})`, f.apiIds.join(' '), f.sequence, f.e2eSuites,
        f.flowAcceptanceCriteria, { value: f.status, style: 6 },
      ]),
    },
    {
      name: 'Test Luồng V4',
      title: 'BỘ TEST CASE CẤP LUỒNG V4 (CA NỀN VÀ CA BIÊN NGHIỆP VỤ)',
      subtitle: 'Mỗi luồng trong 33 luồng có đủ 4 biến thể riêng biệt: Đường chuẩn xuyên tầng, Quyền/Lỗi đặc thù, Race/Retry, Đồng bộ/Zero-Demo/LGC-06.',
      headers: ['Mã Ca Luồng', 'Luồng', 'Slice', 'Biến thể kiểm thử', 'Actor', 'Chuỗi API liên quan', 'Điều kiện / Seed dữ liệu', 'Các bước thực thi', 'Kỳ vọng ĐẠT (DB + State + UI)', 'File test đích', 'Trạng thái', 'SHA & Bằng chứng'],
      widths: [16, 11, 8, 28, 22, 34, 36, 50, 52, 32, 14, 24],
      rows: m.flowTestCases.map(tc => [
        tc.testId, tc.flow, tc.slice, tc.kind, tc.actors, tc.apiChain,
        tc.precondition, tc.steps, tc.expect, tc.testFile, { value: tc.status, style: 6 }, '',
      ]),
    },
    {
      name: 'Bộ E2E (12)',
      title: '12 BỘ KIỂM THỬ END-TO-END TRÌNH DUYỆT THẬT (PLAYWRIGHT LIVE FE+BE)',
      subtitle: 'Mỗi bộ tương ứng một file Playwright spec trong apps/web/tests/e2e/live-v4-e*.spec.js chạy ở VITE_DATA_MODE=API.',
      headers: ['Mã Bộ', 'Slice', 'Hành trình End-to-End', 'Các Luồng gộp', 'Actor tham gia', 'File Playwright đích', 'Mã ca E2E (4 ca/bộ)', 'Điều kiện Nghiệm thu Bộ E2E', 'Trạng thái'],
      widths: [10, 8, 42, 34, 26, 36, 32, 54, 14],
      rows: m.e2eSuites.map(s => [
        s.code, s.slice, s.title, s.flows, s.actors, s.specFile, s.caseIds, s.acceptanceCriteria, { value: s.status, style: 6 },
      ]),
    },
    {
      name: 'Test E2E V4',
      title: '48 CA TEST E2E V4 (KHÔNG TRÙNG LẶP — CHẠY TRÌNH DUYỆT THẬT + BACKEND THẬT)',
      subtitle: 'Khắc phục triệt để lỗi trùng ca trong V3 (như E01); kiểm đủ 4 góc cho mỗi bộ E01..E12.',
      headers: ['Mã Ca E2E', 'Bộ E2E', 'Slice', 'Các Luồng', 'Biến thể kịch bản (độc lập)', 'Actor', 'Thiết lập Seed / Clock / Sandbox', 'Thao tác trình duyệt thật', 'Tiêu chí ĐẠT trên Browser & DB', 'Trạng thái', 'File spec đích', 'SHA & Video/Trace'],
      widths: [15, 10, 8, 28, 30, 22, 36, 50, 52, 14, 32, 22],
      rows: m.e2eTestCases.map(tc => [
        tc.testId, tc.suiteCode, tc.slice, tc.flows, tc.variant, tc.actors,
        tc.setup, tc.steps, tc.expect, { value: tc.status, style: 6 }, tc.specFile, '',
      ]),
    },
    {
      name: 'Tuyến UI Web (68)',
      title: '68 TUYẾN WEBSITE DUY NHẤT (ĐỐI CHIẾU 80 <Route> TRONG App.jsx)',
      subtitle: 'Mọi route Web đều gắn Slice, API phụ thuộc, điều kiện RBAC, Zero-Demo-Fallback và LGC-06.',
      headers: ['Mã UI', 'Route Path', 'Slice', 'Luồng', 'Vai trò được phép', 'Có ở App.jsx?', 'Phân loại Route', 'Hành vi & Thao tác kiểm', 'API liên quan', 'Ca Luồng & E2E', 'Điều kiện Nghiệm thu Route', 'Trạng thái'],
      widths: [11, 26, 8, 11, 20, 14, 28, 42, 32, 22, 48, 14],
      rows: m.uiRoutes.map(u => [
        u.id, u.route, u.slice, u.flow, u.role, u.inAppJsx ? 'CÓ' : 'CHƯA THẤY',
        u.routeKind, u.steps, u.candidateApis, `${u.flowTests} | ${u.e2eSuites}`, u.acceptanceCriteria, { value: u.status, style: 6 },
      ]),
    },
    {
      name: 'Lời gọi UI & Refactor',
      title: '173 CALLER WEBSITE TỪ SNAPSHOT V3',
      subtitle: 'Lịch sử đối chiếu. C-05/C-13 và network trace từng lát kiểm caller hiện hành.',
      headers: ['Mã Call', 'Path chuẩn hóa', 'Method', 'Biểu thức gốc trong source', 'File nguồn Web', 'Vị trí dòng', 'Luồng', 'API ứng viên', 'Phân loại xử lý V4', 'Hướng dẫn Refactor & Khóa Contract', 'Trạng thái Refactor'],
      widths: [12, 28, 14, 34, 36, 20, 11, 24, 18, 56, 18],
      rows: m.uiCalls.map(cl => [
        cl.id, cl.normPath, cl.method, cl.rawExpr, cl.file, cl.snapshotLine, cl.flow,
        cl.candidateApis, cl.needsRefactor ? 'CẦN REFACTOR' : 'ĐÃ KHỚP TĨNH',
        cl.refactorTarget, cl.needsRefactor ? { value: 'CHƯA XONG', style: 6 } : { value: 'GIỮ NGUYÊN', style: 7 },
      ]),
    },
    {
      name: 'Legacy Web (291)',
      title: '291 CA HỒI QUY LEGACY WEB (ĐÃ PHÂN BỔ VỀ TỪNG SLICE S0–S6)',
      subtitle: 'Toàn bộ 291 ca được ánh xạ về đúng Slice S0–S6 theo nghiệp vụ để kiểm hồi quy liên tục (TUT-22 giữ NGOÀI PHẠM VI WEB).',
      headers: ['Mã Ca Cũ', 'Slice V4', 'Luồng', 'Nhiệm vụ V3', 'Loại', 'Ưu tiên', 'Role', 'Tình huống', 'Điều kiện', 'Các bước', 'Kỳ vọng', 'Dòng gốc & Nguồn', 'Trạng thái'],
      widths: [14, 10, 11, 14, 14, 10, 14, 30, 34, 44, 44, 30, 18],
      rows: m.legacyWeb.map(l => [
        l.id, l.slice, l.flow, l.v3Task, l.kind, l.priority, l.role,
        l.title, l.condition, l.steps, l.expect, `${l.origRow} | ${l.source}`, { value: l.status, style: 6 },
      ]),
    },
    {
      name: 'Nguồn & Yêu cầu',
      title: '13 NGUỒN ĐẶC TẢ & 162 YÊU CẦU TRUY VẾT',
      subtitle: 'Ghi nhận revision nguồn Google Docs & ánh xạ vào 162 yêu cầu nghiệp vụ của V3.',
      headers: ['Loại / Mã', 'Mục / Tên nguồn', 'Vai trò / Công việc', 'Nội dung yêu cầu hoặc URL', 'Ca / API / Revision', 'Locator / Ghi chú', 'Luồng liên quan', 'Trạng thái'],
      widths: [14, 32, 24, 52, 32, 34, 24, 20],
      rows: [
        ...m.sources.map(s => [`NGUỒN:${s.code}`, s.name, s.role, s.url, s.revisionOrSha, `${s.updatedAt} | ${s.rule}`, 'Tất cả', { value: 'ĐÃ GHIM', style: 7 }]),
        ...m.requirements.map(q => [q.id, q.sourceSection, q.v3Task, q.summary, q.relatedCasesOrApis, q.locator, q.flows, { value: q.status, style: 6 }]),
      ],
    },
    {
      name: 'Cross-Cutting & SDD',
      title: '16 CA KIỂM THỬ XUYÊN TẦNG (429 THROTTLE · SECURITY · A11Y) & QUY TRÌNH SDD',
      subtitle: 'Quy trình Spec-Driven 3 Pha: (1) Khóa Đề Test-First → (2) Implement (cấm sửa test) → (3) Gate Audit C-13/C-14/C-15.',
      headers: ['Mã Ca', 'Nhóm', 'Slice', 'Tầng test', 'Đối tượng kiểm tra', 'Tiền điều kiện', 'Các bước thực thi', 'Tiêu chí ĐẠT', 'File test đích', 'Trạng thái', 'SHA & Ghi chú'],
      widths: [14, 14, 8, 15, 38, 32, 48, 48, 36, 14, 24],
      rows: m.crossCuttingTests.map(cc => [
        cc.id, cc.group, cc.slice, cc.tier, cc.target, cc.precondition, cc.steps, cc.expect, cc.testFile, { value: cc.status, style: 6 }, '',
      ]),
    },
  ];

  writeXlsxFile(path.join(OUT_DIR, 'TutorNearMe_vNext_Testcase_Web_V4.xlsx'), sheets);
}

// ---------------------------------------------------------------------------
// 7. Generate Word Document (V4 DOCX)
// ---------------------------------------------------------------------------
function writeWordPlanDocx(m) {
  const c = m.meta.counts;
  const blocks = [
    { type: 'title', text: 'TUTORNEARME vNEXT — KẾ HOẠCH TÍCH HỢP WEBSITE & BỘ TEST CASE V4' },
    { type: 'p', italic: true, color: '475569', text: `Bản đồ thống nhất hợp nhất Frontend (apps/web) và Backend (apps/api) thành một hệ thống thông suốt. Baseline: ${m.meta.branch} @ ${m.meta.gitSha}. Sinh từ Single Source of Truth: integration-manifest.json.` },

    { type: 'h1', text: '1. Tổng quan chỉ số & Nâng cấp V3 → V4' },
    { type: 'p', text: `Bản ${m.meta.version} rà S0–S6 theo quyết định người dùng, đặc tả Drive, API backend và Website. ${c.apisCoreInMainOpenApi}/${c.apisCoreV1} Web Core hiện có trong OpenAPI; ${c.v4FlowSpecs}/${c.flowsTotal} file luồng và ${c.v4E2eSpecs}/${c.e2eSuitesTotal} file Live E2E V4 có trên đĩa. Bảng là thiết kế kiểm thử; nghiệm thu cần bằng chứng thực thi.` },
    {
      type: 'table',
      headers: ['Chỉ số cốt lõi', 'Số lượng V4', 'Ghi chú đối chiếu Codebase & Tiêu chuẩn Đạt'],
      widths: [4200, 2200, 8998],
      rows: [
        ['Tổng danh mục API Backend (V3→V4)', String(c.apisTotal), `${c.apisCoreV1} WEB_CORE_V1 + ${c.apisBackendInternalProvider} Internal/Provider + ${c.apisDeferredV2} Defer V2 + ${c.apisRetired410} Retired 410 + ${c.apisOutOfWebNativeKyc} Native KYC (ngoài phạm vi Web) + ${c.apisNonMounted} Non-mounted.`],
        ['Endpoint mount thực tế & OpenAPI', `${c.apisMountedLive} / ${backendCountNote(m)}`, `${c.apisCoreInMainOpenApi} CORE V1 đã có trong openapi.json; ${c.apisCoreMissingMainOpenApi} CORE V1 thiếu cần chạy lại npm run openapi:export ở Slice S0.`],
        ['Tuyến Website (App.jsx)', `${c.uiRoutesUnique} unique (${c.appJsxRouteTags} <Route>)`, 'Gồm 54 tuyến cốt lõi + redirect/error + 12 bản sao trong nhánh cô lập super_admin.'],
        ['Lời gọi từ Frontend (apps/web/src)', `${c.uiCallsTotal} calls`, `${c.uiCallsNeedRefactor} lời gọi động /api/\${path} tại 4 file (payments.js, tutor.js, LiveDomainContext.jsx, AdminApiWorkspace.jsx) cần tách hàm tĩnh ở S0.`],
        ['Bộ Test V4 đa tầng', `${c.apiTestsTotal + c.flowTestsTotal + c.e2eTestsTotal + c.crossCuttingTotal + c.legacyWebTotal} ca`, `${c.apiTestsTotal} Test API + ${c.flowTestsTotal} Test Luồng (33×4) + ${c.e2eTestsTotal} E2E thật (12×4) + ${c.crossCuttingTotal} Cross-Cutting (429/Sec/A11y) + ${c.legacyWebTotal} Legacy Web.`],
        ['Cổng Nghiệm thu Hệ thống', `${c.gatesTotal} Cổng (C-01..C-15)`, '12 cổng V3 + 3 cổng FE–BE mới: C-13 Zero Contract Drift, C-14 Zero-Demo-Fallback, C-15 DF-01..06 & LGC-06.'],
      ],
    },

    { type: 'h1', text: '2. Kết quả đối chiếu Codebase thực tế' },
    {
      type: 'table',
      headers: ['Mã', 'Hạng mục', 'Khai báo V3', 'Thực tế Codebase', 'Giải pháp V4'],
      widths: [1000, 2200, 3200, 4498, 4500],
      rows: m.auditFindings.map(f => [f.id, f.area, f.v3Claim, `${f.repoActual} (${f.gap})`, f.resolution]),
    },

    { type: 'h1', text: '3. Kiến trúc Lớp keo kết dính FE–BE & Chuẩn Nghiệm thu 3 Cấp' },
    { type: 'bullet', text: 'Hợp đồng nghiệp vụ theo quyết định mới nhất rồi tài liệu Drive. OpenAPI là hợp đồng HTTP của backend, C-13 giữ đồng bộ lớp API Web theo METHOD + path.' },
    { type: 'bullet', text: 'Xác thực Auth V5, CSRF & Context Pinning (client.js): duy trì single-flight refreshSession, ghim X-Account-Id / X-Account-Context và chặn race đa tab qua tnm:context-stale.' },
    { type: 'bullet', text: 'Chống rò rỉ Demo Mode (C-14): ở VITE_DATA_MODE=API, lỗi API/401/403/404/500 KHÔNG BAO GIỜ tự chuyển về canonicalDemoData hay DemoDomainContext; khôi phục đủ spec trong playwright.api.config.js.' },
    { type: 'bullet', text: 'Đồng bộ liên màn & UI Hygiene (C-15): pass 100% DF-01..DF-06 trên Lớp của tôi ↔ Chi tiết lớp ↔ Thời khóa biểu ↔ Ví ↔ Thông báo và giữ pass LGC-06 (legal-compliance-ui.test.js).' },
    { type: 'bullet', text: 'Tuân thủ AGENTS.md. PayOS dùng sandbox HMAC test kit. Web chỉ đọc trạng thái danh tính và kiểm Admin Blind Review trên fixture.' },

    { type: 'h2', text: 'Chuẩn Nghiệm thu 3 Cấp' },
    { type: 'bullet', text: 'Cấp 1 — Nghiệm thu từng API: Khớp OpenAPI + khóa Guard/Role thực tế + 100% ca Test API V4 của API đó ĐẠT + đã gắn hàm gọi tường minh trên Web (hoặc nhãn loại trừ hợp lệ) + lỗi tiếng Việt sạch.' },
    { type: 'bullet', text: 'Cấp 2 — Toàn bộ ca luồng áp dụng đạt, gồm ca biên bổ sung và evidence phụ thuộc trước/sau. Kiểm đồng bộ liên màn và không fallback Demo.' },
    { type: 'bullet', text: `Cấp 3 — 7 lát đạt trên bản build ứng viên, ${c.e2eTestsTotal} ca E2E và ${c.legacyWebRequired} ca Legacy áp dụng Web đạt, ledger cân và rollback đạt theo runbook. TUT-22 giữ ngoài scope.` },

    { type: 'pageBreak' },
    { type: 'h1', text: '4. Lộ trình triển khai theo 7 Lát cắt dọc (Vertical Slices S0–S6)' },
    {
      type: 'table',
      headers: ['Slice', 'Tên lát cắt', 'Luồng & E2E', 'Số API (Core)', 'Test V4 (API/Luồng/E2E/CC + Legacy)', 'Điều kiện ĐÓNG Lát cắt (DoD)'],
      widths: [900, 2900, 2400, 1400, 2200, 5598],
      rows: m.slices.map(s => [
        s.id, s.name, `${s.flows.join(', ')}\n[E2E: ${s.e2e.join(', ')}]`,
        `${s.apiCount} (${s.coreApiCount})`, `${s.apiTestCount} / ${s.flowTestCount} / ${s.e2eTestCount} / ${s.crossCuttingCount} (+${s.legacyWebCount} Leg)`,
        s.exitCriteria,
      ]),
    },

    { type: 'h2', text: 'Bàn giao và ca biên cần ký' },
    { type: 'p', text: 'S2 đóng trước BIND. S3 dùng API evidence chung và số dư test seed. S4 chốt quyết toán không tranh chấp. S5 chốt quyết toán có tranh chấp và dùng lại API gia hạn. S6 chạy browser, FilePolicy đầy đủ và đóng release.' },
    { type: 'p', text: 'Pha 1 khóa ca thực thi và xác nhận nhánh áp dụng từng API. Mỗi ca cần fixture, oracle, lệnh/run ID và SHA. Mục OPEN cản release chưa được ký.' },
    { type: 'table', headers: ['Ca biên', 'Nguồn', 'Lát', 'Bộ E2E', 'Kết quả cần có'], widths: [2000, 3500, 900, 1600, 7398],
      rows: m.flowTestCases.filter(tc => tc.sourceRef).map(tc => [tc.testId, tc.sourceRef, tc.slice, tc.e2e, tc.expect]) },
    { type: 'h1', text: '5. 15 Cổng Nghiệm thu Phát hành (C-01..C-15)' },
    {
      type: 'table',
      headers: ['Mã cổng', 'Góc kiểm tra', 'Slice', 'Tiêu chí nghiệm thu bắt buộc'],
      widths: [1200, 2600, 1100, 10498],
      rows: m.gates.map(g => [g.id, g.angle, g.slice, g.criteria]),
    },

    { type: 'pageBreak' },
    { type: 'h1', text: '6. Bản đồ 33 Luồng nghiệp vụ & Điều kiện Nghiệm thu từng Luồng' },
    {
      type: 'table',
      headers: ['Luồng', 'Slice', 'Tên luồng', 'API (Core)', 'Bộ E2E', 'Trình tự chuẩn', 'Điều kiện Nghiệm thu Luồng'],
      widths: [1000, 800, 2600, 1100, 1200, 3898, 4800],
      rows: m.flows.map(f => [
        f.code, f.slice, f.name, `${f.apiCount} (${f.webCoreCount})`, f.e2eSuites, f.sequence, f.flowAcceptanceCriteria,
      ]),
    },

    { type: 'h1', text: '7. 12 Bộ Kiểm thử E2E Trình duyệt thật (48 ca tách biệt)' },
    {
      type: 'table',
      headers: ['Bộ', 'Slice', 'Hành trình & File spec', 'Luồng & Actor', '4 Kịch bản nghiệm thu độc lập'],
      widths: [900, 800, 3600, 3200, 6898],
      rows: m.e2eSuites.map(s => {
        const suiteCases = m.e2eTestCases.filter(x => x.suiteCode === s.code)
          .map(x => `${x.testId} (${x.variant}): ${x.expect}`).join('\n');
        return [s.code, s.slice, `${s.title}\n${s.specFile}`, `${s.flows}\nActor: ${s.actors}`, suiteCases];
      }),
    },

    { type: 'pageBreak' },
    { type: 'h1', text: '8. Phạm vi đã chốt ngày 06/12/2026' },
    ...m.scopeDecisions.map(([topic, decision, cases]) => ({ type: 'p', text: `${topic}. ${decision} Ca liên quan: ${cases}.` })),
    { type: 'h1', text: `9. Bộ Kiểm thử Xuyên tầng (429 Throttle · Security · A11y — ${c.crossCuttingTotal} ca)` },
    {
      type: 'table',
      headers: ['Mã Ca', 'Nhóm · Slice · Tầng', 'Mục tiêu kiểm tra', 'Các bước & Tiêu chí ĐẠT'],
      widths: [1300, 2300, 4200, 7598],
      rows: m.crossCuttingTests.map(cc => [
        cc.id, `${cc.group}\n${cc.slice} · ${cc.tier}`, `${cc.target}\n(${cc.testFile})`, `Bước: ${cc.steps}\nĐạt: ${cc.expect}`,
      ]),
    },
    { type: 'h1', text: '10. Quy trình thực thi Spec-Driven / Test-First (SDD 3 Pha)' },
    {
      type: 'table',
      headers: ['Pha', 'Phụ trách', 'Quy tắc bất biến', 'Cổng kiểm chứng'],
      widths: [2400, 2600, 5898, 4500],
      rows: m.sddWorkflow.map(st => [st.phase, st.owner, st.rule, st.gateCheck]),
    },
    { type: 'pageBreak' },
    { type: 'h1', text: `11. Phụ lục: Toàn bộ ${c.apisTotal} API — Phạm vi, Guard/Role thực tế, Số ca Test & Điều kiện Nghiệm thu` },
    {
      type: 'table',
      headers: ['API ID', 'Slice · Luồng', 'Phạm vi & OpenAPI', 'Method & Path', 'Role / Controller thực tế', 'Ca', 'Điều kiện Nghiệm thu API'],
      widths: [1000, 1300, 2000, 3200, 2800, 600, 4498],
      rows: m.apis.map(a => [
        a.id,
        `${a.slice} · ${a.flow}`,
        `${a.scopeClass}\nOA: ${a.inMainOpenApi ? 'Có' : (a.inAnyOpenApi ? 'Tách' : 'Thiếu')}`,
        `${a.method} ${a.path}`,
        `${a.resolvedRole}\n${a.controllerActual}`,
        String(a.v4TestCount),
        a.acceptanceCriteria,
      ]),
    },
  ];

  writeDocxFile(path.join(OUT_DIR, 'TutorNearMe_vNext_Ke_hoach_Tich_hop_Web_V4.docx'), blocks);
}

function backendCountNote(m) {
  return `${m.meta.counts.apisTotal} mục (${m.meta.counts.apisMountedLive} mount qua AppModule + 2 Provisioning chưa import + 2 khác nhánh + 2 Regula)`;
}

main();
