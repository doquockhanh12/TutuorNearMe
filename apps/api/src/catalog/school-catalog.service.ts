import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AdminSchoolCatalogQueryDto } from './admin-school-catalog.dto.js';
import { schoolGroups, type SchoolCatalogQueryDto, type SchoolLevel } from './school-catalog-query.dto.js';

type SchoolCatalogLeaf = {
  schoolId: string;
  schoolCode: string | null;
  schoolName: string;
  schoolLevels: SchoolLevel[];
  schoolType: 'PUBLIC' | 'PRIVATE';
  administrativeArea: string;
  revision: number;
};

export type SchoolCatalogRow = SchoolCatalogLeaf & {
  status: 'active' | 'archived';
  sourceRef: string;
  aliases: string[];
  successorId: string | null;
};

const schoolCatalogLeafProjection = Prisma.sql`
  id AS "schoolId", school_code AS "schoolCode", school_name AS "schoolName", school_levels AS "schoolLevels",
  school_type AS "schoolType", administrative_area AS "administrativeArea", revision`;

export const schoolCatalogProjection = Prisma.sql`${schoolCatalogLeafProjection},
  status, source_ref AS "sourceRef", aliases, successor_id AS "successorId"`;

@Injectable()
export class SchoolCatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async listSelectable(query: SchoolCatalogQueryDto) {
    const rows = await this.list<SchoolCatalogLeaf>(this.prisma, query, schoolCatalogLeafProjection, 'active');
    return this.page(query, rows.map(school => ({ ...school, isSelectable: true })));
  }

  async listForAdmin(tx: Prisma.TransactionClient, query: AdminSchoolCatalogQueryDto) {
    const rows = await this.list<SchoolCatalogRow>(tx, query, schoolCatalogProjection, query.status, query.schoolId);
    return this.page(query, rows.map(school => ({ ...school, isSelectable: school.status === 'active' })));
  }

  private list<T>(db: Pick<Prisma.TransactionClient, '$queryRaw'>,
    { page, limit, group, administrativeArea, q }: SchoolCatalogQueryDto,
    projection: Prisma.Sql, status?: SchoolCatalogRow['status'], schoolId?: string) {
    return db.$queryRaw<T[]>`
      SELECT ${projection}
      FROM tnm_private.school_catalog
      WHERE (${status ?? null}::text IS NULL OR status = ${status ?? null}::text)
        AND (${schoolId ?? null}::uuid IS NULL OR id = ${schoolId ?? null}::uuid)
        AND (${group ?? null}::text IS NULL OR ${group ?? null}::text = ANY(school_levels))
        AND (${administrativeArea ?? null}::text IS NULL OR lower(administrative_area) = lower(${administrativeArea ?? null}::text))
        AND (${q ?? null}::text IS NULL
          OR strpos(lower(school_name), lower(${q ?? null}::text)) > 0
          OR strpos(lower(school_code), lower(${q ?? null}::text)) > 0
          OR EXISTS (SELECT 1 FROM unnest(aliases) AS alias(name) WHERE strpos(lower(alias.name), lower(${q ?? null}::text)) > 0))
      ORDER BY school_name, id
      LIMIT ${limit + 1}::int OFFSET ${(page - 1) * limit}::int`;
  }

  private page<T>({ page, limit }: SchoolCatalogQueryDto, rows: T[]) {
    return {
      data: rows.slice(0, limit),
      meta: { page, limit, hasMore: rows.length > limit },
      groups: schoolGroups,
    };
  }
}
