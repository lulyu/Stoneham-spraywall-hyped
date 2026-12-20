import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import cv2
import numpy as np
from PIL import Image

from tools.wall_rescan import photo_candidate as pc


HOLD = {'polygon': [[.4, .4], [.6, .4], [.6, .6], [.4, .6]]}


class PhotoCandidateTests(unittest.TestCase):
    def test_no_support_and_outlier_bound(self):
        pts = np.array([[40., 40.], [40., 40.]])
        field = pc.local_field(pts, np.array([[100., 100.], [100., 100.]]), (1600, 1600))
        self.assertLessEqual(np.linalg.norm(field, axis=2).max(), 12.00001)
        self.assertEqual(float(field[-1, -1].sum()), 0.)

    def test_registration_rejects_mirrored_source(self):
        coords = np.random.default_rng(12).uniform(0, 99, (120, 2))
        mirrored = np.column_stack((99-coords[:, 0], coords[:, 1]))
        image = Image.new('RGB', (100, 100))
        with patch.object(pc, 'matches', return_value=(coords, mirrored, {})):
            with self.assertRaisesRegex(ValueError, 'mirrored|homography estimation failed'):
                pc.register(image, image, {}, np.ones((100, 100)))

    def test_guarded_seam_and_uncertainty(self):
        a = np.full((100, 100), 255, np.uint8)
        b = a.copy()
        a[:, 75:] = 0
        b[:, :25] = 0
        tile = np.full((100, 100, 3), 128, np.uint8)
        labels = pc.choose_sources([tile, tile], [a, b], [HOLD])
        self.assertTrue((labels[:, :25] == 1).all())
        self.assertTrue((labels[:, 75:] == 2).all())
        self.assertEqual(len(np.unique(labels[40:61, 40:61])), 1)
        labels[:, 50:] = 2
        labels[:, :50] = 1
        labels[:10] = 0
        flags = pc.uncertainty(labels, [HOLD])
        self.assertEqual(flags[0, 0], 16)
        self.assertTrue(flags[45, 45] & 8)
        self.assertTrue(flags[70, 50] & 1)

    def test_repair_requires_full_photo_support_and_preserves_neighbor(self):
        field = np.zeros((12, 12, 2), np.float32)
        matrix = np.eye(3)
        shifted = np.array([[1., 0., 50.], [0., 1., 0.], [0., 0., 1.]])
        records = [{'photo': {'prepared_size': (100, 100)}}]*2
        region = np.ones((100, 100), np.uint8)
        region[:, 55:] = 2
        region[:, :5] = 0
        adjacent = {'polygon': [[.3, .4], [.36, .4], [.36, .6], [.3, .6]]}
        blocked = (shifted, field, None)
        self.assertEqual(pc.repair_seams(region, [HOLD], [blocked, blocked], records), 0)
        full = (matrix, field, None)
        self.assertEqual(pc.repair_seams(region, [HOLD, adjacent], [blocked, full], records), 1)
        self.assertTrue((region[40:61, 40:61] == 2).all())
        self.assertTrue((region[40:61, 30:37] == 1).all())
        self.assertTrue((region[:, :5] == 0).all())

    def test_candidate_hashes_and_fallback(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            ref, src = folder/'old.jpg', folder/'photo.jpg'
            photos, old, out = folder/'set.json', folder/'holds.json', folder/'output'
            old.write_text(json.dumps([HOLD]))
            photos.write_text(json.dumps([src.name]))
            size = (320, 256)
            Image.new('RGB', size, 'blue').save(ref)
            Image.new('RGB', size, 'red').save(src)
            field = np.zeros((28, 34, 2), np.float32)
            with patch.object(pc, 'SIZE', size), patch.object(pc, 'WORK', size), \
                    patch.object(pc, 'register', return_value=(np.eye(3), field, {'correctedConsistentHoldout': {}})):
                candidate = pc.build(photos, ref, old, 'old', 'new', out)
                self.assertFalse(candidate['publishable'])
                self.assertEqual(candidate['imageSha256'], pc.digest(out/'wall.jpg'))
                self.assertEqual(candidate['referenceHoldsSha256'], pc.digest(old))
                index = cv2.imread(str(out/'source-index.png'), 0)
                coverage = cv2.imread(str(out/'coverage.png'), 0)
                self.assertTrue(np.array_equal(index > 0, coverage > 0))
                self.assertEqual(index[0, 0], 0)
                self.assertEqual(index[128, 128], 1)
                with self.assertRaisesRegex(ValueError, 'empty'):
                    pc.build(photos, ref, old, 'old', 'new', out)
                with patch.object(pc, 'register', return_value=(
                        np.array([[1., 0., 120.], [0., 1., 0.], [0., 0., 1.]]), field,
                        {'correctedConsistentHoldout': {}})):
                    with self.assertRaisesRegex(ValueError, 'overlapping'):
                        pc.build(photos, ref, old, 'old', 'new', folder/'gaps')
                    self.assertFalse((folder/'gaps/manifest.json').exists())
