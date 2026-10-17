import test from 'node:test';
import assert from 'node:assert/strict';
import { classSearchQuery, tutorSearchQuery } from '../src/api/search-query.js';

const catalogs = { subjects: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Toán' },
  { id: '00000000-0000-4000-8000-000000000002', name: 'Tiếng Anh' }],
educationLevels: [{ id: '00000000-0000-4000-8000-000000000003', name: 'Lớp 9' }] };

test('Tutor search forwards server filters as catalog UUID CSV without client-page data', () => {
  assert.deepEqual(tutorSearchQuery({ query: '  Đại số  ', category: 'toan',
    selectedSubjects: ['Toán', catalogs.subjects[1].id], levels: ['Lớp 9'], format: 'Trực tuyến',
    maxPrice: '9007199254740993', sortBy: 'price' }, catalogs, 3), {
    q: 'Đại số', category: 'toan', disciplineIds: catalogs.subjects.map(item => item.id).join(','),
    educationLevelIds: catalogs.educationLevels[0].id, format: 'online',
    maxFee: '9007199254740993', sort: 'price_asc', page: 3, limit: 20,
  });
});

test('Tutor default query omits unsupported rating, availability, location and all sentinels', () => {
  assert.deepEqual(tutorSearchQuery({ query: ' ', category: 'all', selectedSubjects: [], levels: [],
    format: 'all', maxPrice: 'all', sortBy: 'rating', rating: 5, availability: ['Buổi tối'], radius: 5 }),
  { sort: 'recent', page: 1, limit: 20 });
});

test('Class search forwards exact fees, IDs, sort and canonical format to server', () => {
  assert.deepEqual(classSearchQuery({ query: ' Văn ', selectedSubjects: [catalogs.subjects[0].id],
    grade: catalogs.educationLevels[0].id, format: 'offline', minFee: '0', maxFee: '9223372036854775807',
    sort: 'fee', addressQuery: 'blocked location' }, catalogs, 2), {
    q: 'Văn', disciplineIds: catalogs.subjects[0].id, educationLevelIds: catalogs.educationLevels[0].id,
    format: 'in_person', minFee: '0', maxFee: '9223372036854775807', sort: 'price_desc', page: 2, limit: 20,
  });
});

test('Filter query replacement defaults back to page one and preserves decimal strings', () => {
  const initial = classSearchQuery({ minFee: 0, maxFee: 500000, sort: 'newest' }, catalogs, 7);
  const changed = classSearchQuery({ minFee: 0, maxFee: '150000', sort: 'newest' }, catalogs);
  assert.equal(initial.page, 7);
  assert.equal(changed.page, 1);
  assert.equal(changed.minFee, '0');
  assert.equal(changed.maxFee, '150000');
});

test('Query mapping does not mutate catalog or selections used by explicit DEMO filtering', () => {
  const filters = { query: 'Toán', selectedSubjects: ['Toán', 'Toán'], levels: ['Lớp 9'], category: 'all' };
  const before = structuredClone({ filters, catalogs });
  const params = tutorSearchQuery(filters, catalogs);
  assert.equal(params.disciplineIds, catalogs.subjects[0].id);
  assert.deepEqual({ filters, catalogs }, before);
  assert.deepEqual(classSearchQuery({}, {}), { sort: 'recent', page: 1, limit: 20 });
});
