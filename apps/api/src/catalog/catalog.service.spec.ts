import { describe, expect, it, vi } from 'vitest';
import { CatalogService } from './catalog.service.js';

describe('active catalog reads', () => {
  it.each([
    ['getDisciplines', 'disciplines', [{ sort_order: 'asc' }, { name: 'asc' }, { id: 'asc' }]],
    ['getEducationLevels', 'education_levels', [{ sort_order: 'asc' }, { id: 'asc' }]],
    ['getSkillLevels', 'skill_levels', [{ sort_order: 'asc' }, { id: 'asc' }]],
  ] as const)('%s resolves equal sort positions deterministically', async (method, model, orderBy) => {
    const findMany = vi.fn().mockResolvedValue([]);
    const service = new CatalogService({ [model]: { findMany } } as never);
    expect(await service[method]()).toEqual([]);
    expect(findMany).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ where: { is_active: true }, orderBy }));
    const select = findMany.mock.calls[0][0].select;
    expect(Object.keys(select)).not.toContain('created_by');
  });
});
