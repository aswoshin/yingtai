"""Offline checks for the self-hosted catalog and profile data."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import library
import personal


class CatalogTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name).resolve()
        rows = [dict(key=f'k{i}', title=f'Work {i}', author='One', publishedAt=1700000000000+i,
                     src='https://example.org/video.mp4') for i in range(100)]
        (root/'catalog.json').write_text(json.dumps(rows))
        with patch.object(library, 'MEDIA', root):
            self.lib = library.Library()
        self.addCleanup(self.lib.db.close)

    def test_bounded_work_and_pages(self):
        work = self.lib.work('k0')
        self.assertEqual(len(work['related']),12)
        self.assertTrue(work['more'])
        self.assertIsNone(self.lib.work('missing'))
        uid = work['item']['authorUid']
        first, second = self.lib.page(1), self.lib.page(2,creator=uid)
        self.assertEqual((first['total'],len(first['items']),second['items'][0]['key']),(100,48,'k51'))
        self.assertEqual(self.lib.page(1,query='WORK 99')['items'][0]['key'],'k99')
        self.assertEqual(self.lib.page(1,examples=True)['total'],3)
        self.assertEqual(self.lib.page(1,creator='missing')['total'],0)

    def test_rescan_exposes_only_complete_snapshots(self):
        def build():
            self.assertIs(library.index(), self.lib)
            raise ValueError('invalid catalog')
        with patch.object(library,'_INDEX',self.lib), patch.object(library,'Library',build):
            with self.assertRaises(ValueError):
                library.index(refresh=True)
            self.assertIs(library.index(),self.lib)


class PersonalTests(unittest.TestCase):
    def test_compact_and_delta_are_opt_in_and_owner_scoped(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(personal,'DATA',Path(tmp)):
            edit = dict(id='v1',kind='video',name='Work',save=True,delta=True)
            result = personal.favorites('one',edit)
            self.assertEqual(personal.favorites('one'),[result['item']])
            self.assertEqual(personal.favorites('one',compact=True),[dict(kind='video',id='v1')])
            self.assertEqual(personal.favorites('two',compact=True),[])
            self.assertEqual(personal.favorites('one',dict(edit,save=False)),dict(item=None))

    def test_history_refresh_and_clear(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(personal,'DATA',Path(tmp)):
            with personal.connect() as db:
                db.execute("INSERT INTO watches VALUES('one','sid','v',1,'Work','{}','[]',15,10,60,1700000000)")
            self.assertEqual(personal.overview('one')['videos'],1)
            with personal.connect() as db:
                self.assertTrue(db.execute('SELECT refreshed FROM preference_state').fetchone()[0])
            personal.change('one','clear')
            self.assertEqual(personal.overview('one')['videos'],0)
            with personal.connect() as db:
                self.assertIsNone(db.execute('SELECT refreshed FROM preference_state').fetchone()[0])
