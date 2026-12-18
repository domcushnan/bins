import tempfile, unittest
from unittest.mock import patch
from north_check import P,action,atomic,dt,json,run,summary

class Check(unittest.TestCase):
    def setUp(self):
        self.day=dt.date(2026,12,18)
        self.groups={('1A','Tuesday',i,1797897600000,1797897600000,1797897600000,1797897600000):3500 for i in range(20)}

    def test_group_order_and_membership(self):
        a=summary(self.groups,self.day)
        self.assertEqual(a,summary(dict(reversed(list(self.groups.items()))),self.day))
        self.groups[next(iter(self.groups))]+=1
        self.assertNotEqual(a,summary(self.groups,self.day))

    def test_stale_and_truncated(self):
        with self.assertRaises(ValueError):summary(self.groups,self.day+dt.timedelta(days=90))
        with self.assertRaises(ValueError):summary({},self.day)

    def test_changed_and_periodic(self):
        state=dict(digest='a',built='2026-12-13')
        self.assertEqual(action(state,dict(digest='b'),self.day),'changed')
        self.assertEqual(action(state,state,self.day),'recheck membership')
        self.assertEqual(action(state,state,self.day-dt.timedelta(days=1)),'unchanged')

    def test_incomplete_build_keeps_prior_candidate(self):
        with tempfile.TemporaryDirectory() as tmp:
            store=P(tmp)
            prior=dict(digest='a',built='2026-12-13')
            atomic(store/'state.json',prior)
            atomic(store/'candidate.json',dict(good=True))
            (store/'uprn.zip').write_bytes(b'')
            with patch('north_check.aggregate',return_value=dict(digest='b')),patch('north_check.OS_HASH','d41d8cd98f00b204e9800998ecf8427e'),patch('north_check.subprocess.run'),self.assertRaises(ValueError):
                run(store,self.day)
            self.assertTrue(json.loads((store/'candidate.json').read_text())['good'])
            self.assertEqual(json.loads((store/'state.json').read_text()),prior)

if __name__=='__main__':unittest.main()
