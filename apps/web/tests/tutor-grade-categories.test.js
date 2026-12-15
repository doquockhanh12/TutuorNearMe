import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TUTOR_GRADE_CATEGORIES,
  countSelectedInCategory,
  resolveTutorGradeCategories,
  selectGradeCategory,
  summarizeSelectedGrades,
  toggleCategoryAllGrades,
  toggleSingleGrade,
} from '../src/features/tutor/tutorGradeCategories.js';

test('TGC-01: defines exactly 6 top-level categories in the exact required order', () => {
  assert.equal(TUTOR_GRADE_CATEGORIES.length, 6);
  assert.deepEqual(
    TUTOR_GRADE_CATEGORIES.map((c) => c.label),
    ['Mầm non', 'Cấp 1', 'Cấp 2', 'Cấp 3', 'Đại học', 'Người đi làm'],
  );
  assert.deepEqual(
    TUTOR_GRADE_CATEGORIES.find((c) => c.id === 'cap-1').grades,
    ['Lớp 1', 'Lớp 2', 'Lớp 3', 'Lớp 4', 'Lớp 5'],
  );
  assert.deepEqual(
    TUTOR_GRADE_CATEGORIES.find((c) => c.id === 'cap-2').grades,
    ['Lớp 6', 'Lớp 7', 'Lớp 8', 'Lớp 9'],
  );
  assert.deepEqual(
    TUTOR_GRADE_CATEGORIES.find((c) => c.id === 'cap-3').grades,
    ['Lớp 10', 'Lớp 11', 'Lớp 12'],
  );
});

test('University year choices retain their API names and resolve only to their own IDs', () => {
  const levels = [
    { id: 'parent', name: 'Đại học', is_selectable: false },
    { id: 'first', name: 'Năm 1', code: 'UNIVERSITY_YEAR_1' },
    { id: 'second', name: 'Năm 2' },
    { id: 'adult', name: 'Người đi làm' },
  ];
  const categories = resolveTutorGradeCategories(levels, true);
  const { selectedGrades } = selectGradeCategory({ categoryId: 'dai-hoc', categories });
  assert.deepEqual(selectedGrades, ['Năm 1', 'Năm 2']);
  assert.deepEqual(levels.filter(level => selectedGrades.includes(level.name)).map(level => level.id), ['first', 'second']);
  assert.deepEqual(categories.find(cat => cat.id === 'nguoi-di-lam').grades, ['Người đi làm']);
});

test('TGC-02: clicking a category for the first time expands it and pre-checks all its grades', () => {
  const step1 = selectGradeCategory({
    expandedCategoryId: null,
    selectedGrades: [],
    categoryId: 'cap-1',
  });
  assert.equal(step1.expandedCategoryId, 'cap-1');
  assert.deepEqual(step1.selectedGrades, ['Lớp 1', 'Lớp 2', 'Lớp 3', 'Lớp 4', 'Lớp 5']);
});

test('TGC-03: clicking a pre-checked grade unchecks only that grade; clicking again re-checks it', () => {
  const initial = selectGradeCategory({
    expandedCategoryId: null,
    selectedGrades: [],
    categoryId: 'cap-1',
  });
  const afterUncheck = toggleSingleGrade({
    selectedGrades: initial.selectedGrades,
    gradeName: 'Lớp 3',
  });
  assert.deepEqual(afterUncheck, ['Lớp 1', 'Lớp 2', 'Lớp 4', 'Lớp 5']);

  const afterRecheck = toggleSingleGrade({
    selectedGrades: afterUncheck,
    gradeName: 'Lớp 3',
  });
  assert.deepEqual(afterRecheck, ['Lớp 1', 'Lớp 2', 'Lớp 3', 'Lớp 4', 'Lớp 5']);
});

test('TGC-04: switching to Cap 2 collapses Cap 1, pre-checks Cap 2, and preserves Cap 1 picks', () => {
  const cap1Open = selectGradeCategory({
    expandedCategoryId: null,
    selectedGrades: [],
    categoryId: 'cap-1',
  });
  const customCap1 = toggleSingleGrade({
    selectedGrades: cap1Open.selectedGrades,
    gradeName: 'Lớp 2',
  });

  const cap2Open = selectGradeCategory({
    expandedCategoryId: cap1Open.expandedCategoryId,
    selectedGrades: customCap1,
    categoryId: 'cap-2',
  });
  assert.equal(cap2Open.expandedCategoryId, 'cap-2', 'Cap 1 must collapse when Cap 2 opens');
  assert.deepEqual(cap2Open.selectedGrades, [
    'Lớp 1', 'Lớp 3', 'Lớp 4', 'Lớp 5',
    'Lớp 6', 'Lớp 7', 'Lớp 8', 'Lớp 9',
  ]);
  assert.equal(countSelectedInCategory(cap2Open.selectedGrades, TUTOR_GRADE_CATEGORIES[1]), 4);
  assert.equal(countSelectedInCategory(cap2Open.selectedGrades, TUTOR_GRADE_CATEGORIES[2]), 4);

  // Re-opening Cap 1 preserves custom 4/5 selection (does NOT re-check Lop 2)
  const backToCap1 = selectGradeCategory({
    expandedCategoryId: cap2Open.expandedCategoryId,
    selectedGrades: cap2Open.selectedGrades,
    categoryId: 'cap-1',
  });
  assert.equal(backToCap1.expandedCategoryId, 'cap-1');
  assert.ok(!backToCap1.selectedGrades.includes('Lớp 2'));

  // Clicking the currently expanded category collapses it while keeping selections
  const collapsed = selectGradeCategory({
    expandedCategoryId: backToCap1.expandedCategoryId,
    selectedGrades: backToCap1.selectedGrades,
    categoryId: 'cap-1',
  });
  assert.equal(collapsed.expandedCategoryId, null);
  assert.equal(collapsed.selectedGrades.length, 8);
});

test('TGC-05: toggleCategoryAllGrades clears/restores a single category and API bucketing keeps server names', () => {
  const afterCap1 = selectGradeCategory({ expandedCategoryId: null, selectedGrades: [], categoryId: 'cap-1' });
  const cleared = toggleCategoryAllGrades({ selectedGrades: afterCap1.selectedGrades, categoryId: 'cap-1' });
  assert.deepEqual(cleared, []);

  const restored = toggleCategoryAllGrades({ selectedGrades: cleared, categoryId: 'cap-1' });
  assert.deepEqual(restored, ['Lớp 1', 'Lớp 2', 'Lớp 3', 'Lớp 4', 'Lớp 5']);
  assert.equal(summarizeSelectedGrades(restored), 'Cấp 1 (5/5)');

  const apiLevels = [
    { id: '1', name: 'Mầm non', is_selectable: true },
    { id: '2', name: 'Lớp 1', is_selectable: true },
    { id: '3', name: 'Lớp 2', is_selectable: true },
    { id: '4', name: 'Lớp 6', is_selectable: true },
    { id: '5', name: 'Lớp 10', is_selectable: true },
    { id: '6', name: 'Đại học', is_selectable: true },
    { id: '7', name: 'Người đi làm', is_selectable: true },
  ];
  const resolved = resolveTutorGradeCategories(apiLevels, true);
  assert.equal(resolved.length, 6);
  assert.deepEqual(resolved.find((c) => c.id === 'mam-non').grades, ['Mầm non']);
  assert.deepEqual(resolved.find((c) => c.id === 'cap-1').grades, ['Lớp 1', 'Lớp 2']);
  assert.deepEqual(resolved.find((c) => c.id === 'nguoi-di-lam').grades, ['Người đi làm']);
});
