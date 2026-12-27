#!/usr/bin/env python3
"""Descarga artefactos existentes y verifica run, SHA, digest ZIP y JSON extraído."""
import argparse
import hashlib
import io
import json
import pathlib
import subprocess
import zipfile


def download(repo, run_id, destination):
    def api(path):
        return json.loads(subprocess.check_output(['gh', 'api', f'repos/{repo}/{path}']))
    run = api(f'actions/runs/{run_id}')
    if run['run_attempt'] != 1 or run['status'] != 'completed':
        raise ValueError('Se requiere run completo con un único intento')
    artifacts = []
    page = 1
    while True:
        batch = api(f'actions/runs/{run_id}/artifacts?per_page=100&page={page}')['artifacts']
        artifacts.extend(a for a in batch if a['name'].startswith('timings-'))
        if len(batch) < 100:
            break
        page += 1
    if len(artifacts) != 12 or {a['name'] for a in artifacts} != {f'timings-{i}' for i in range(1, 13)}:
        raise ValueError('Se requieren exactamente timings-1 a timings-12')
    destination = pathlib.Path(destination)
    if destination.exists() and any(destination.iterdir()):
        raise ValueError('El destino debe estar vacío')
    destination.mkdir(parents=True, exist_ok=True)
    manifest = {'repo': repo, 'runId': run_id, 'headSha': run['head_sha'], 'artifacts': []}
    for artifact in artifacts:
        source = artifact['workflow_run']
        if artifact['expired'] or source['id'] != run_id or source['head_sha'] != run['head_sha']:
            raise ValueError('Artefacto expirado o procedencia incompatible')
        archive = subprocess.check_output(['gh', 'api', f'repos/{repo}/actions/artifacts/{artifact["id"]}/zip'])
        digest = 'sha256:' + hashlib.sha256(archive).hexdigest()
        if digest != artifact.get('digest'):
            raise ValueError('Digest ZIP ausente o incompatible')
        with zipfile.ZipFile(io.BytesIO(archive)) as zipped:
            files = [n for n in zipped.namelist() if not n.endswith('/')]
            if files != [artifact['name'] + '.json']:
                raise ValueError('Contenido inesperado en artefacto')
            data = zipped.read(files[0])
        target = destination / artifact['name'] / files[0]
        target.parent.mkdir()
        target.write_bytes(data)
        manifest['artifacts'].append({'id': artifact['id'], 'name': artifact['name'],
                                     'runId': source['id'], 'headSha': source['head_sha'],
                                     'archiveDigest': digest, 'file': str(target.relative_to(destination)),
                                     'sha256': hashlib.sha256(data).hexdigest()})
    (destination / 'provenance.json').write_text(json.dumps(manifest, indent=2) + '\n')
    return manifest


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('run', type=int)
    parser.add_argument('destination')
    parser.add_argument('--repo', default='EcomRodrii/pilates-saas')
    args = parser.parse_args()
    download(args.repo, args.run, args.destination)
