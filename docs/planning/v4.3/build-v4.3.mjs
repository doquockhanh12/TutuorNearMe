import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeDocxFile, writeXlsxFile } from '../v4/v4-ooxml.mjs';
import { reviseAuthContract } from './auth-contract.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const prior = path.resolve(directory, '../v4');
const basename = 'TutorNearMe_Web_V4.3';
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, data) => fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx' });
const oldLock = read(path.join(prior, 'v4.2-baseline.lock.json'));
assert.equal(oldLock.baseline, 'V4.2');
for (const [file, expected] of Object.entries(oldLock.files)) assert.equal(sha(path.join(prior, file)), expected, file);
execFileSync(process.execPath, [path.join(prior, 'acceptance/track-v4.2.mjs')], { stdio: 'inherit' });

const manifest = read(path.join(prior, 'integration-manifest.json'));
const { changedTests, changedApis, createId } = reviseAuthContract(manifest);
const frozen = [
  'integration-manifest.json', 'checklist-template.json', `${basename}.md`, `${basename}.docx`, `${basename}.xlsx`,
  'auth-contract.mjs', 'build-v4.3.mjs', 'track-v4.3.mjs', 'verify-v4.3.mjs',
];
for (const file of [...frozen.slice(0, 5), 'checklist-v4.3.json', 'v4.3-baseline.lock.json']) {
  assert(!fs.existsSync(path.join(directory, file)), `V4.3 đã có ${file}. Giữ nguyên baseline đã phát hành.`);
}
const scratch = fs.mkdtempSync(path.resolve(directory, '../../../tmp/v4.3-build-'));
const manifestFile = path.join(scratch, 'integration-manifest.json');
write(manifestFile, manifest);

const checklist = read(path.join(prior, 'acceptance/checklist-v4.2.json'));
checklist.baseline = 'V4.3';
checklist.manifestSha256 = sha(manifestFile);
const s1 = checklist.stages.find(stage => stage.id === 'S1');
const addedApi = manifest.apis.find(api => api.id === createId);
const apiTests = addedApi.testCases.map(test => test.testId);
const addedRoutes = manifest.uiRoutes.filter(route => ['WEB-069', 'WEB-070', 'WEB-071'].includes(route.id));
const session = manifest.flows.find(flow => flow.code === 'SESSION');
const templateItem = (id, type, title, acceptance, tests) => ({ id, type, title, acceptance, tests, done: false, evidence: null });
s1.items.push(templateItem(createId, 'api', `${addedApi.method} ${addedApi.path} · ${addedApi.scopeClass}`, addedApi.acceptanceCriteria, apiTests));
for (const route of addedRoutes) s1.items.push(templateItem(route.id, 'web', `${route.route} · ${route.role}`, route.acceptanceCriteria, [route.id]));

for (const entry of s1.items) {
  if (changedApis.has(entry.id)) entry.acceptance = manifest.apis.find(row => row.id === entry.id).acceptanceCriteria;
  if (entry.id === 'CC-SEC-04') entry.acceptance = manifest.crossCuttingTests.find(row => row.id === entry.id).expect;
  if (entry.type === 'web') entry.acceptance = manifest.uiRoutes.find(row => row.id === entry.id).acceptanceCriteria;
  if (entry.id === 'FLOW-SESSION') {
    const cases = manifest.flowTestCases.filter(row => row.flow === 'SESSION' && row.slice === 'S1');
    entry.acceptance = `${session.flowAcceptanceCriteria} ${cases.map(row => `${row.testId} — ${row.expect}`).join(' ')}`;
  }
  if (['C-03', 'C-04', 'SDD-2'].includes(entry.id)) entry.tests.push(...apiTests);
  if (entry.id === 'C-07') entry.tests.push(...apiTests.filter(id => /AUTH|SCOPE/.test(id)));
  if (entry.id === 'C-05') {
    entry.acceptance += ' Với Auth S1, nghiệm thu tuyến theo hợp đồng phiên và LGC-06. Ma trận lớp, lịch và ví kiểm theo C-15.';
    entry.tests.push(...addedRoutes.map(route => route.id));
  }
  if (changedApis.has(entry.id) || entry.tests.some(id => changedTests.has(id)) || entry.id === 'C-08') {
    entry.done = false;
    entry.evidence = null;
  }
}
s1.done = false;
s1.evidence = null;

const template = structuredClone(checklist);
for (const stage of template.stages) for (const item of [stage, ...stage.items]) {
  item.done = false;
  item.evidence = null;
}
write(path.join(scratch, 'checklist-template.json'), template);
write(path.join(scratch, 'checklist-v4.3.json'), checklist);

const changes = [
  'Mọi xác thực thành công của Học viên và Gia sư dùng chung bước chọn vai trò, kể cả UID có một vai trò. Email chính, số điện thoại chính, username và OAuth là cách chứng minh UID. Backend kiểm grant khi mở vai trò.',
  'Đăng ký hỏi người dùng đã có tài khoản ngay cả khi truy cập URL cũ. Nhánh mới yêu cầu chọn liên hệ khác nếu bị trùng. Nhánh đã có tài khoản xác thực rồi hiện các vai trò đã có và tuỳ chọn tạo vai trò còn thiếu.',
  'API-307 xác thực lại trong flow chọn vai trò, chỉ tái sử dụng dữ liệu chính và eKYC còn hiệu lực. Hồ sơ nghiệp vụ, phương thức, chấp thuận, ví và lớp giữ riêng theo account. Database bảo đảm duy nhất UID và vai trò.',
  'Mã 401 dành cho phiên thiếu, hết hạn hoặc bằng chứng sai định dạng. Mã 409 báo context của phiên hợp lệ đã đổi hoặc lệch. Mã 403 dùng cho người đã xác thực nhưng sai quyền.',
  'Giữ các kiểm tra S0–S6, ưu tiên test-first và evidence cùng build. Mốc E03 của S3, E07 của S5, 12 bộ E2E, 290 Legacy Web, 15 cổng và rollback ở S6 tiếp tục bắt buộc.',
];
const summary = manifest.slices.map(slice => [slice.id, slice.name, slice.entryCriteria, slice.exitCriteria]);
const sourceLines = [
  '# TutorNearMe Website V4.3', '',
  'Phát hành ngày 07/12/2026. V4.3 thay baseline nghiệm thu V4.2. Mười file V4.2 và khóa SHA-256 được giữ nguyên để đối chiếu.', '',
  ...changes.map(change => `- ${change}`), '',
  'Khi đối chiếu Auth, dùng [manifest V4.3](integration-manifest.json) và [bộ ca V4.3](TutorNearMe_Web_V4.3.xlsx). Kế hoạch và fixture các lát theo [kế hoạch V4.2](../v4/TutorNearMe_vNext_Ke_hoach_Tich_hop_Web_V4.md) khi không có thay đổi trong V4.3.', '',
  '## Điều kiện bàn giao các lát', '',
  ...summary.flatMap(([id, name, entry, exit]) => [`### ${id} · ${name}`, '', `Điều kiện vào. ${entry}`, '', `Điều kiện ra. ${exit}`, '']),
  '## Kiểm chứng', '',
  'Chạy `node docs/planning/v4.3/verify-v4.3.mjs` để kiểm tài liệu đã khóa. Chạy `node docs/planning/v4.3/track-v4.3.mjs` để xem tiến độ. Cờ `done` chỉ cập nhật qua `--complete` sau đủ bằng chứng PASS.', '',
];
fs.writeFileSync(path.join(scratch, `${basename}.md`), sourceLines.join('\n'), { flag: 'wx' });

const tab = (name, headers, rows, widths = headers.map(() => 35)) => ({ name, title: name, subtitle: 'TutorNearMe Website V4.3', headers, widths, rows });
const tabs = [
  tab('Tổng quan', ['Chỉ số', 'Số lượng'], Object.entries(manifest.meta.counts)),
  tab('Quyết định', ['Phạm vi', 'Quy tắc', 'Liên kết'], manifest.scopeDecisions),
  tab('Cổng nghiệm thu', ['ID', 'Cổng', 'Lát', 'Tiêu chí'], manifest.gates.map(x => [x.id, x.angle, x.slice, x.criteria])),
  tab('Lộ trình S0-S6', ['Lát', 'Phạm vi', 'Vào', 'Ra'], summary),
  tab('Đối chiếu codebase', ['ID', 'Phạm vi', 'Hiện trạng', 'Xử lý'], manifest.auditFindings.map(x => [x.id, x.area, x.repoActual, x.resolution])),
  tab('Danh mục API', ['ID', 'Lát', 'Method', 'Path', 'Quyền', 'Tiêu chí', 'Triển khai'], manifest.apis.map(x => [x.id, x.slice, x.method, x.path, x.resolvedRole, x.acceptanceCriteria, x.integrationTask])),
  tab('Test API', ['ID', 'API', 'Lát', 'Tầng', 'Điều kiện', 'Đầu vào', 'Bước', 'Kỳ vọng', 'Spec'], manifest.apis.flatMap(api => api.testCases.map(x => [x.testId, api.id, api.slice, x.tier, x.precondition, x.input, x.steps, x.expect, x.testFile]))),
  tab('Luồng nghiệp vụ', ['ID', 'Lát', 'Luồng', 'API', 'Điều kiện đạt'], manifest.flows.map(x => [x.code, x.slice, x.name, x.apiIds.join(', '), x.flowAcceptanceCriteria])),
  tab('Test luồng', ['ID', 'Lát', 'Điều kiện', 'Bước', 'Kỳ vọng', 'Spec'], manifest.flowTestCases.map(x => [x.testId, x.slice, x.precondition, x.steps, x.expect, x.testFile])),
  tab('Bộ E2E', ['ID', 'Lát', 'Bộ', 'Ca', 'Điều kiện đạt'], manifest.e2eSuites.map(x => [x.code, x.slice, x.title, x.caseIds, x.acceptanceCriteria])),
  tab('Test E2E', ['ID', 'Lát', 'Bộ', 'Chuẩn bị', 'Bước', 'Kỳ vọng', 'Spec'], manifest.e2eTestCases.map(x => [x.testId, x.slice, x.suiteCode, x.setup, x.steps, x.expect, x.specFile])),
  tab('Tuyến Website', ['ID', 'Lát', 'Tuyến', 'Quyền', 'Điều kiện đạt'], manifest.uiRoutes.map(x => [x.id, x.slice, x.route, x.role, x.acceptanceCriteria])),
  tab('Lời gọi Website', ['Method', 'Path', 'Nguồn', 'Thao tác'], manifest.uiCalls.map(x => [x.method, x.normPath, x.file, x.refactorTarget])),
  tab('Legacy Website', ['ID', 'Lát', 'Tên', 'Điều kiện', 'Bước', 'Kỳ vọng', 'Áp dụng'], manifest.legacyWeb.map(x => [x.id, x.slice, x.title, x.condition, x.steps, x.expect, x.required ? 'Có' : 'Loại trừ'])),
  tab('Nguồn và yêu cầu', ['ID', 'Nội dung', 'Nguồn'], [...manifest.sources.map(x => [x.code, x.name, x.url]), ...manifest.requirements.map(x => [x.id, x.summary, x.locator])]),
  tab('Cross-cutting và SDD', ['ID hoặc pha', 'Mục tiêu', 'Bước', 'Điều kiện đạt'], [...manifest.crossCuttingTests.map(x => [x.id, x.target, x.steps, x.expect]), ...manifest.sddWorkflow.map(x => [x.phase, x.owner, x.rule, x.gateCheck])]),
];
writeXlsxFile(path.join(scratch, `${basename}.xlsx`), tabs);
writeDocxFile(path.join(scratch, `${basename}.docx`), [
  { type: 'title', text: 'TutorNearMe Website V4.3' },
  { type: 'p', text: 'Baseline nghiệm thu · 07/12/2026' },
  { type: 'h1', text: 'Quyết định Auth theo UID' },
  ...changes.map(text => ({ type: 'p', text })),
  { type: 'h1', text: 'Điều kiện bàn giao S0–S6' },
  { type: 'table', headers: ['Lát', 'Phạm vi', 'Vào', 'Ra'], widths: [1100, 3600, 4300, 6098], rows: summary },
  { type: 'h1', text: 'API Auth thay đổi' },
  { type: 'table', headers: ['ID', 'Tuyến', 'Điều kiện đạt'], widths: [1800, 4800, 8498], rows: manifest.apis.filter(api => changedApis.has(api.id) || api.id === createId).map(api => [api.id, `${api.method} ${api.path}`, api.acceptanceCriteria]) },
  { type: 'p', text: 'Chạy theo manifest và workbook V4.3. Giữ tài liệu V4.2 đã khóa để truy vết các lát và quy trình tích hợp.' },
]);

const files = Object.fromEntries(frozen.map(file => [file, sha(path.join(file.endsWith('.mjs') ? directory : scratch, file))]));
write(path.join(scratch, 'v4.3-baseline.lock.json'), { baseline: 'V4.3', algorithm: 'SHA-256',
  predecessor: { baseline: 'V4.2', lockSha256: sha(path.join(prior, 'v4.2-baseline.lock.json')) }, files });
for (const file of fs.readdirSync(scratch)) fs.renameSync(path.join(scratch, file), path.join(directory, file));
fs.rmdirSync(scratch);
console.log(`V4.3 có ${manifest.apis.length} API và ${manifest.uiRoutes.length} tuyến.`);
