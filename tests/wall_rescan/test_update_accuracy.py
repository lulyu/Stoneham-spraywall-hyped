import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import cv2
import numpy as np

from tools.wall_rescan.residual_scan import seeds, patches
from tools.wall_rescan.refine_update import refine, simple
from tools.wall_rescan.update_wall import update


class UpdateAccuracyTests(unittest.TestCase):
    def setUp(self):
        self.image = np.full((600, 800, 3), 130, dtype=np.uint8)
        self.reference = self.image.copy()
        self.coverage = np.full((600, 800), 255, dtype=np.uint8)
        self.image[120:180, 160:240] = (0, 20, 245)
        self.poly = [[.2, .2], [.3, .2], [.3, .3], [.2, .3]]
        self.mask = dict(polygon=self.poly, point=[200, 150], score=.94)

    def test_occupied_and_fallback_surfaces_do_not_seed(self):
        points = seeds(self.image, self.reference, self.coverage, [])
        self.assertEqual(len(points), 1)
        self.assertFalse(seeds(self.image, self.reference, self.coverage, [self.mask]))
        self.assertFalse(seeds(self.image, self.reference, self.coverage*0, []))
        self.image[120:180, 160:240] = 30
        self.assertTrue(seeds(self.image, self.reference, self.coverage, []))

    def test_patch_registration_at_corners_and_two_scales(self):
        items = [(2, 3, 20), (799, 599, 51), (300, 200, 40)]*6
        restored = []
        for side, count, batch in patches(items, (800, 600)):
            self.assertLessEqual(len(batch), count**2)
            for left, top, u, v, x, y, r in batch:
                self.assertTrue(0 <= left <= 800-side and 0 <= top <= 600-side)
                self.assertTrue(0 <= x-left < side and 0 <= y-top < side)
                self.assertTrue(u+side <= count*side and v+side <= count*side)
                restored.append((x, y, r))
        self.assertCountEqual(items, restored)

    def test_disjoint_evidence_duplicate_and_bolt_filters(self):
        bolt = dict(self.mask, polygon=[[.21,.21],[.23,.21],[.23,.23],[.21,.23]])
        duplicate = dict(self.mask, point=[202, 152])
        kept, aside = refine([], [], [self.mask, duplicate, bolt], self.image, self.reference, {})
        self.assertEqual(len(kept), 1)
        self.assertEqual(kept[0]['oldHoldIds'], [])
        self.assertEqual(kept[0]['status'], 'needs-review')
        self.assertEqual({h['reason'] for h in aside}, {'weak-residual', 'overlapping-residual'})
        more, aside = refine(kept, [], [self.mask], self.image, self.reference, {})
        self.assertEqual(kept, more)

    def test_invisible_and_crossed_masks_are_never_primary(self):
        bad = [[.1,.1],[.7,.8],[.2,.7],[.7,.2]]
        self.assertFalse(simple(bad))
        kept, aside = refine([], [], [dict(self.mask, polygon=bad), self.mask],
                             self.reference, self.reference, {})
        self.assertFalse(kept)
        self.assertEqual(len(aside), 2)

    def test_frozen_update_regressions(self):
        from tools.wall_rescan.replay_updates import replay
        results = replay()
        self.assertEqual(len(results), 4)
        for version, pair in results.items():
            with self.subTest(version=version):
                before, after = pair['before'], pair['after']
                self.assertGreater(after['normalizedIoU'], before['normalizedIoU'])
                for threshold in ('.5', '.75', '.9'):
                    key = '0'+threshold
                    self.assertGreaterEqual(after['thresholds'][key]['matched'],
                                            before['thresholds'][key]['matched'])
                self.assertLessEqual(after['thresholds']['0.5']['extra'],
                                     before['thresholds']['0.5']['extra'] + 2)

    def test_cli_handoff_uses_old_map_and_all_automatic_stages(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            output = root/'result'
            checkpoint = root/'checkpoint'
            checkpoint.touch()
            previous = root/'old.json'
            previous.write_text('[]')
            reference = root/'reference.jpg'
            cv2.imwrite(str(reference), self.reference)

            def build(*args):
                folder = args[-1]
                folder.mkdir(parents=True)
                for file in ['wall.jpg','coverage.png','uncertainty.png','manifest.json']:
                    (folder/file).touch()

            def stage(name, *args):
                if name == 'sam2_refresh':
                    self.assertIn('--include-partial', args)
                    self.assertIn('.2', args)
                    (output/'inherited').mkdir()
                    (output/'inherited/sam2-refresh.json').write_text('{}')

            with patch('tools.wall_rescan.photo_candidate.build', side_effect=build), \
                    patch('tools.wall_rescan.update_wall.digest', return_value='6d1aa6f30de5c92224f8172114de081d104bbd23dd9dc5c58996f0cad5dc4d38'), \
                    patch('tools.wall_rescan.update_wall.stage', side_effect=stage) as stages, \
                    patch('tools.wall_rescan.update_wall.finish') as finish:
                args = (root/'photos.json', reference, previous, 'old', 'next', checkpoint, output, 1)
                update(*args)
                self.assertEqual([c.args[0] for c in stages.call_args_list],
                                 ['sam2_refresh', 'change_scan', 'change_scan', 'merge_change_scan', 'residual_scan'])
                finish.assert_called_once()
                self.assertEqual(json.loads((output/'frame/reference-holds.json').read_text()), [])
                with self.assertRaises(ValueError):
                    update(*args)
