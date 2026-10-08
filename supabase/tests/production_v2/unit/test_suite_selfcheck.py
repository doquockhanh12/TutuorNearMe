"""No-DB self-checks for the new Python SQL scenario builder, stdlib only."""
import importlib.util
from pathlib import Path
import unittest

HERE = Path(__file__).resolve().parents[1]
SCRIPT = HERE / 'scripts' / 'test_v3_production_races.py'
spec = importlib.util.spec_from_file_location('pv2_races', SCRIPT)
module = importlib.util.module_from_spec(spec)
import sys
sys.modules[spec.name] = module
spec.loader.exec_module(module)


class ProductionV2SelfCheck(unittest.TestCase):
    def test_quote_escapes_quotes(self):
        self.assertEqual(module.quote("a'b"), "'a''b'")

    def test_actor_creation(self):
        u,a = module.uid(),module.uid()
        sql=module.actors((u,a,'tutor'))
        self.assertIn('INSERT INTO auth.users',sql)
        self.assertIn('INSERT INTO public.users',sql)
        self.assertIn(u,sql)

    def test_direct_accept_atomic(self):
        u=module.uid()
        f=dict(req=u,tutor=module.uid(),learner=module.uid(),slot=module.uid(),
               rss=module.uid(),base="TIMESTAMPTZ '2036-01-01 07:00:00+00'")
        sql=module.direct_accept(f,module.uid())
        self.assertTrue(sql.lstrip().startswith('BEGIN;'))
        self.assertIn('source_request_schedule_slot_id',sql)
        self.assertIn("status='accepted'",sql)
        self.assertTrue(sql.rstrip().endswith('COMMIT;'))

    def test_finance_hold_double_entry_and_injected_fault(self):
        sql=module.payout_hold_sql(module.uid(),module.uid(),module.uid(),'idem-test',inject_fault=True)
        self.assertIn("'payout_hold'",sql)
        self.assertIn('-100000',sql)
        self.assertIn('100000',sql)
        self.assertIn('SELECT 1/0;',sql)
        self.assertEqual(sql.count('COMMIT;'),1)

    def test_sql_test_suite_files(self):
        names={p.name for p in (HERE/'sql').glob('*.sql')}
        self.assertEqual(names,{
            '08_finance_atomicity.sql',
            '09_finance_retry_contract.sql',
            '10_provider_out_of_order.sql',
            '11_finance_policy_negative.sql'
        })
        for path in (HERE/'sql').glob('*.sql'):
            text=path.read_text()
            self.assertIn('ROLLBACK;',text)
            self.assertIn('BEGIN;',text)
            self.assertIn(r'\set ON_ERROR_STOP on',text)


if __name__ == '__main__':
    unittest.main()
