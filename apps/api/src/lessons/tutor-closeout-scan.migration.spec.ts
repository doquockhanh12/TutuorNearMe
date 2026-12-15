import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = (name: string) =>
  readFileSync(new URL(`../../../../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');

it('skips unrelated closeouts only after checking the active tutor and keeps the original calculation', async () => {
  const db = new PGlite();
  const tutor = '10000000-0000-4000-8000-000000000001';
  const other = '10000000-0000-4000-8000-000000000002';
  const request = '10000000-0000-4000-8000-000000000003';
  const query = 'SELECT * FROM tnm_private.tutor_class_closeout_facts($1::uuid,$2::uuid)';
  const body = async () => (await db.query<{ source: string }>(
    "SELECT replace(prosrc, chr(13), '') AS source FROM pg_proc WHERE oid='tnm_private.tutor_class_closeout_facts(uuid,uuid)'::regprocedure",
  )).rows[0].source;
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin; CREATE ROLE tnm_backend;
      CREATE SCHEMA tnm_private;
      CREATE TABLE public.users(id uuid, role text, status text);
      CREATE TABLE public.tutor_profiles(id uuid, user_id uuid);
      CREATE TABLE public.tutoring_requests(id uuid, tutor_id uuid);
      CREATE TABLE tnm_private.class_financial_closeouts(request_id uuid);
      INSERT INTO public.users VALUES ('${tutor}', 'tutor', 'active'), ('${other}', 'tutor', 'active');
      INSERT INTO public.tutor_profiles VALUES ('${other}', '${other}');
      INSERT INTO public.tutoring_requests VALUES ('${request}', '${other}');
      INSERT INTO tnm_private.class_financial_closeouts VALUES ('${request}');
    `);
    await db.exec(migration('20261211110000_tutor_expected_teaching_income'));
    const original = await body();
    await db.exec(migration('20261215111000_skip_empty_tutor_closeout_scan'));
    const revised = await body();
    expect(revised.slice(revised.indexOf('RETURN QUERY'))).toBe(original.slice(original.indexOf('RETURN QUERY')));
    await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [tutor]);
    await expect(db.query(query, [other, null])).rejects.toMatchObject({ code: '42501' });
    expect((await db.query(query, [tutor, null])).rows).toEqual([]);
    expect((await db.query(query, [tutor, request])).rows).toEqual([]);
    await db.query("UPDATE public.users SET status='suspended' WHERE id=$1", [tutor]);
    await expect(db.query(query, [tutor, null])).rejects.toMatchObject({ code: '42501' });
  } finally { await db.close(); }
}, 20_000);
