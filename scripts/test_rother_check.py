import datetime as dt
import unittest
from rother_check import parse_events, offered_index, due

BODY = """Refuse: Wednesday 23rd December
Recycling: Saturday 2nd January
Food Waste: Thursday 24th December 2026"""
TODAY = dt.date(2026, 12, 19)


class RotherTest(unittest.TestCase):
    def test_due_after_first_collection_day(self):
        copy = dict(events=parse_events(BODY, TODAY))
        self.assertFalse(due(copy, dt.date(2026, 12, 23)))
        self.assertTrue(due(copy, dt.date(2026, 12, 24)))
        self.assertTrue(due(dict(events=[]), TODAY))
        self.assertTrue(due({}, TODAY))

    def test_rollover(self):
        self.assertEqual(parse_events(BODY, TODAY), [
            ['2026-12-23', 'general'], ['2026-12-24', 'food'], ['2027-01-02', 'recycling']])

    def test_stop_on_ambiguous_data(self):
        for body in (BODY.replace('Saturday', 'Sunday'), BODY.replace('2026', '2027'),
                     BODY + '\nGarden Waste: Saturday 2nd January', BODY + BODY,
                     BODY.replace('Recycling:', ''), BODY.replace('January', 'July')):
            with self.subTest(body=body), self.assertRaises(ValueError):
                parse_events(body, TODAY)
        with self.assertRaises(ValueError):
            parse_events(BODY, dt.date(2026, 12, 25))

    def test_match_all_fields_and_reject_duplicate(self):
        home = ('1', 'Example Road', 'test')
        offer = ('test', '1 EXAMPLE ROAD, TEST TOWN, AA1 1AA')
        self.assertEqual(offered_index([('', ''), offer], home, 'AA1 1AA'), 1)
        for options in ([offer, offer], [('other', offer[1])],
                        [('test', '1 Example Road East, AA1 1AA')],
                        [('test', '11 Example Road, AA1 1AA')],
                        [('test', '1 Example Road, AA1 1AB')]):
            with self.assertRaises(ValueError):
                offered_index(options, home, 'AA1 1AA')

    def test_all_nine_stored_labels_still_match(self):
        from rother_check import sources
        targets = list(sources())
        self.assertEqual(len(targets), 9)
        for _, previous, _, label in targets:
            self.assertEqual(previous['label'], label)
