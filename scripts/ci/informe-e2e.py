#!/usr/bin/env python3
"""Lee runs existentes, sin disparar workflows. stdout JSON; artefactos en directorio local."""
import argparse
import importlib.util
import collections
import datetime
import json
import math
import pathlib
import statistics
import subprocess


def seconds(a, b):
    if not a or not b:
        return None
    return (datetime.datetime.fromisoformat(b.replace('Z', '+00:00')) -
            datetime.datetime.fromisoformat(a.replace('Z', '+00:00'))).total_seconds()


def summarize(data):
    projects = collections.Counter()
    specs = collections.Counter()
    retries = failures = 0
    counts = collections.defaultdict(collections.Counter)

    def walk(node, root=None):
        nonlocal retries, failures
        name = pathlib.Path(node.get('file', '')).name
        root = root or (name if name.endswith('.spec.ts') else None)
        for test in node.get('tests', []):
            if root is None:
                raise ValueError('Resultado sin spec raíz')
            counts[test['projectName']]['tests'] += 1
            counts[test['projectName']]['outcome_' + test.get('status', 'unknown')] += 1
            for result in test.get('results', []):
                counts[test['projectName']]['attempts'] += 1
                counts[test['projectName']]['attempt_' + result.get('status', 'unknown')] += 1
                duration = result.get('duration', 0)
                if not isinstance(duration, (int, float)) or not math.isfinite(duration) or duration < 0:
                    raise ValueError('Duración negativa')
                projects[test['projectName']] += duration
                specs[root] += duration
                retries += result.get('retry', 0) > 0
                failures += result.get('status') in ('failed', 'timedOut', 'interrupted')
        for child in node.get('suites', []) + node.get('specs', []):
            walk(child, root)
    walk(data)
    if sum(projects.values()) != sum(specs.values()):
        raise ValueError('Suma por proyecto incoherente')
    return dict(projects), dict(specs), retries, failures, {p: dict(c) for p, c in counts.items()}


def api(repo, path):
    return json.loads(subprocess.check_output(['gh', 'api', f'repos/{repo}/{path}']))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('runs', nargs='+', type=int, help='IDs explícitos de ejecuciones normales')
    parser.add_argument('--repo', default='EcomRodrii/pilates-saas')
    parser.add_argument('--artifacts', required=True, type=pathlib.Path)
    args = parser.parse_args()
    rows = []
    for run_id in args.runs:
        base = {'id': run_id, 'event': None, 'conclusion': None, 'comparable': False, 'complete_12_shards': False}
        try:
            run = api(args.repo, f'actions/runs/{run_id}')
            base.update({'sha': run['head_sha'], 'event': run['event'], 'attempt': run['run_attempt'], 'conclusion': run['conclusion']})
            if run['conclusion'] == 'cancelled':
                raise ValueError('CI cancelada')
            if run['run_attempt'] != 1:
                raise ValueError(f'{run_id}: reejecución; artefactos sin procedencia por intento inequívoca')
            if run['status'] != 'completed':
                raise ValueError(f'{run_id}: todavía no ha terminado')
            jobs = []
            page = 1
            while True:
                batch = api(args.repo, f'actions/runs/{run_id}/attempts/{run["run_attempt"]}/jobs?per_page=100&page={page}')['jobs']
                jobs.extend(batch)
                if len(batch) < 100:
                    break
                page += 1
            dest = args.artifacts / str(run_id)
            if dest.exists() and any(dest.iterdir()):
                raise ValueError(f'{dest}: usar directorio vacío para no mezclar artefactos')
            module_spec = importlib.util.spec_from_file_location('download_timings', pathlib.Path(__file__).with_name('descargar-timings.py'))
            downloader = importlib.util.module_from_spec(module_spec)
            module_spec.loader.exec_module(downloader)
            downloader.download(args.repo, run_id, dest)
            shards, projects, seen = [], collections.Counter(), set()
            retries = failures = 0
            test_counts = collections.defaultdict(collections.Counter)
            for path in sorted(dest.glob('timings-*/*.json')):
                data = json.loads(path.read_text())
                proj, specs, retr, fail, counts = summarize(data)
                for project, count in counts.items():
                    test_counts[project].update(count)
                if seen.intersection(specs):
                    raise ValueError('Specs duplicados entre artefactos')
                seen.update(specs)
                projects.update(proj)
                retries += retr
                failures += fail
                shards.append({'name': path.parent.name, 'seconds': data['stats']['duration'] / 1000})
            expected = {f'timings-{i}' for i in range(1, 13)}
            complete = {s['name'] for s in shards} == expected and len(shards) == 12
            times = [s['seconds'] for s in shards]
            median = statistics.median(times) if times else None
            cache = []
            for job in jobs:
                for step in job.get('steps', []):
                    if any(k in step['name'].lower() for k in ('cache', 'caché', 'node_modules', 'setup-node')):
                        cache.append({'job': job['name'], 'step': step['name'],
                                      'seconds': seconds(step.get('started_at'), step.get('completed_at'))})
            rows.append({'id': run_id, 'sha': run['head_sha'], 'event': run['event'],
                         'attempt': run['run_attempt'], 'conclusion': run['conclusion'],
                         'wall_seconds': seconds(run['created_at'], run['updated_at']),
                         'job_minutes': sum(seconds(j.get('started_at'), j.get('completed_at')) or 0 for j in jobs) / 60,
                         'created_to_started_seconds_by_job': {str(j['id']): seconds(j.get('created_at'), j.get('started_at')) for j in jobs},
                         'shards': shards, 'complete_12_shards': complete,
                         'slowest_excess_over_median_pct': (max(times) / median - 1) * 100 if median else None,
                         'project_ms': dict(projects), 'test_counts_by_project': {p: dict(c) for p, c in test_counts.items()}, 'comparable': complete, 'non_comparable_reason': None if complete else 'Artefactos incompletos', 'failed_attempts': failures,
                         'retries': retries, 'cache_steps': cache})
        except (ValueError, KeyError, OSError, subprocess.SubprocessError) as error:
            base['non_comparable_reason'] = str(error)
            rows.append(base)
    groups = {}
    for event in ('pull_request', 'push'):
        group = [r for r in rows if r['event'] == event]
        groups[event] = {'runs': len(group), 'comparable_runs': sum(r['comparable'] for r in group), 'conclusions': dict(collections.Counter(r['conclusion'] for r in group))}
        for field in ('wall_seconds', 'job_minutes', 'slowest_excess_over_median_pct'):
            values = [r[field] for r in group if r.get(field) is not None and r['comparable']]
            groups[event]['median_' + field] = statistics.median(values) if values else None
    print(json.dumps({'runs': rows, 'by_event': groups,
                      'notes': 'job_minutes no es facturación; created_to_started incluye potencial espera de dependencias, no mide cola pura; nulo sin created_at; runs incompletos no comparables'}, indent=2))


if __name__ == '__main__':
    main()
