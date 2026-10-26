import { describe, expect, it } from 'vitest';
// @ts-expect-error Audit tooling stays executable as plain Node ESM.
import { argumentTypes, equivalentNativeType, normalizeSql, prismaModels, splitSql } from './database-conformance-audit.mjs';

describe('read-only database audit parsers', () => {
  it('splits statements without executing strings, function bodies or nested comments', () => {
    expect(splitSql("-- ignored;\nBEGIN; SELECT 'semi;colon', '\\'; /* outer /* inner */ comment */ CREATE FUNCTION public.x() RETURNS void AS $body$ BEGIN PERFORM 'x;y'; END $body$ LANGUAGE plpgsql; COMMIT;")).toHaveLength(4);
    expect(splitSql("SELECT E'it\\'s;quoted'; SELECT 'it''s;quoted';")).toHaveLength(2);
    expect(() => splitSql('SELECT $body$unterminated')).toThrow('Unterminated');
    expect(() => splitSql('SELECT 1; /* unterminated')).toThrow('Unterminated');
  });
  it('removes only comments and transaction wrapper statements from history fingerprints', () => {
    expect(normalizeSql('BEGIN; --comment\n SELECT 1; COMMIT;')).toEqual(['SELECT 1']);
    expect(normalizeSql("SELECT '-- literal';")).toEqual(["SELECT '-- literal'"]);
  });
  it('matches PostgreSQL identity argument types while respecting defaults and numeric commas', () => {
    expect(argumentTypes("p_id uuid,p_at timestamptz,p_amount numeric(12,2), p_body jsonb DEFAULT '{\"x\":1,\"y\":2}'::jsonb"))
      .toEqual(['uuid','timestamp with time zone','numeric(12,2)','jsonb']);
    expect(argumentTypes('uuid, timestamp with time zone, integer, boolean')).toEqual(['uuid','timestamp with time zone','integer','boolean']);
    expect(argumentTypes('')).toEqual([]);
  });
  it('recognizes default timestamp precision without hiding length or numeric precision drift', () => {
    expect(equivalentNativeType('timestamp(6) with time zone','timestamp with time zone')).toBe(true);
    expect(equivalentNativeType('character varying(150)','character varying(200)')).toBe(false);
    expect(equivalentNativeType('numeric(9,6)','numeric(9,2)')).toBe(false);
  });
  it('maps model/table/column names and excludes relation fields from column comparisons', () => {
    const source = `model Owner {
  id String @id @db.Uuid
  name String? @map("display_name") @db.VarChar(150)
  profile Profile?
  @@index([name], map: "owner_name_idx")
  @@map("users")
  @@schema("public")
}
model Profile {
  id String @id
  @@schema("public")
}`;
    const model = prismaModels(source)[0];
    expect(model).toMatchObject({ model: 'Owner', table: 'users', schema: 'public', namedIndexes: ['owner_name_idx'] });
    expect(model.fields).toEqual([{ name: 'id', type: 'String', nullable: false, array: false, native: 'Uuid', nativeArguments: undefined },
      { name: 'display_name', type: 'String', nullable: true, array: false, native: 'VarChar', nativeArguments: '150' }]);
  });
});
