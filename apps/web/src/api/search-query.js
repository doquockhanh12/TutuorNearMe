const catalogIds = (selected = [], catalog = []) => [...new Set(catalog
  .filter(item => selected.includes(item.id) || selected.includes(item.name)).map(item => item.id))].join(',');
const formatValue = value => ({ online: 'online', 'Trực tuyến': 'online', Online: 'online',
  in_person: 'in_person', offline: 'in_person', 'Tại nhà': 'in_person' })[value];
const present = values => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined && value !== ''));

export function catalogSearchIntent(search) {
  const params = new URLSearchParams(search);
  const id = name => {
    const value = params.get(name);
    return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value || '') ? value.toLowerCase() : undefined;
  };
  const disciplineIds = id('disciplineId');
  const educationLevelIds = id('educationLevelId');
  return disciplineIds || educationLevelIds ? present({ disciplineIds, educationLevelIds, page: 1, limit: 20 }) : null;
}

export function tutorSearchQuery(filters, catalogs = {}, page = 1) {
  return present({ q: filters.query?.trim(), category: filters.category !== 'all' ? filters.category : undefined,
    disciplineIds: catalogIds(filters.selectedSubjects, catalogs.subjects),
    educationLevelIds: catalogIds(filters.levels, catalogs.educationLevels), format: formatValue(filters.format),
    maxFee: filters.maxPrice !== 'all' && filters.maxPrice !== '' && filters.maxPrice != null ? String(filters.maxPrice) : undefined,
    maxDistanceKm: formatValue(filters.format) !== 'online' && filters.maxDistanceKm ? String(filters.maxDistanceKm) : undefined,
    sort: filters.sortBy === 'distance' ? 'distance_asc' : filters.sortBy === 'price' ? 'price_asc' : 'recent', page, limit: 20 });
}

export function classSearchQuery(filters, catalogs = {}, page = 1) {
  return present({ q: filters.query?.trim(), disciplineIds: catalogIds(filters.selectedSubjects, catalogs.subjects),
    educationLevelIds: catalogIds(filters.grade ? [filters.grade] : [], catalogs.educationLevels),
    format: formatValue(filters.format), minFee: filters.minFee != null ? String(filters.minFee) : undefined,
    maxFee: filters.maxFee != null ? String(filters.maxFee) : undefined,
    maxDistanceKm: formatValue(filters.format) !== 'online' && filters.maxDistanceKm ? String(filters.maxDistanceKm) : undefined,
    sort: filters.sort === 'distance' ? 'distance_asc' : filters.sort === 'fee' ? 'price_desc' : 'recent', page, limit: 20 });
}
