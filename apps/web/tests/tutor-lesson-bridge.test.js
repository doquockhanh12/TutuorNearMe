import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const readFeature = (relPath) =>
  readFileSync(new URL(`../src/features/${relPath}`, import.meta.url), 'utf8');

test('TutorTimetable wires API lesson modal to /tutor/classes/:lessonId and TutorClassDetail supports it', () => {
  const timetable = readFeature('tutor/TutorTimetable.jsx');
  const classDetail = readFeature('tutor/TutorClassDetail.jsx');
  const workspace = readFeature('tutor/TutorApiWorkspace.jsx');

  assert.match(
    timetable,
    /classDetailHref=\{isApiMode\(\) \? `\/tutor\/classes\/\$\{encodeURIComponent\(selectedLesson\.id\)\}` : undefined\}/,
  );
  assert.match(workspace, /relationshipId:\s*path\.split\('\/'\)\.at\(-1\)/);
  assert.match(classDetail, /const exactIdx = list\.findIndex\(\(l\) => l\.id === routeId\)/);
  assert.match(classDetail, /<LessonHomework key=\{`homework-\$\{currentLesson\.id\}`\} lessonId=\{currentLesson\.id\} role="tutor" \/>/);
  assert.match(classDetail, /<MeetingUrlEditor key=\{currentLesson\.id\} lesson=\{currentLesson\} save=\{saveLessonMeetingUrl\} \/>/);
  assert.match(classDetail, /<LessonCompletionPanel key=\{`completion-\$\{currentLesson\.id\}`\} lessonId=\{currentLesson\.id\} role="tutor" \/>/);
});

test('LessonDetailModal keeps single class-detail navigation CTA and avoids duplicate links', () => {
  const modal = readFeature('tutor/LessonDetailModal.jsx');

  const linkMatches = modal.match(/to=\{classDetailHref\}/g) || [];
  assert.equal(linkMatches.length, 1);
  assert.match(modal, /<Link[\s\S]*to=\{classDetailHref\}[\s\S]*>\s*Mở chi tiết lớp học\s*<\/Link>/);
  assert.match(modal, /<LessonLearningRecord[\s\S]*hasClassDetail=\{Boolean\(classDetailHref\)\}[\s\S]*showClassDetailLink=\{false\}/);
});

test('LessonLearningRecord removes API jargon and disabled fake CTA while preserving demo branch', () => {
  const record = readFeature('tutor/LessonLearningRecord.jsx');

  assert.equal(record.includes('chưa có API được duyệt'), false);
  assert.equal(record.includes('Tài liệu và bài tập · Chưa hỗ trợ'), false);
  assert.doesNotMatch(record, /if \(isApiMode\(\)\)[\s\S]*<Button disabled/);

  assert.match(record, /if \(isApiMode\(\)\)[\s\S]*quản lý tại trang chi tiết lớp học/);
  assert.match(record, /hasClassDetail[\s\S]*Mở chi tiết lớp học/);
  assert.match(record, /showClassDetailLink[\s\S]*to=\{classDetailHref\}/);

  // Demo branch remains intact
  assert.match(record, /Lưu tiến độ và tài liệu/);
  assert.match(record, /Hủy buổi dạy và chuyên cần/);
  assert.match(record, /Đánh giá hai chiều/);
});
