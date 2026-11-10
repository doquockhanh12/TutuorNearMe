import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { it, expect } from 'vitest';
it('admits existing adjudication receipts, preserving old kinds and rejecting unknown commands', async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "CREATE TABLE public.core_api_mutation_receipts(operation_kind text CONSTRAINT core_api_mutation_receipts_operation_kind_check CHECK(operation_kind IN ('lesson.workflow','appeal_create')))",
    );
    await db.exec(
      readFileSync(
        new URL(
          '../../../../supabase/migrations/20261107123500_attendance_adjudication_receipts.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    for (const kind of [
      'lesson.workflow',
      'appeal_create',
      'lesson.attendance-decision',
      'lesson.attendance-appeal',
      'lesson.no-show-decision',
      'lesson.no-show-appeal',
      'tutor.class.evaluate',
    ])
      await db.query(
        'INSERT INTO public.core_api_mutation_receipts VALUES($1)',
        [kind],
      );
    await expect(
      db.query(
        "INSERT INTO public.core_api_mutation_receipts VALUES('arbitrary.finance.credit')",
      ),
    ).rejects.toMatchObject({ code: '23514' });
  } finally {
    await db.close();
  }
}, 20000);
