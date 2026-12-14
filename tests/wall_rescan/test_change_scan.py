import unittest

import numpy as np

from tools.wall_rescan.change_scan import change_points, edge_tiles, outline, tiles
from tools.wall_rescan.evaluate_change_scan import evaluate, match
from tools.wall_rescan.merge_change_scan import appearance_delta, identity_review, merge, review_proposals


SIZE = (400, 400)


def square(x, width):
    return [[x, x], [x+width, x], [x+width, x+width], [x, x+width]]


def inherited():
    return dict(id='guess', oldHoldIds=['old'], polygon=square(.3, .15),
                evidence=dict(modelScore=.8, oldMaskIoU=.55))


def local(x=.1, width=.75):
    return dict(id='independent', polygon=square(x, width), source='changes',
                score=.95, stability=.96, oldHoldIds=[])


class ChangeScanTests(unittest.TestCase):
    def test_no_change_or_fallback_has_no_prompts(self):
        ref = np.zeros((*SIZE, 3), np.uint8)
        coverage = np.ones(SIZE, np.uint8)
        self.assertFalse(change_points(ref, ref, coverage))
        image = ref.copy()
        image[120:180, 120:180] = 190
        self.assertTrue(change_points(ref, image, coverage))
        coverage[120:180, 120:180] = 0
        self.assertFalse(change_points(ref, image, coverage))

    def test_side_and_change_prompts_round_trip(self):
        image = np.zeros((*SIZE, 3), np.uint8)
        image[100:160, 370:385, 0] = 255
        regions = list(edge_tiles(image, np.ones(SIZE, np.uint8)))
        self.assertTrue(regions)
        for (x, y, r, b), grid in regions:
            for u, v in np.rint(grid*(r-x, b-y)+(x, y)).astype(int):
                self.assertTrue(image[v, u, 0])
        points = [(25, 60), (950, 875)]
        for (x, y, r, b), grid in tiles(points, (1000, 900)):
            self.assertIn(tuple(grid[0]*(r-x, b-y)+(x, y)), points)

    def test_reject_clipped_and_unobserved(self):
        mask = np.zeros(SIZE, np.uint8)
        mask[20:150, 20:150] = 1
        self.assertIsNotNone(outline(mask, (0, 0), SIZE, np.ones_like(mask)))
        self.assertIsNone(outline(mask, (0, 0), SIZE, np.zeros_like(mask)))
        mask[:30, 20:150] = 1
        self.assertIsNone(outline(mask, (0, 0), SIZE, np.ones_like(mask)))

    def test_changed_fragment_deferred_not_reassigned(self):
        guess = inherited()
        keep, deferred = merge([guess], [local()], SIZE, {'old': 90})
        self.assertEqual(keep, [local()])
        self.assertEqual(deferred[0]['reason'], 'possible-fragment')
        self.assertEqual(deferred[0]['oldHoldIds'], ['old'])
        self.assertNotIn('reason', guess)

    def test_keep_real_nested_grip_and_suppress_duplicate(self):
        child = local(.3, .15)
        kept, deferred = merge([inherited()], [local(), child, child], SIZE, {'old': 80})
        self.assertEqual(kept, [inherited(), local()])
        self.assertFalse(deferred)
        self.assertEqual(merge([inherited()], [], SIZE, {'old': 8})[0], [inherited()])

    def test_new_detail_inside_stable_parent_stays_available_for_review(self):
        parent = inherited()
        parent['polygon'] = square(.1, .75)
        parent['evidence'].update(modelScore=.95, oldMaskIoU=.95)
        keep, deferred = merge([parent], [local(.3, .15)], SIZE, {'old': 5})
        self.assertEqual(keep, [parent])
        self.assertEqual(deferred[0]['reason'], 'detail-of-stable-hold')

    def test_identity_risk_independent_of_mask_quality(self):
        ref = np.zeros((*SIZE, 3), np.uint8)
        image = ref.copy()
        image[100:200, 100:200] = 80
        old = dict(id='old', polygon=square(.3, .15))
        diff = {'old': appearance_delta(old, ref, image)}
        guess = inherited()
        guess['evidence'].update(modelScore=.99, oldMaskIoU=.99)
        self.assertEqual(identity_review([old], [guess], diff), ['old'])
        self.assertEqual(identity_review([old], [], {'old': 0}), ['old'])

    def test_review_handoff_keeps_risk_flags_and_clears_deferred_links(self):
        base = dict(metadata=dict(imageSize=SIZE, hashes=dict(image='a'*64)),
                    entries=[dict(oldHoldId=k, proposalId='stale', recommendation='possible-unchanged')
                             for k in ['old', 'absent']])
        coverage = np.ones(SIZE, np.uint8)
        review = review_proposals(base, [inherited(), local()], ['old'], coverage, coverage*0)
        self.assertFalse(review['publishable'])
        self.assertEqual(review['entries'][0]['recommendation'], 'identity-review-required')
        self.assertIsNone(review['entries'][1]['proposalId'])
        suggestion = review['proposals'][1]
        self.assertTrue(suggestion['newLocation'])
        self.assertTrue(suggestion['id'].startswith('a'*16))
        self.assertEqual(suggestion['evidence']['observedFraction'], 1)
        self.assertEqual(base['entries'][0]['proposalId'], 'stale')

    def test_one_to_one_duplicate_penalty_and_reassignment(self):
        result = evaluate([local(), local()], [local()], set(), SIZE)
        self.assertEqual(result['0.5']['extra'], 1)
        self.assertEqual(match([[(.95, 0), (.7, 1)], [(.8, 0)]], .5), {0: 1, 1: 0})


if __name__ == '__main__':
    unittest.main()
