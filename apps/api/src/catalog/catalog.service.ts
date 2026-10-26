// apps/api/src/catalog/catalog.service.ts

import { Injectable } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async getDisciplines() {
    return this.prisma.disciplines.findMany({
      where: {
        is_active: true,
      },
      select: {
        id: true,
        name: true,
        slug: true,
        level_scheme: true,
        supports_age_filter: true,
      },
      orderBy: [
        {
          sort_order: 'asc',
        },
        {
          name: 'asc',
        },
        { id: 'asc' },
      ],
    });
  }
  async getEducationLevels() {
    return this.prisma.education_levels.findMany({
        where: {
        is_active: true,
        },
        select: {
        id: true,
        parent_id: true,
        code: true,
        name: true,
        sort_order: true,
        is_selectable: true,
        },
        orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
    });
    }

    async getSkillLevels() {
        return this.prisma.skill_levels.findMany({
            where: {
            is_active: true,
            },
            select: {
            id: true,
            code: true,
            name: true,
            sort_order: true,
            },
            orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
        });
    }
}

