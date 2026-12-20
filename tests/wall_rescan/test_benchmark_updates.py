import itertools
import json
from pathlib import Path
import tempfile
import unittest

import numpy as np

from tools.wall_rescan.benchmark_updates import assignment, benchmark, iou_matrix, prediction, score


def rect(name, left=0., right=.5):
    return dict(id=name, polygon=[[left, 0], [right, 0], [right, .5], [left, .5]])


class BenchmarkTests(unittest.TestCase):
    def test_assignment_maximum_weight_instead_of_greedy(self):
        matrix = np.array([[.9, .7], [.6, 0.]])
        self.assertEqual(set(assignment(matrix)), {(1, 0), (0, 1)})
        # The best threshold cardinality and the best unthresholded sum can differ.
        matrix = np.array([[.99, .51], [.51, .49]])
        self.assertEqual(set(assignment(matrix)), {(0, 0), (1, 1)})
        self.assertEqual(set(assignment(np.where(matrix >= .5, 3+matrix, 0))), {(1, 0), (0, 1)})

    def test_exact_against_exhaustive_rectangular_assignments(self):
        rng = np.random.default_rng(14)
        for n, m in [(2, 4), (3, 3), (4, 5)]:
            for _ in range(15):
                matrix = rng.integers(0, 5, (n, m)) / 4
                best = max(sum(matrix[i, j] for i, j in enumerate(p))
                           for p in itertools.permutations(range(m), n))
                for w in (matrix, matrix.T):
                    pairs = assignment(w)
                    self.assertEqual(len(pairs), len(set(i for i, _ in pairs)))
                    self.assertEqual(len(pairs), len(set(j for _, j in pairs)))
                    self.assertEqual(sum(w[i, j] for i, j in pairs), best)

    def test_native_grid_clipping_and_small_overlap(self):
        # At width 10 the two inclusive rectangles span x=0..5 and x=5..9.
        scores = iou_matrix([rect('a')], [rect('b', .5, 1.)], (10, 10))
        self.assertAlmostEqual(scores[0, 0], .1)
        with self.assertRaises(ValueError):
            iou_matrix([], [rect('b', -1)], (10, 10))
        with self.assertRaises(ValueError):
            iou_matrix([], [rect('b', .4, .4)], (10, 10))

    def test_duplicate_and_unmatched_penalties(self):
        a, b = rect('a'), rect('b', .6, 1.)
        extra = score([a], [a, a], {'a'}, (10, 10))
        self.assertEqual(extra['normalizedIoU'], .5)
        self.assertEqual(extra['thresholds']['0.9']['precision'], .5)
        missing = score([a, b], [dict(a, id='b')], {'a'}, (10, 10))
        self.assertEqual(missing['normalizedIoU'], .5)
        self.assertEqual(missing['fresh']['meanIoU'], 0)
        self.assertEqual(missing['retained']['meanIoU'], 1)
        self.assertEqual(missing['thresholds']['0.75']['fresh']['recall'], 0)
        self.assertEqual(missing['thresholds']['0.5']['missed'], 1)

    def test_empty_sets_distinguish_undefined_and_zero(self):
        self.assertIsNone(score([], [], set())['normalizedIoU'])
        for truth, guesses in [([rect('a')], []), ([], [rect('b')])]:
            result = score(truth, guesses, set(), (10, 10))
            self.assertEqual(result['normalizedIoU'], 0)
            self.assertEqual(result['thresholds']['0.5']['f1'], 0)
            self.assertIsNone(result['retained']['meanIoU'])

    def test_reject_reviewed_or_mismatched_predictions(self):
        for value in [dict(publishable=True), dict(history=[]),
                      dict(metadata=dict(referenceVersion='other')),
                      dict(metadata=dict(acceptedHoldCount=1)),
                      dict(metadata=dict(hashes=dict(image='wrong'))),
                      dict(metadata=dict(hashes=dict(oldHolds='wrong'))),
                      dict(imageSize=[100, 90]), dict(wallVersionId='wrong')]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                prediction(dict(value, proposals=[]), 'new', 'old', 'h', 'im')
        with self.assertRaises(ValueError):
            prediction([dict(rect('a'), status='new')], 'new', 'old', None, None)

    def test_compare_named_inputs_and_reject_published_map(self):
        with tempfile.TemporaryDirectory() as name:
            previous, truth, raw, wrapped = [Path(name)/f for f in ('old', 'new', 'raw', 'wrapped')]
            previous.write_text('[]')
            truth.write_text(json.dumps([rect('truth')]))
            raw.write_text(json.dumps([rect('provisional')]))
            wrapped.write_text(json.dumps(dict(proposals=[rect('provisional')])))
            args = (previous, truth, 'new', 'old')
            report = benchmark(*args, [('one', raw), ('two', wrapped)])
            for row in report['runs'].values():
                self.assertEqual(row['normalizedIoU'], 1)
            with self.assertRaises(ValueError):
                benchmark(*args, [('leak', truth)])
            with self.assertRaises(ValueError):
                benchmark(*args, [('one', raw), ('one', wrapped)])
