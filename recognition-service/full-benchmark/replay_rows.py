"""Recover the score-affecting decision fields from the published compact CSV."""
import argparse, csv, gzip, json
from pathlib import Path

def restore(row, policy):
    if row[policy+'_outcome'] == 'error':
        return None
    ids = row[policy+'_all_ids'].split('|') if row[policy+'_all_ids'] else []
    first = ids[0] if ids else ''
    if first != row[policy+'_first_id']:
        raise ValueError('Invalid stored first print on '+row['filename'])
    quality = row[policy+'_first_quality']
    strong = quality == 'sure' and bool(ids)
    outcome = row[policy+'_outcome']
    if outcome in ('accepted_exact','accepted_wrong','false_accept') and not strong:
        raise ValueError('Stored strong result conflicts with quality on '+row['filename'])
    if outcome in ('unresolved','correct_abstention') and strong:
        raise ValueError('Stored abstention conflicts with quality on '+row['filename'])
    return {'quality': quality, 'status': 'candidate' if strong else 'unresolved',
            'candidates': [{'printId': item} for item in ids]}

if __name__ == '__main__':
    p=argparse.ArgumentParser()
    p.add_argument('csv',type=Path)
    p.add_argument('output',type=Path)
    a=p.parse_args()
    opener=gzip.open if a.csv.suffix == '.gz' else open
    with opener(a.csv,'rt',encoding='utf-8',newline='') as src, a.output.open('w',encoding='utf8') as out:
        for row in csv.DictReader(src):
            v={k:row[k] for k in ('filename','sha256')}
            v.update({policy:restore(row,policy) for policy in ('baseline','candidate')})
            out.write(json.dumps(v,separators=(',',':'))+'\n')
