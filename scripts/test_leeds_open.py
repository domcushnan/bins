import datetime as dt
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from leeds_open import compile_data
from check_leeds_open import compare


class TestLeeds(unittest.TestCase):
    def test_filter(self):
        start=dt.date(2026,12,15)
        with TemporaryDirectory() as folder:
            p=Path(folder)
            (p/'premises.csv').write_text('1,\x00,1,TEST ROAD,,,LS1 1AA\n2,,2,TEST ROAD,,,LS1 1AA\n'
                '3,FLAT,3,TEST ROAD,,,LS1 1AB\n4,,4,TEST ROAD,,,LS1 1AC\n5,,5,TEST ROAD,,,LS1 1AD\n')
            with (p/'jobs.csv').open('w') as f:
                for i in range(13):
                    day=start+dt.timedelta(days=i*7)
                    for k in (1,2,3,4,99):
                        colour='BLACK' if (i+(k==2))%2 else 'GREEN'
                        f.write(f'{k},{colour},{day:%d/%m/%y}\n')
                f.write('4,BROWN,20/12/26\n1,GREEN,15/12/26\n')
            a=compile_data(p,start)
            self.assertEqual(json.loads(a['streets']),{'LS1 1AA':['TEST ROAD',{'1':0,'2':1}]})
            self.assertEqual(len(json.loads(a['schedules'])[0]),13)
            self.assertRaises(ValueError,compile_data,p,start+dt.timedelta(days=1))
            self.assertEqual(compare(a,a),dict(added=0,removed=0,changed=0))
            b=dict(a,streets=json.dumps({'LS1 1AA':['TEST ROAD',{'1':1,'3':1}]}))
            self.assertEqual(compare(a,b),dict(added=1,removed=1,changed=1))
