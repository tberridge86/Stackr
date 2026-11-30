"""Describe frozen responses without repairing duplicate candidate slots.

This is a post-run diagnostic, not the strict acceptance scorer. Duplicate
printing IDs remain explicit contract defects and stay in their original slots.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import hashlib
import json
import math
from pathlib import Path


POLICIES = ('baseline', 'linked-print-evidence-v1', 'linked-print-review-v1', 'text-review-rank-v2')


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def unique(rows):
    result = {row['id']: row for row in rows}
    if len(result) != len(rows):
        raise ValueError('Duplicate input identity')
    return result


def run(args):
    protocol = json.loads((args.experiment / 'protocol.json').read_text())
    labels_path = args.experiment / 'labels.json'
    roster_path = args.experiment / 'inference-roster.json'
    predictions_path = args.inference / 'predictions.jsonl'
    runtime = json.loads((args.inference / 'runtime.json').read_text())
    labels = unique(json.loads(labels_path.read_text()))
    roster = unique(json.loads(roster_path.read_text()))
    predictions = unique([json.loads(line) for line in predictions_path.read_text().splitlines()])
    assert sha(labels_path) == protocol['labels_sha256']
    assert sha(roster_path) == protocol['roster_sha256'] == runtime['roster_sha256']
    assert sha(args.experiment / 'protocol.json') == runtime['protocol_sha256']
    assert sha(predictions_path) == runtime['predictions_sha256']
    assert runtime['runner_sha256'] == protocol['scanner_source_sha256']['external-benchmark/evaluate.py']
    assert runtime['model_revision'] == protocol['model_revision']
    assert runtime['snapshot_manifest_sha256'] == protocol['snapshot_manifest_sha256']
    assert runtime['network_interfaces'] == ['lo']
    assert runtime['policies'] == protocol['policies'] == list(POLICIES)
    assert set(labels) == set(roster) == set(predictions)
    assert len(labels) == protocol['images'] == runtime['processed']
    assert sum(bool(row.get('error')) for row in predictions.values()) == runtime['errors']
    details, defects = [], []
    for key, label in labels.items():
        prediction = predictions[key]
        assert label['sha256'] == roster[key]['sha256'] == prediction['sha256']
        error = bool(prediction.get('error'))
        if error and prediction.get('responses'):
            raise ValueError('Error and responses coexist; do not score a hybrid record')
        expected = label.get('expected_print_id')
        assert label['side'] in {'front', 'back'}
        assert bool(expected) == (label['side'] == 'front')
        for policy in POLICIES:
            response = (prediction.get('responses') or {}).get(policy)
            assert error or response is not None
            candidates = (response or {}).get('candidates', [])
            ids = [c['printId'] for c in candidates]
            assert len(ids) <= 5 and all(isinstance(i, str) and i for i in ids)
            assert all(math.isfinite(c['similarity']) for c in candidates)
            duplicates = len(ids) - len(set(ids))
            if duplicates:
                defects.append({'id': key, 'source_id': label['source_id'], 'policy': policy,
                                'defect': 'duplicate_print_id_slots', 'duplicate_slots': duplicates,
                                'original_print_ids': ids})
            strong = (response or {}).get('status') == 'candidate'
            assert not strong or ids
            rank = ids.index(expected) + 1 if expected in ids else None
            details.append({
                'id': key, 'source_id': label['source_id'], 'sha256': label['sha256'],
                'side': label['side'], 'language': label.get('language'), 'policy': policy,
                'expected_print_id': expected, 'first_print_id': ids[0] if ids else None,
                'exact_rank_in_original_slots': rank, 'strong': strong,
                'wrong_strong': strong and rank != 1, 'any_suggestion': bool(ids),
                'processing_error': error, 'quality': (response or {}).get('quality'),
                'candidate_slots': len(ids), 'unique_printings_in_slots': len(set(ids)),
                'duplicate_candidate_slots': duplicates,
            })
    groups = {}
    for side in ('front', 'back'):
        groups[side] = {}
        for policy in POLICIES:
            rows = [r for r in details if r['side'] == side and r['policy'] == policy]
            success = [r for r in rows if not r['processing_error']]
            summary = {
                'images': len(rows), 'successful_processing': len(success),
                'processing_errors': len(rows) - len(success),
                'strong_suggestions': sum(r['strong'] for r in rows),
                'wrong_strong': sum(r['wrong_strong'] for r in rows),
                'any_suggestion': sum(r['any_suggestion'] for r in rows),
                'duplicate_shortlist_images': sum(r['duplicate_candidate_slots'] > 0 for r in rows),
                'duplicate_candidate_slots': sum(r['duplicate_candidate_slots'] for r in rows),
                'quality_counts': dict(Counter(r['quality'] or 'processing_error' for r in rows)),
            }
            if side == 'front':
                by_print = defaultdict(list)
                for r in rows:
                    by_print[r['expected_print_id']].append(r)
                summary.update(
                    exact_first=sum(r['exact_rank_in_original_slots'] == 1 for r in rows),
                    exact_in_first_five_slots=sum(r['exact_rank_in_original_slots'] is not None for r in rows),
                    distinct_printings=len(by_print),
                    print_balanced_exact_first_pct=100 * sum(
                        sum(r['exact_rank_in_original_slots'] == 1 for r in group) / len(group)
                        for group in by_print.values()) / len(by_print),
                    review_images=sum(not r['strong'] for r in success),
                )
            else:
                rejected = sum(not r['any_suggestion'] for r in success)
                summary.update(successfully_processed_without_suggestion=rejected,
                               no_suggestion_among_processed_pct=100 * rejected / len(success) if success else None)
            groups[side][policy] = summary
    index = {(r['id'], r['policy']): r for r in details}
    paired = {}
    for policy in POLICIES[1:]:
        gain, loss = [], []
        for key, label in labels.items():
            if label['side'] != 'front':
                continue
            before = index[key, 'baseline']['exact_rank_in_original_slots'] == 1
            after = index[key, policy]['exact_rank_in_original_slots'] == 1
            if after and not before:
                gain.append(key)
            if before and not after:
                loss.append(key)
        paired[policy] = {'gained_ids': gain, 'lost_ids': loss}
    summary = {
        'kind': 'Post-run descriptive raw-position analysis, not strict acceptance',
        'strict_candidate_uniqueness_requirement_passed': not defects,
        'strict_scoring_failure_retained': bool(defects),
        'candidate_lists_repaired_or_deduplicated': False,
        'interpretation': 'Exact first and membership in the original first five slots remain observable. Duplicate slots are contract defects, not additional distinct suggestions. This diagnostic does not change the frozen scorer or turn its failure into a pass.',
        'input_sha256': {'protocol': sha(args.experiment / 'protocol.json'),
                         'labels': sha(labels_path), 'roster': sha(roster_path),
                         'predictions': sha(predictions_path), 'runtime': sha(args.inference / 'runtime.json')},
        'diagnostic_script_sha256': sha(Path(__file__)),
        'groups': groups, 'paired_vs_baseline': paired,
        'default_policy_change': False, 'model_training_performed': False,
    }
    args.output.mkdir(parents=True, exist_ok=False)
    for filename, value in [('observations.json', summary), ('contract-defects.json', defects)]:
        (args.output / filename).write_text(json.dumps(value, indent=2) + '\n')
    (args.output / 'per-image.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in details))
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('experiment', 'inference', 'output'):
        parser.add_argument('--' + name, type=Path, required=True)
    run(parser.parse_args())
