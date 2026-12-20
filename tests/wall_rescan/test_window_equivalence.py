"""Guard the original SAM2 tile raster when labeling a smaller foreground window."""
import unittest

import cv2
import numpy as np

from tools.wall_rescan.sam2_refresh import select_mask


class WindowEquivalenceTests(unittest.TestCase):
    def setUp(self):
        self.size = (1024, 1024)
        self.coverage = np.ones(self.size, np.uint8)
        self.uncertainty = np.zeros(self.size, np.uint8)
        self.xy = np.array([[265.5, 277.5], [335.5, 277.5], [335.5, 323.5], [265.5, 323.5]])
        self.hold = dict(kind='hold', center=[300.5/1024]*2, polygon=(self.xy/self.size).tolist())

    def select(self, mask, left, top):
        h, w = mask.shape
        return select_mask([mask], [.95], self.hold, [300, 300], (left, top, left+w, top+h),
                           self.coverage, self.uncertainty, self.size, .75)

    def test_half_pixel_rounding_uses_original_tile_origin(self):
        # Rounding to even changes sides if the optimization shifts the origin by one pixel.
        for left, top in [(54, 1), (55, 2), (55, 1), (54, 2)]:
            with self.subTest(left=left, top=top):
                original = np.zeros((640, 640), np.uint8)
                vertices = np.rint(self.xy - (left, top)).astype(np.int32)
                cv2.fillPoly(original, [vertices], 1)
                result = self.select(original, left, top)
                self.assertEqual(result['evidence']['oldMaskIoU'], 1)
                self.assertEqual(result['evidence']['areaRatio'], 1)
                actual = np.rint(np.array(result['polygon'])*self.size).astype(int)
                expected = vertices + (left, top)
                self.assertEqual(set(map(tuple, actual)), set(map(tuple, expected)))

    def test_mask_rim_and_qa_measurements_use_wall_coordinates(self):
        mask = np.zeros((128, 128), np.uint8)
        mask[40:80, 1:100] = 1
        self.uncertainty[280:300, 241:340] = 2
        result = self.select(mask, 240, 240)
        self.assertEqual(result['evidence']['uncertaintyFraction'], .5)
        self.coverage[280:300, 241:340] = 0
        self.assertIsNone(self.select(mask, 240, 240))
        self.coverage.fill(1)
        mask[40:80, 0] = 1
        self.assertIsNone(self.select(mask, 240, 240))

    def test_empty_and_disconnected_masks(self):
        mask = np.zeros((160, 160), np.uint8)
        self.assertIsNone(self.select(mask, 220, 220))
        mask[65:95, 55:105] = 1
        first = self.select(mask, 220, 220)
        self.assertIsNotNone(first)
        # The disconnected component touches the original tile boundary.
        mask[0:40, 0:40] = 1
        self.assertEqual(first, self.select(mask, 220, 220))


if __name__ == '__main__':
    unittest.main()
