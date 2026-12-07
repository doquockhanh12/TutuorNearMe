import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyFrozen } from './verify-v4.3.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const repo = fs.realpathSync(path.resolve(directory, '../../..'));
const checklistFile = path.join(directory, 'checklist-v4.3.json');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
verifyFrozen();
const template = read(path.join(directory, 'checklist-template.json'));

function repoFile(relative) {
  assert(typeof relative === 'string' && relative.trim() && !path.isAbsolute(relative), 'Cần đường dẫn bằng chứng tương đối từ gốc repo.');
  const file = fs.realpathSync(path.resolve(repo, relative));
  const contained = path.relative(repo, file);
  assert(contained && contained !== '..' && !contained.startsWith(`..${path.sep}`) && !path.isAbsolute(contained), 'Bằng chứng ngoài repo.');
  const stat = fs.statSync(file);
  assert(stat.isFile() && stat.size > 0, 'Bằng chứng rỗng hoặc không phải file.');
  return file;
}

function verify(checklist) {
  const reports = new Map();
  function evidenceOf(entry, label) {
    assert.equal(typeof entry.done, 'boolean', `${label} cần boolean done.`);
    if (!entry.done) {
      assert.equal(entry.evidence, null, `${label} chưa đạt.`);
      return;
    }
    const result = entry.evidence;
    assert(result?.accepted === true && typeof result.build === 'string' && result.build.trim(), `${label} thiếu xác nhận hoặc bản dựng.`);
    repoFile(result.criteria);
    if (!entry.tests?.length) return;
    assert(Array.isArray(result.reports) && result.reports.length > 0, `${label} thiếu báo cáo.`);
    const passed = new Set();
    for (const reference of result.reports) {
      if (!reports.has(reference)) reports.set(reference, read(repoFile(reference)));
      const report = reports.get(reference);
      assert(report.status === 'PASS' && report.build === result.build && typeof report.runId === 'string' && report.runId.trim(), `${label} thiếu PASS, run ID hoặc báo cáo cùng build.`);
      assert(report.tests && typeof report.tests === 'object' && !Array.isArray(report.tests), `${label} thiếu kết quả theo ID.`);
      const results = Object.entries(report.tests);
      assert(results.length && results.every(([, status]) => status === 'PASS'), `${label} còn kết quả chưa PASS.`);
      for (const [id] of results) passed.add(id);
    }
    assert.deepEqual(entry.tests.filter(id => !passed.has(id)), [], `${label} thiếu kết quả bắt buộc.`);
  }

  const { stages, ...metadata } = checklist;
  const { stages: expectedStages, ...expectedMetadata } = template;
  assert.deepEqual(metadata, expectedMetadata);
  assert.equal(stages.length, expectedStages.length);
  for (const [position, stage] of stages.entries()) {
    const { items, done, evidence, ...stagePlan } = stage;
    const { items: expectedItems, done: _done, evidence: _evidence, ...expectedStagePlan } = expectedStages[position];
    assert.deepEqual(stagePlan, expectedStagePlan);
    assert.equal(items.length, expectedItems.length);
    for (const [index, entry] of items.entries()) {
      const { done: _entryDone, evidence: _entryEvidence, ...plan } = entry;
      const { done: _expectedDone, evidence: _expectedEvidence, ...expectedPlan } = expectedItems[index];
      assert.deepEqual(plan, expectedPlan, `${stage.id}/${entry.id} lệch baseline.`);
      evidenceOf(entry, `${stage.id}/${entry.id}`);
    }
    evidenceOf(stage, stage.id);
    if (done) {
      assert(items.every(entry => entry.done && entry.evidence.build === evidence.build), `${stage.id} còn mục chưa đạt hoặc khác build.`);
      assert(stage.requires.every(id => stages.some(entry => entry.id === id && entry.done)), `${stage.id} còn lát phụ thuộc chưa đạt.`);
    }
  }
}

const [mode, target, proof, extra] = process.argv.slice(2);
assert(!extra && ((!mode && !target && !proof) || (mode === '--list' && target && !proof) || (mode === '--complete' && target && proof)),
  'node track-v4.3.mjs [--list S1[/ID] | --complete S1[/ID] proof.json]');
function select(checklist) {
  const [slice, id, extra] = target.split('/');
  const stage = checklist.stages.find(row => row.id === slice);
  const entry = id ? stage?.items.find(row => row.id === id) : stage;
  assert(entry && !extra, `Không tìm thấy ${target}.`);
  return entry;
}

const checklist = read(checklistFile);
verify(checklist);
if (mode === '--list') {
  const entry = select(checklist);
  if (entry.items) for (const item of entry.items) console.log(`${item.done} | ${item.id} | ${item.title}`);
  else console.log(JSON.stringify(entry, null, 2));
} else if (mode === '--complete') {
  const lock = path.join(directory, '.checklist-update.lock');
  const temporary = path.join(directory, `.checklist-${process.pid}.json`);
  const handle = fs.openSync(lock, 'wx');
  try {
    const pending = read(checklistFile);
    Object.assign(select(pending), { done: true, evidence: read(repoFile(proof)) });
    verify(pending);
    fs.writeFileSync(temporary, `${JSON.stringify(pending, null, 2)}\n`, { flag: 'wx' });
    fs.renameSync(temporary, checklistFile);
    console.log(`PASS ${target} · V4.3.`);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    fs.closeSync(handle);
    fs.unlinkSync(lock);
  }
} else {
  console.log('PASS SHA-256 · V4.3 và V4.2.');
  for (const stage of checklist.stages) console.log(`${stage.id} done=${stage.done} | ${stage.items.filter(item => item.done).length}/${stage.items.length}`);
}
