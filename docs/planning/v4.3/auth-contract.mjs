import assert from 'node:assert/strict';

const apiSpec = 'https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit';
const authWebSpec = 'apps/web/tests/v4/s1-live/auth-web-uid.spec.js';
const publicFlow = 'public (@Public), chứng minh flow cùng trình duyệt';

const authRouteChanges = [
  ['WEB-069', '/register/start', 'Cổng phân nhánh đăng ký', 'Hỏi đã có tài khoản. Nhánh mới tới biểu mẫu. Nhánh đã có tài khoản tới đăng nhập rồi chọn vai trò.', ['API-200', 'API-217']],
  ['WEB-070', '/auth/select-role', 'Chọn vai trò', 'Mọi đăng nhập Learner hoặc Tutor đi qua chọn vai trò. Kiểm thứ tự Gia sư rồi Học viên, vai trò còn thiếu và vai trò khóa theo grant.', ['API-066', 'API-194', 'API-200']],
  ['WEB-071', '/auth/create-role', 'Khai báo và chấp thuận vai trò', 'Xác thực lại, kiểm vai trò còn thiếu, khai báo hồ sơ, đọc và tự chấp thuận hai văn bản theo thứ tự. Thiếu điều kiện giữ phiên onboarding.', ['API-307', 'API-070', 'API-216', 'API-204']],
];

export function reviseAuthContract(manifest) {
  const changedTests = new Set();
  const changedApis = new Set();
  const byId = (rows, idField, id) => {
    const match = rows.find(row => row[idField] === id);
    assert(match, `Baseline V4.2 thiếu ${id}`);
    return match;
  };
  function changeCase(api, suffix, amendments) {
    const id = `T-${api.id}-${suffix}`;
    Object.assign(byId(api.testCases, 'testId', id), amendments);
    changedTests.add(id);
  }
  function changeApi(id, amendments) {
    const api = byId(manifest.apis, 'id', id);
    Object.assign(api, amendments);
    changedApis.add(id);
    return api;
  }

  const login = changeApi('API-200', {
    isPublic: true, resolvedRole: 'public (@Public), CSRF ẩn danh',
    guardShort: '@Public · CSRF ẩn danh · 5 lần/phút',
    acceptanceCriteria: 'Đăng nhập Web Learner/Tutor bằng username, email chính hoặc SĐT chính và mật khẩu UID. Sau xác thực trả flow chọn vai trò. App Session chỉ xuất hiện sau khi vai trò và grant được kiểm qua API-194. Credential sai trả 401. Kiểm CSRF ẩn danh và giới hạn 5 lần/phút.',
    integrationTask: 'Dùng POST /api/auth/login nhận account_selection_required rồi chuyển sang /auth/select-role.',
    webEntryHint: '/login → /auth/select-role',
  });
  changeCase(login, 'MUTATION', {
    precondition: 'Trình duyệt chưa có App Session. Có CSRF ẩn danh và UID test có mật khẩu, các grant được seed cụ thể.',
    steps: 'Gửi credential đúng qua login. Kiểm danh sách vai trò, GET /api/auth/me và bản ghi phiên trước khi gọi API-194.',
    expect: 'HTTP 200 account_selection_required, ghim flow vào UID và phương thức. Chưa có cookie App Session, không có bản ghi phiên nghiệp vụ mới và GET /api/auth/me trả 401.',
  });
  changeCase(login, 'AUTH-CSRF', {
    precondition: 'Trình duyệt ẩn danh. Có phiên bản request hợp lệ, thiếu CSRF, sai CSRF và credential sai.',
    steps: 'Kiểm đăng nhập ẩn danh hợp lệ. Lặp với CSRF thiếu hoặc sai, origin khác và credential sai.',
    expect: 'Không yêu cầu App Session ban đầu. Credential sai trả 401. Sai CSRF hoặc origin trả 403. Phiên nghiệp vụ vẫn chưa được cấp.',
  });
  changeCase(login, 'SCOPE-OWN', {
    precondition: 'Hai UID test có vai trò hợp lệ, mỗi UID có grant riêng.',
    input: 'Credential của UID A và account context không liên quan.',
    steps: 'Xác thực bằng credential của A. Đối chiếu danh sách vai trò với UID A và xác nhận việc kiểm vai trò nằm ở API-194.',
    expect: 'Flow chỉ thấy vai trò thuộc UID A. Header ngữ cảnh không mở tài khoản UID B. Không sinh phiên nghiệp vụ từ login.',
  });
  changeCase(login, 'RACE-STATE', {
    expect: 'Lặp login hợp lệ chỉ tạo flow giới hạn theo phiên trình duyệt. Không cấp App Session trước chọn vai trò. Kiểm giới hạn đăng nhập riêng theo CC-429-01.',
  });
  changeCase(login, 'WEB-SYNC', { expect: 'Thấy trang chọn vai trò sau xác thực, kể cả khi UID chỉ có một vai trò. Giữ vai trò khóa theo grant. Chỉ vào trang nghiệp vụ sau API-194.' });

  const csrf = changeApi('API-064', {
    isPublic: true, resolvedRole: 'public (@Public), CSRF ẩn danh',
    acceptanceCriteria: 'Cấp CSRF ẩn danh trước các thao tác đăng nhập/đăng ký. Không yêu cầu App Session. Token trả về dùng đúng cookie nonce và origin. CSRF phiên nằm ở API-065.',
  });
  changeCase(csrf, 'AUTH-RBAC', { precondition: 'Trình duyệt ẩn danh.', steps: 'Gọi GET /api/auth/csrf rồi dùng nonce đúng và nonce thiếu/sai khi đăng nhập.', expect: 'GET trả 200 kèm nonce CSRF, không cấp App Session. Mutation cần đúng cookie, token và origin.' });
  changeCase(csrf, 'WEB-LIVE', { expect: 'Web lấy CSRF ẩn danh khi đăng nhập hoặc đăng ký. Nếu nguồn lỗi thì hiển thị lỗi và mã yêu cầu, giữ form, chưa gửi mutation và không dùng dữ liệu Demo.' });

  const legacyCreate = changeApi('API-196', {
    integrationTask: 'Chạy regression HTTP cho endpoint tương thích có App Session. Website tạo vai trò từ trang chọn qua API-307.',
    webEntryHint: 'Endpoint tương thích Auth có phiên. Luồng Website mới dùng API-307.',
    acceptanceCriteria: 'Giữ kiểm HTTP của endpoint tương thích có phiên và CSRF. Luồng tạo vai trò Website gọi API-307 sau xác thực chọn vai trò. Kiểm trace không gọi API-196 từ luồng mới.',
  });
  changeCase(legacyCreate, 'WEB-SYNC', { precondition: 'Website API mode, người dùng đã qua đăng nhập và đang ở trang chọn vai trò.', steps: 'Chọn tạo vai trò, xác thực lại và tiếp tục onboarding.', expect: 'Trace chỉ gọi API-307 để tạo vai trò. Kiểm luồng mới không gọi POST /api/auth/accounts; ca HTTP khác của API-196 giữ kiểm endpoint tương thích.' });

  const flow = changeApi('API-066', {
    resolvedRole: publicFlow,
    acceptanceCriteria: 'Đọc trạng thái đúng flow gắn với bằng chứng trình duyệt, gồm flow đăng ký, đăng nhập, OAuth và khôi phục. Flow lạ, hết hạn hoặc sai bằng chứng đều trả 401 AUTH_FLOW_INVALID, không lộ định danh.',
  });
  changeCase(flow, 'AUTH-RBAC', { expect: 'Flow hợp lệ trả đúng bước và chỉ các trường được phép. Chưa cấp App Session khi chưa chọn vai trò hoặc hoàn tất onboarding theo hợp đồng.' });
  changeCase(flow, 'SCOPE-ID', { expect: 'Sai bằng chứng hoặc flow không còn hiệu lực trả 401 AUTH_FLOW_INVALID, không tiết lộ ID, chủ thể hoặc dữ liệu của flow khác.' });

  const createId = 'API-307';
  const createPath = '/api/auth/account/select/create-role';
  const createCases = [
    ['MUTATION', 'Xác thực lại trong flow cùng UID. Tạo đúng một account onboarding với grant dự kiến chưa enable. Dùng lại định danh chính/eKYC còn hiệu lực. Chờ khai báo, hai receipt và activate trước cấp phiên nghiệp vụ.'],
    ['AUTH-CSRF', 'Thiếu hoặc sai CSRF ẩn danh trả 403. Flow chưa xác thực lại hoặc hết hạn trả 401. Flow hợp lệ chưa yêu cầu App Session trước tạo vai trò.'],
    ['DTO-400', 'Sai kiểu, thiếu flowId, sai vai trò, sai initialLoginMethod hoặc field ngoài DTO trả 400 và không tạo vai trò.'],
    ['SCOPE-OWN', 'Flow của trình duyệt khác hoặc xác thực không khớp UID bị từ chối, không cấp session. Vai trò mới không nhận grant, receipt hoặc hồ sơ nghiệp vụ của vai trò cũ.'],
    ['RACE-STATE', 'Gửi song song hoặc replay: không thêm hơn một account theo UID và vai trò. Phản hồi khớp hợp đồng và cả hai vai trò giữ phạm vi riêng.'],
    ['WEB-SYNC', 'Chọn tạo vai trò ở /auth/select-role. Xác thực lại, mở đúng vai trò, hoàn tất hồ sơ và chấp thuận tuần tự. Sau activate đăng nhập lại mới có App Session nghiệp vụ.'],
  ].map(([suffix, expect]) => ({
    testId: `T-${createId}-${suffix}`, apiId: createId, slice: 'S1', flow: 'SESSION',
    tier: suffix === 'WEB-SYNC' ? 'L3-Playwright' : 'L1-Supertest', kind: suffix,
    methodPath: `POST ${createPath}`, precondition: 'UID test đã có một vai trò, tài liệu hiện hành và dữ liệu eKYC tổng hợp.',
    input: 'Flow đăng nhập có browser proof, vai trò còn thiếu và phương thức dự kiến.',
    steps: 'Thực hiện thao tác, kiểm HTTP, trạng thái flow và account/grant/receipt trong DB test.', expect,
    testFile: suffix === 'WEB-SYNC' ? authWebSpec : 'apps/api/test/v4/s1-method.v4.spec.ts', status: 'CHƯA CHẠY', evidence: '',
  }));
  manifest.apis.push({
    ...legacyCreate, id: createId, method: 'POST', path: createPath, normalizedKey: `POST ${createPath}`, isPublic: true,
    resolvedRole: publicFlow, guardShort: '@Public · CSRF ẩn danh · browser flow', dtoActual: 'Body: AuthCreateRoleFromSelectionDto',
    controllerActual: 'apps/api/src/auth/auth.controller.ts', expectedSuccessCode: '200',
    contract: { request: [['application/json', '#/components/schemas/AuthCreateRoleFromSelectionDto']], success: [{ status: '200', media: ['application/json'] }], query: [] },
    acceptanceCriteria: 'Tạo vai trò còn thiếu qua flow chọn vai trò gắn UID. Xác thực lại, kiểm grant và trạng thái, tái sử dụng định danh đủ điều kiện, duy nhất một account theo UID và vai trò.',
    callerHint: 'apps/web/src/features/auth/ApiRoleOnboardingPage.jsx', webEntryHint: '/auth/select-role → /auth/create-role',
    integrationTask: 'Website gọi API-307 sau xác thực lại bằng mật khẩu UID hoặc OAuth đã liên kết. Mở onboarding có scope giới hạn.',
    existingApiTests: [], v3TestCount: 0, v4TestCount: createCases.length, testCases: createCases,
  });

  const contexts = byId(manifest.crossCuttingTests, 'id', 'CC-SEC-04');
  contexts.expect = 'Phiên thiếu/hết hiệu lực hoặc header không hợp lệ trả 401. Phiên hợp lệ nhưng account context sai hoặc cũ sau đổi vai trò trả 409 AUTH_ACCOUNT_CONTEXT_CHANGED. Phiên đúng context nhưng sai vai trò trả 403. Không đọc/ghi tài khoản khác. Cookie HttpOnly, SameSite và CORS đúng allowlist.';
  changedTests.add(contexts.id);

  const session = byId(manifest.flows, 'code', 'SESSION');
  session.apiIds.push(createId);
  session.apiCount++;
  session.webCoreCount++;
  session.flowAcceptanceCriteria = 'Cổng xác thực chung theo UID luôn mở trang chọn vai trò cho Learner/Tutor. Phiên ghim account context, refresh single-flight, thu hồi đúng SID; role switch tách dữ liệu hai tab.';

  const routeChecks = 'Kiểm Website API mode ở Chromium desktop 1440 và viewport 390, đúng quyền truy cập, hard reload và LGC-06. Kiểm lỗi đúng nguồn và không dùng dữ liệu Demo. DF-01..06 được kiểm xuyên màn tại cổng C-15 và tích hợp S6.';
  for (const route of manifest.uiRoutes.filter(row => row.slice === 'S1')) {
    route.acceptanceCriteria = route.id === 'WEB-040' ? `${routeChecks} URL /register mở câu hỏi tài khoản trước biểu mẫu.` : routeChecks;
    changedTests.add(route.id);
  }
  for (const [id, route, title, steps, candidateApis] of authRouteChanges) {
    manifest.uiRoutes.push({ id, route, slice: 'S1', flow: 'SESSION', role: 'Phiên Auth', inAppJsx: true,
      routeKind: 'Website Auth', steps, candidateApis, flowTests: ['TF-SESSION-01', 'TF-SIGNUP-01'],
      e2eSuites: ['E01', 'E02'], acceptanceCriteria: `${routeChecks} ${title}. ${steps}`, status: 'CHƯA CHẠY' });
  }

  const scope = byId(manifest.requirements, 'id', 'REQ-047');
  scope.summary = '4.15. Một UID và một mật khẩu, cổng chọn vai trò bắt buộc, tạo vai trò khác qua xác thực lại và điều kiện riêng.';
  manifest.scopeDecisions.push(['Auth theo UID Website', scope.summary, 'API-064, API-194, API-196, API-200, API-307, WEB-069–WEB-071, CC-SEC-04']);
  manifest.sources.push({ code: 'UID', name: 'Quyết định Website đăng nhập và tạo role theo UID', role: 'Quyết định chủ dự án',
    url: apiSpec, updatedAt: '2026-12-07', revisionOrSha: 'V4.3', rule: scope.summary });

  const counts = manifest.meta.counts;
  counts.apisTotal++;
  counts.apisMountedLive++;
  counts.apisCoreV1++;
  counts.apisCoreInMainOpenApi++;
  counts.apiTestsTotal += createCases.length;
  counts.uiRoutesUnique += authRouteChanges.length;
  counts.appJsxRouteTags += 5;
  counts.sourcesTotal++;
  const slice = byId(manifest.slices, 'id', 'S1');
  slice.apiCount++;
  slice.coreApiCount++;
  slice.apiTestCount += createCases.length;
  slice.routeCount += authRouteChanges.length;
  slice.totalTests += createCases.length;
  slice.infraFocus = 'CSRF ẩn danh và phiên, chọn vai trò bắt buộc, refresh single-flight, context liên tab, SSE và chấp thuận tuần tự.';

  manifest.meta.version = 'V4.3';
  manifest.meta.title = 'TutorNearMe Website — Kế hoạch và bộ ca nghiệm thu V4.3';
  manifest.meta.previousBaseline = 'V4.2';
  manifest.meta.baseline = 'Baseline phát hành 07/12/2026, dẫn xuất từ V4.2 đã khóa và quyết định Auth theo UID.';
  return { changedTests, changedApis, createId };
}
