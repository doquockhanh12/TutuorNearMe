export const TUTOR_GRADE_CATEGORIES = [
  {
    id: 'mam-non',
    label: 'Mầm non',
    grades: ['Lớp Mầm', 'Lớp Chồi', 'Lớp Lá'],
  },
  {
    id: 'cap-1',
    label: 'Cấp 1',
    grades: ['Lớp 1', 'Lớp 2', 'Lớp 3', 'Lớp 4', 'Lớp 5'],
  },
  {
    id: 'cap-2',
    label: 'Cấp 2',
    grades: ['Lớp 6', 'Lớp 7', 'Lớp 8', 'Lớp 9'],
  },
  {
    id: 'cap-3',
    label: 'Cấp 3',
    grades: ['Lớp 10', 'Lớp 11', 'Lớp 12'],
  },
  {
    id: 'dai-hoc',
    label: 'Đại học',
    grades: ['Đại học năm 1', 'Đại học năm 2', 'Đại học năm 3', 'Đại học năm 4'],
  },
  {
    id: 'nguoi-di-lam',
    label: 'Người đi làm',
    grades: ['Người đi làm (Cơ bản)', 'Người đi làm (Chuyên sâu)'],
  },
];

function classifyApiEducationLevel({ name, code }) {
  const lower = String(name || '').trim().toLowerCase();
  if (/^UNIVERSITY_YEAR_\d+$/.test(code) || /^năm\s+\d+$/.test(lower)) return 'dai-hoc';
  if (/mầm non|nhà trẻ|chồi|lá|mẫu giáo/.test(lower)) return 'mam-non';
  if (/tiểu học|cấp 1|\blớp\s*[1-5]\b/.test(lower)) return 'cap-1';
  if (/thcs|cấp 2|\blớp\s*[6-9]\b/.test(lower)) return 'cap-2';
  if (/thpt|cấp 3|\blớp\s*1[0-2]\b/.test(lower)) return 'cap-3';
  if (/đại học|cao đẳng|sinh viên/.test(lower)) return 'dai-hoc';
  if (/người đi làm|đi làm|chuyên sâu|công sở|người lớn/.test(lower)) return 'nguoi-di-lam';
  return 'nguoi-di-lam';
}

export function resolveTutorGradeCategories(apiEducationLevels = [], isApi = false) {
  if (!isApi) return TUTOR_GRADE_CATEGORIES;
  const selectable = (apiEducationLevels || []).filter((level) => level && level.is_selectable !== false && level.name);
  if (!selectable.length) return TUTOR_GRADE_CATEGORIES;

  const grouped = new Map(TUTOR_GRADE_CATEGORIES.map((cat) => [cat.id, []]));
  for (const level of selectable) {
    const bucketId = classifyApiEducationLevel(level);
    const list = grouped.get(bucketId);
    if (list && !list.includes(level.name)) list.push(level.name);
  }

  return TUTOR_GRADE_CATEGORIES.map((cat) => ({
    ...cat,
    grades: grouped.get(cat.id)?.length ? grouped.get(cat.id) : cat.grades,
  }));
}

function sortByCategoryOrder(grades, categories) {
  const order = new Map();
  let idx = 0;
  for (const cat of categories) {
    for (const g of cat.grades) {
      if (!order.has(g)) order.set(g, idx++);
    }
  }
  return [...new Set(grades)].sort((a, b) => (order.get(a) ?? 9999) - (order.get(b) ?? 9999));
}

export function selectGradeCategory({
  expandedCategoryId = null,
  selectedGrades = [],
  categoryId,
  categories = TUTOR_GRADE_CATEGORIES,
}) {
  const target = categories.find((cat) => cat.id === categoryId);
  if (!target) return { expandedCategoryId, selectedGrades };

  if (expandedCategoryId === categoryId) {
    return {
      expandedCategoryId: null,
      selectedGrades,
    };
  }

  const hasAnySelectedInTarget = target.grades.some((g) => selectedGrades.includes(g));
  const nextSelected = hasAnySelectedInTarget
    ? selectedGrades
    : sortByCategoryOrder([...selectedGrades, ...target.grades], categories);

  return {
    expandedCategoryId: categoryId,
    selectedGrades: nextSelected,
  };
}

export function toggleSingleGrade({
  selectedGrades = [],
  gradeName,
  categories = TUTOR_GRADE_CATEGORIES,
}) {
  if (!gradeName) return selectedGrades;
  const exists = selectedGrades.includes(gradeName);
  const next = exists
    ? selectedGrades.filter((item) => item !== gradeName)
    : [...selectedGrades, gradeName];
  return sortByCategoryOrder(next, categories);
}

export function toggleCategoryAllGrades({
  selectedGrades = [],
  categoryId,
  categories = TUTOR_GRADE_CATEGORIES,
}) {
  const target = categories.find((cat) => cat.id === categoryId);
  if (!target) return selectedGrades;
  const hasAny = target.grades.some((g) => selectedGrades.includes(g));
  const next = hasAny
    ? selectedGrades.filter((g) => !target.grades.includes(g))
    : [...selectedGrades, ...target.grades];
  return sortByCategoryOrder(next, categories);
}

export function countSelectedInCategory(selectedGrades = [], category) {
  if (!category?.grades?.length) return 0;
  return category.grades.filter((g) => selectedGrades.includes(g)).length;
}

export function summarizeSelectedGrades(selectedGrades = [], categories = TUTOR_GRADE_CATEGORIES) {
  if (!selectedGrades.length) return '';
  const parts = [];
  const matched = new Set();
  for (const cat of categories) {
    const picked = cat.grades.filter((g) => selectedGrades.includes(g));
    if (!picked.length) continue;
    picked.forEach((g) => matched.add(g));
    if (picked.length === cat.grades.length) {
      parts.push(`${cat.label} (${picked.length}/${cat.grades.length})`);
    } else {
      parts.push(picked.join(', '));
    }
  }
  const leftovers = selectedGrades.filter((g) => !matched.has(g));
  if (leftovers.length) parts.push(leftovers.join(', '));
  return parts.join(' · ');
}
