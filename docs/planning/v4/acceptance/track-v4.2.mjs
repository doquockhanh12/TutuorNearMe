import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const baseline = path.dirname(directory);
const repository = path.resolve(baseline, '../../..');
const lockFile = path.join(baseline, 'v4.2-baseline.lock.json');
const checklistFile = path.join(directory, 'checklist-v4.2.json');
const frozenFiles = [
  'TutorNearMe_vNext_Ke_hoach_Tich_hop_Web_V4.md',
  'TutorNearMe_vNext_Ke_hoach_Tich_hop_Web_V4.docx',
  'TutorNearMe_vNext_Testcase_Web_V4.xlsx',
  'integration-manifest.json',
  'build-v4-plan.mjs',
  'v4-domain-knowledge.mjs',
  'v4-ooxml.mjs',
  'verify-v4-plan.mjs',
  'sdd-gates/s0-contract-gate.test.mjs',
  'sdd-gates/verify-sdd-lock.mjs',
];

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const state = { done: false, evidence: null };
const unique = values => [...new Set(values)];

function gateApplies(range, slice) {
  return range.split(',').some(part => {
    const [first, last = first] = part.trim().split('–');
    return first <= slice && slice <= last;
  });
}

function createChecklist(manifest, manifestHash) {
  const { apis, gates, flows, e2eTestCases, flowTestCases, crossCuttingTests, legacyWeb, uiRoutes } = manifest;
  const legacy = legacyWeb.filter(test => test.required);
  const e2e = (...suites) => e2eTestCases.filter(test => suites.includes(test.suiteCode)).map(test => test.testId);
  const stageDependencies = [[], ['S0'], ['S1'], ['S2'], ['S3'], ['S3', 'S4'], ['S0', 'S1', 'S2', 'S3', 'S4', 'S5']];

  return {
    baseline: 'V4.2',
    manifestSha256: manifestHash,
    exclusions: legacyWeb.filter(test => !test.required).map(test => ({ id: test.id, reason: test.status })),
    stages: manifest.slices.map((slice, index) => {
      const id = slice.id;
      const sliceApis = apis.filter(api => api.slice === id);
      const sliceFlowTests = flowTestCases.filter(test => test.slice === id);
      const sliceE2e = e2eTestCases.filter(test => test.slice === id);
      const sliceCrossCutting = crossCuttingTests.filter(test => test.slice === id);
      const sliceRoutes = uiRoutes.filter(route => route.slice === id);
      const item = (id, type, title, acceptance, tests) => ({ id, type, title, acceptance, tests: unique(tests), ...state });
      const apiIds = sliceApis.flatMap(api => api.testCases.map(test => test.testId));
      const flowIds = sliceFlowTests.map(test => test.testId);
      const e2eIds = sliceE2e.map(test => test.testId);
      const crossCuttingIds = sliceCrossCutting.map(test => test.id);
      const flowChecks = (...codes) => sliceFlowTests.filter(test => codes.includes(test.flow)).map(test => test.testId);
      const testIds = {
        'C-01': ['V4-ARTIFACTS', 'S0-CONTRACT', 'SDD-LOCK'],
        'C-02': ['S0-CONTRACT'],
        'C-03': apiIds,
        'C-04': apiIds,
        'C-05': sliceRoutes.map(route => route.id),
        'C-06': [...flowIds, ...e2eIds],
        'C-07': [...apiIds.filter(test => /AUTH|RBAC|SCOPE|GUARD/.test(test)), ...crossCuttingIds.filter(test => test.startsWith('CC-SEC'))],
        'C-08': ['V4-ARTIFACTS'],
        'C-09': ({ S1: flowChecks('METHOD', 'SIGNUP', 'IDENTITY'), S2: flowChecks('FIND', 'MEDIA'), S4: e2eIds, S6: e2e('E08', 'E09') })[id],
        'C-10': id === 'S0' ? ['S0-CONTRACT', 'TF-OPS-05'] : ['TE-E12-01', 'TE-E12-04'],
        'C-11': ({ S4: e2eIds, S5: e2e('E06', 'E07'), S6: [...e2e('E07', 'E11'), 'TE-E12-03', 'TE-E12-04'] })[id],
        'C-12': legacy.map(test => test.id),
        'C-13': ['S0-CONTRACT'],
        'C-14': id === 'S0' ? ['S0-CONTRACT'] : id === 'S6' ? ['S0-CONTRACT', 'TE-E10-03'] : sliceFlowTests.filter(test => test.testId.endsWith('-04')).map(test => test.testId),
        'C-15': ({ S3: ['TE-E05-04'], S4: ['TF-RATING-01', 'TE-E07-01'], S5: ['TE-E06-02', 'TE-E07-03'], S6: ['TE-E05-04', 'TE-E06-02', 'TE-E10-04', 'LGC-06'] })[id],
      };

      const stageItems = [
        item('SDD-1', 'sdd', manifest.sddWorkflow[0].phase, `${manifest.sddWorkflow[0].rule} ${manifest.sddWorkflow[0].gateCheck}`, ['SDD-LOCK']),
        item('SDD-2', 'sdd', manifest.sddWorkflow[1].phase, `${manifest.sddWorkflow[1].rule} ${manifest.sddWorkflow[1].gateCheck}`, ['SDD-LOCK', ...apiIds, ...flowIds, ...e2eIds]),
        item('SDD-3', 'sdd', manifest.sddWorkflow[2].phase, `${manifest.sddWorkflow[2].rule} ${manifest.sddWorkflow[2].gateCheck}`, ['SDD-LOCK', ...flowIds, ...e2eIds, ...crossCuttingIds]),
        ...gates.filter(gate => gateApplies(gate.slice, id)).map(gate => {
          const scopedText = gate.id === 'C-14' && id === 'S0'
            ? 'Đạt phần transport S0. Kiểm trình duyệt TE-E10-03 tại S6.'
            : gate.id === 'C-15' && id !== 'S6'
              ? 'Đạt phần DF áp dụng ở lát này. Ma trận liên màn đầy đủ và LGC-06 được chốt tích hợp ở S6.'
              : gate.criteria;
          return item(gate.id, 'gate', gate.angle, scopedText, testIds[gate.id].length ? testIds[gate.id] : ['S0-CONTRACT']);
        }),
        ...sliceApis.map(api => item(api.id, 'api', `${api.method} ${api.path} · ${api.scopeClass}`, api.acceptanceCriteria, api.testCases.map(test => test.testId))),
        ...flows.flatMap(flow => {
          const tests = sliceFlowTests.filter(test => test.flow === flow.code);
          if (!tests.length) return [];
          const criterion = flow.slice === id ? flow.flowAcceptanceCriteria : 'Bàn giao tiếp phần nghiệp vụ thuộc lát này.';
          return [item(`FLOW-${flow.code}`, 'flow', flow.name, `${criterion} ${tests.map(test => `${test.testId} — ${test.expect}`).join(' ')}`, tests.map(test => test.testId))];
        }),
        ...sliceE2e.map(test => item(test.testId, 'e2e', test.variant, test.expect, [test.testId])),
        ...sliceCrossCutting.map(test => item(test.id, 'cross-cutting', test.target, test.expect, [test.id])),
        ...sliceRoutes.map(route => item(route.id, 'web', `${route.route} · ${route.role}`, route.acceptanceCriteria, [route.id])),
        ...legacy.filter(test => test.slice === id).map(test => item(test.id, 'legacy', test.title, test.expect, [test.id])),
      ];

      if (id === 'S0') stageItems.push(item('E12-READINESS', 'handoff', 'Readiness của E12', 'Chốt readiness API/Web, health, reset/seed clock và migration LF. Chạy đủ E12 ở S6.', ['S0-CONTRACT', 'TF-OPS-05']));
      if (id === 'S3') stageItems.push(item('REPLAY-E03', 'handoff', 'E03 đầy đủ sau BIND', 'Chạy lại cả E03 sau khi ghép lớp và so lịch/số dư theo phạm vi S3.', e2e('E03')));
      if (id === 'S5') stageItems.push(item('REPLAY-E07', 'handoff', 'E07 đầy đủ sau tranh chấp', 'Chạy lại cả E07 gồm nhánh không tranh chấp, tranh chấp, provider mô phỏng và Rewards.', e2e('E07')));
      if (id === 'S6') stageItems.push(item('RELEASE', 'handoff', 'Nghiệm thu tích hợp và rollback', 'Chạy cả 12 bộ E2E, Legacy áp dụng, kiểm xuyên tầng và xác nhận đủ C-01–C-15 trên build phát hành. Chốt các mục OPEN cản release, diễn tập rollback rồi mới ký.', [
        ...apis.flatMap(api => api.testCases.map(test => test.testId)), ...flowTestCases.map(test => test.testId),
        ...e2eTestCases.map(test => test.testId), ...legacy.map(test => test.id), ...uiRoutes.map(route => route.id),
        ...crossCuttingTests.map(test => test.id), ...gates.map(gate => gate.id), 'V4-ARTIFACTS', 'S0-CONTRACT', 'SDD-LOCK', 'LGC-06',
      ]));

      assert.equal(new Set(stageItems.map(entry => entry.id)).size, stageItems.length, `Mục trùng ID trong ${id}`);
      assert(stageItems.every(entry => entry.tests.length > 0 && entry.acceptance), `Mục thiếu test hoặc tiêu chí trong ${id}`);
      return { id, title: slice.name, entry: slice.entryCriteria, exit: slice.exitCriteria, requires: stageDependencies[index], items: stageItems, ...state };
    }),
  };
}

function repoFile(relative) {
  assert(typeof relative === 'string' && relative.trim() && !path.isAbsolute(relative), 'Cần đường dẫn bằng chứng tương đối từ gốc repo');
  const file = fs.realpathSync(path.resolve(repository, relative));
  const fromRepo = path.relative(fs.realpathSync(repository), file);
  assert(fromRepo && fromRepo !== '..' && !fromRepo.startsWith(`..${path.sep}`) && !path.isAbsolute(fromRepo), 'Bằng chứng nằm ngoài workspace');
  assert(fs.statSync(file).isFile() && fs.statSync(file).size > 0, `Bằng chứng rỗng hoặc không phải file: ${relative}`);
  return file;
}

function verifyChecklist(candidate, expected) {
  const { stages, ...meta } = candidate;
  const { stages: expectedStages, ...expectedMeta } = expected;
  assert.deepEqual(meta, expectedMeta, 'Metadata checklist lệch baseline');
  assert.equal(stages.length, expectedStages.length, 'Thiếu/thừa lát');
  const reports = new Map();

  function verifyDone(entry, tests, label) {
    assert.equal(typeof entry.done, 'boolean', `${label} cần boolean done`);
    if (!entry.done) return;
    const evidence = entry.evidence;
    assert(evidence?.accepted === true && typeof evidence.build === 'string' && evidence.build.trim(), `${label} thiếu xác nhận tiêu chí hoặc định danh build`);
    repoFile(evidence.criteria);
    if (!tests.length) return;
    assert(Array.isArray(evidence.reports) && evidence.reports.length > 0, `${label} thiếu báo cáo test`);
    const passed = new Set();
    for (const reportPath of evidence.reports) {
      if (!reports.has(reportPath)) reports.set(reportPath, readJson(repoFile(reportPath)));
      const report = reports.get(reportPath);
      assert(report.build === evidence.build && report.status === 'PASS' && typeof report.runId === 'string' && report.runId.trim(), `${label} có báo cáo sai build, chưa PASS hoặc thiếu run ID`);
      assert(report.tests && !Array.isArray(report.tests) && typeof report.tests === 'object', `${label} thiếu kết quả test theo ID`);
      const results = Object.entries(report.tests);
      assert(results.length > 0 && results.every(([, status]) => status === 'PASS'), `${label} có test chưa PASS trong ${reportPath}`);
      for (const [id] of results) passed.add(id);
    }
    const missing = tests.filter(id => !passed.has(id));
    assert.equal(missing.length, 0, `${label} thiếu test PASS: ${missing.join(', ')}`);
  }

  for (const [index, stage] of stages.entries()) {
    const { done, evidence, items, ...stagePlan } = stage;
    const { done: initialDone, evidence: initialEvidence, items: expectedItems, ...expectedPlan } = expectedStages[index];
    assert.deepEqual(stagePlan, expectedPlan, `Đã thay đổi kế hoạch của ${stage.id}`);
    assert.equal(items.length, expectedItems.length, `${stage.id} thiếu/thừa mục con`);
    for (const [position, entry] of items.entries()) {
      const { done, evidence, ...plan } = entry;
      const { done: initialDone, evidence: initialEvidence, ...expectedEntry } = expectedItems[position];
      assert.deepEqual(plan, expectedEntry, `Đã thay đổi tiêu chí hoặc danh sách test của ${stage.id}/${entry.id}`);
      verifyDone(entry, entry.tests, `${stage.id}/${entry.id}`);
    }
    verifyDone(stage, [], stage.id);
    if (stage.done) {
      assert(items.every(entry => entry.done && entry.evidence.build === stage.evidence.build), `${stage.id} còn mục false hoặc bằng chứng khác build`);
      assert(stage.requires.every(id => stages.some(previous => previous.id === id && previous.done)), `${stage.id} còn lát phụ thuộc chưa đạt`);
    }
  }
}

function main() {
  const [mode, target, proofFile, extra] = process.argv.slice(2);
  assert(!extra && (
    (!mode || mode === '--init') && !target && !proofFile ||
    mode === '--list' && target && !proofFile ||
    mode === '--complete' && target && proofFile
  ), 'Cách dùng: node track-v4.2.mjs [--init | --list S0[/ID] | --complete S0[/ID] evidence.json]');
  const files = Object.fromEntries(frozenFiles.map(file => [file, sha256(path.join(baseline, file))]));
  const snapshot = { baseline: 'V4.2', algorithm: 'SHA-256', files };
  const manifest = readJson(path.join(baseline, 'integration-manifest.json'));
  assert.equal(manifest.meta.version, 'V4.2', 'Manifest sai phiên bản');
  const expected = createChecklist(manifest, files['integration-manifest.json']);

  if (mode === '--init') {
    assert(!fs.existsSync(lockFile) && !fs.existsSync(checklistFile), 'Baseline hoặc checklist đã tồn tại. Giữ nguyên tiến độ hiện có.');
    fs.writeFileSync(lockFile, `${JSON.stringify(snapshot, null, 2)}\n`, { flag: 'wx' });
    fs.writeFileSync(checklistFile, `${JSON.stringify(expected, null, 2)}\n`, { flag: 'wx' });
  }

  assert.deepEqual(readJson(lockFile), snapshot, 'Baseline V4.2 đã thay đổi. Kiểm lại SHA-256 trước khi tiếp tục.');
  let checklist = readJson(checklistFile);
  verifyChecklist(checklist, expected);
  if (target) {
    const [sliceId, itemId, surplus] = target.split('/');
    const stage = checklist.stages.find(entry => entry.id === sliceId);
    const entry = itemId ? stage?.items.find(candidate => candidate.id === itemId) : stage;
    assert(entry && !surplus, `Không tìm thấy mục ${target}`);
    if (mode === '--list' && itemId) {
      console.log(JSON.stringify(entry, null, 2));
      return;
    } else if (mode === '--list') {
      console.log(`${stage.id} done=${stage.done} — ${stage.title}`);
      for (const entry of stage.items) console.log(`${entry.done} | ${entry.id} | ${entry.title}`);
      return;
    }

    const writeLock = path.join(directory, '.checklist-update.lock');
    const fd = fs.openSync(writeLock, 'wx');
    const temporary = path.join(directory, `.checklist-${process.pid}.json`);
    let temporaryCreated = false;
    try {
      checklist = readJson(checklistFile);
      const currentStage = checklist.stages.find(entry => entry.id === sliceId);
      const current = itemId ? currentStage.items.find(entry => entry.id === itemId) : currentStage;
      current.evidence = readJson(repoFile(proofFile));
      current.done = true;
      verifyChecklist(checklist, expected);
      fs.writeFileSync(temporary, `${JSON.stringify(checklist, null, 2)}\n`, { flag: 'wx' });
      temporaryCreated = true;
      fs.renameSync(temporary, checklistFile);
      temporaryCreated = false;
      console.log(`PASS ${target}: đã bật done=true sau khi kiểm bằng chứng.`);
    } finally {
      if (temporaryCreated) fs.unlinkSync(temporary);
      fs.closeSync(fd);
      fs.unlinkSync(writeLock);
    }
  }
  console.log(`PASS SHA-256: ${frozenFiles.length} file baseline V4.2.`);
  for (const stage of checklist.stages) {
    console.log(`${stage.id} done=${stage.done} | ${stage.items.filter(entry => entry.done).length}/${stage.items.length} mục đạt`);
  }
}

main();
