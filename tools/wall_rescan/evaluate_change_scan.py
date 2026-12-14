"""Score frozen, unreviewed proposals against reviewed polygons, never by ID alone."""
import argparse
import json
from pathlib import Path

from tools.wall_rescan.change_scan import overlaps


def match(edges, threshold):
    """Maximum-cardinality one-to-one matching with high-IoU neighbors first."""
    owners = {}

    def assign(i, seen):
        for iou, j in sorted(edges[i], reverse=True):
            if iou < threshold or j in seen:
                continue
            seen.add(j)
            if j not in owners or assign(owners[j], seen):
                owners[j] = i
                return True
        return False

    for i in range(len(edges)):
        assign(i, set())
    return owners


def evaluate(items, truth, old, size):
    edges = [[] for _ in truth]
    for i, j, iou, _ in overlaps(truth, items, size):
        edges[i].append((iou, j))
    result = dict(proposals=len(items))
    for threshold in (.5, .75, .9):
        pairs = match(edges, threshold)
        n = len(pairs)
        retained = sum(truth[i]['id'] in old for i in pairs.values())
        result[str(threshold)] = dict(matched=n, retained=retained, fresh=n-retained,
                                      misses=len(truth)-n, extra=len(items)-n,
                                      f1=round(2*n/max(1, len(items)+len(truth)), 4))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('experiment', type=Path, nargs='?')
    args = parser.parse_args()
    folder = args.archive
    baseline = json.loads((folder/'sam2-proposals.json').read_text())
    original = baseline['proposals']
    runs = dict(inherited=[p for p in original if p['oldHoldIds']], previous=original)
    if args.experiment:
        experiment = json.loads(args.experiment.read_text())
        if experiment['metadata']['image'] != baseline['metadata']['hashes']['image']:
            parser.error('Experiment and baseline images differ')
        runs.update(experiment['runs'])
    reviewed = json.loads((folder/'publication-geometry.json').read_text())
    if reviewed['session']['registeredImageSha256'] != baseline['metadata']['hashes']['image']:
        parser.error('Reviewed wall and baseline images differ')
    truth = reviewed['holds']
    old = {h['id'] for h in json.loads((folder/'reference-holds.json').read_text())}
    if args.experiment:
        retired = old - {h['id'] for h in truth}
        priority = set(experiment['identityReview'])
        print('identityReview', json.dumps(dict(flagged=len(priority), retired=len(retired),
                                                flaggedRetired=len(retired & priority))))
    for label, items in runs.items():
        print(label, json.dumps(evaluate(items, truth, old, baseline['metadata']['imageSize'])))


if __name__ == '__main__':
    main()
