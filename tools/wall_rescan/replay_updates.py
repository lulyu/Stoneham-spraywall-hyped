"""Replay residual filtering and matching from stored SAM2 outputs without a GPU."""
import argparse
import gzip
from hashlib import sha256
import json
from pathlib import Path

import cv2

from tools.wall_rescan.benchmark_updates import benchmark_target, map_bytes, score
from tools.wall_rescan.refine_update import refine
from tools.wall_rescan.sam2_refresh import ROOT, digest


def replay(root=ROOT):
    cv2.setNumThreads(1)
    cache = root/'tests/wall_rescan/fixtures/update-inference.json.gz'
    maps = root/'src/data/walls'
    results = {}
    for version, case in json.loads(gzip.decompress(cache.read_bytes())).items():
        previous = case['previous']
        truth_path, image = benchmark_target(root, version)
        manifest = json.loads((maps/previous/'manifest.json').read_text())
        reference = root/'public'/manifest['image']
        if digest(reference) != manifest['imageSha256']:
            raise ValueError(f'Reference mismatch for {version}')
        old_path = maps/previous/'holds.json'
        if (digest(image), digest(old_path), sha256(map_bytes(truth_path)).hexdigest()) != (case['image'], case['old'], case['truth']):
            raise ValueError(f'Fixture input mismatch for {version}')
        old = {h['id']: h for h in json.loads(old_path.read_text())}
        baseline = [dict(polygon=p) for p in case['baseline']]
        output, _ = refine(baseline, case['deferred'], case['candidates'], cv2.imread(str(image)),
                           cv2.imread(str(reference)), old)
        truth = json.loads(map_bytes(truth_path))
        results[version] = dict(before=score(truth, baseline, old), after=score(truth, output, old))
    return results


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    report = json.dumps(replay(), indent=2, allow_nan=False)
    if args.output:
        with args.output.open('x') as stream:
            stream.write(report+'\n')
    else:
        print(report)
