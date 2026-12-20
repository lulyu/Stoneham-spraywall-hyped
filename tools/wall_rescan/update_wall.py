"""Run one update from a previous wall and a new photo set. Does not publish."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys

from tools.wall_rescan.candidate_review import prepare
from tools.wall_rescan.sam2_refresh import digest, write, ROOT


def stage(name, *args):
    # Fresh processes release model memory between passes.
    print(f'Running {name}', flush=True)
    subprocess.run([sys.executable, '-m', 'tools.wall_rescan.'+name, *map(str, args)], check=True)


def finish(frame, photo_manifest, merged, residual, output):
    """Create the final hash-bound workspace, keeping predictions and approvals separate."""
    from tools.wall_rescan.refine_update import run
    proposals = output/'optimized.json'
    if proposals.exists() or (output/'review').exists():
        raise ValueError('Choose a fresh destination')
    run(frame, merged, residual, proposals)
    session = prepare(photo_manifest, proposals, output/'review',
                      old_holds=frame/'reference-holds.json', reference_image=frame/'reference.jpg')
    meta = json.loads(proposals.read_text())['metadata']
    write(output/'summary.json', dict(publishable=False, session=session,
                                      proposals=meta['proposalCount'], deferred=meta['deferredCount'],
                                      inheritedPrompts=meta['promptCount'], accepted=0))
    print(f"Review {meta['proposalCount']} suggestions in {output/'review'}", flush=True)


def update(photos, reference, old_holds, reference_version, candidate_version, checkpoint, output, threads):
    from tools.wall_rescan.photo_candidate import build
    output = output.resolve()
    if output == ROOT or any(output.is_relative_to(ROOT/p) for p in ('src','backend','public','.git','tools')):
        raise ValueError('Keep drafts separate from source and production data')
    if output.exists() and any(output.iterdir()):
        raise ValueError('Choose an empty working directory')
    if digest(checkpoint) != '6d1aa6f30de5c92224f8172114de081d104bbd23dd9dc5c58996f0cad5dc4d38':
        raise ValueError('Expected the pinned SAM2.1 Small checkpoint')
    if threads < 1:
        raise ValueError('Use at least one thread')
    photo = output/'photo'
    build(photos, reference, old_holds, reference_version, candidate_version, photo)
    manifest = photo/'manifest.json'
    stage('sam2_refresh', '--version-manifest', manifest, '--old-holds', old_holds,
          '--checkpoint', checkpoint, '--output', output/'inherited', '--threads', threads,
          '--prompt-inset', '.2', '--include-partial')
    frame = output/'frame'
    frame.mkdir()
    for name, path in [('reference.jpg', reference), ('reference-holds.json', old_holds),
                       ('wall_registered.jpg', photo/'wall.jpg'), ('coverage.png', photo/'coverage.png'),
                       ('uncertainty.png', photo/'uncertainty.png'),
                       ('sam2-proposals.json', output/'inherited'/'sam2-refresh.json')]:
        shutil.copyfile(path, frame/name)
    changes, edges = output/'changes.json', output/'edges.json'
    merged, residual = output/'merged.json', output/'residual.json'
    stage('change_scan', frame, checkpoint, changes)
    stage('change_scan', frame, checkpoint, edges, '--edges')
    stage('merge_change_scan', frame, changes, edges, merged)
    stage('residual_scan', frame, merged, checkpoint, residual)
    finish(frame, manifest, merged, residual, output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('photos', 'reference', 'old-holds', 'checkpoint', 'output'):
        parser.add_argument('--'+name, type=Path, required=True)
    for name in ('reference-version', 'candidate-version'):
        parser.add_argument('--'+name, required=True)
    parser.add_argument('--threads', type=int, default=2)
    update(**vars(parser.parse_args()))
