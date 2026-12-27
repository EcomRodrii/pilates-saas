import importlib.util
import json
import hashlib
import pathlib
import shutil
import subprocess
import tempfile
import unittest
from unittest import mock
import contextlib
import io

ROOT = pathlib.Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('report', ROOT / 'scripts/ci/informe-e2e.py')
report = importlib.util.module_from_spec(spec)
spec.loader.exec_module(report)


class DurationsTest(unittest.TestCase):
    def fixture(self):
        return {'stats': {'duration': 70, 'unexpected': 0}, 'suites': [{'file': 'root.spec.ts', 'suites': [
            {'file': 'helper.ts', 'specs': [{'file': 'helper.ts', 'tests': [
                {'projectName': 'chromium', 'results': [{'duration': 10, 'status': 'failed'}, {'duration': 20, 'retry': 1, 'status': 'passed'}]},
                {'projectName': 'webkit-publico', 'results': [{'duration': 40, 'status': 'passed'}]}]}]}]}]}

    def test_projects_helpers_retries(self):
        projects, specs, retries, failures, counts = report.summarize(self.fixture())
        self.assertEqual(projects, {'chromium': 30, 'webkit-publico': 40})
        self.assertEqual(specs, {'root.spec.ts': 70})
        self.assertEqual((retries, failures), (1, 1))
        self.assertEqual(counts['chromium']['tests'], 1)
        self.assertEqual(counts['chromium']['attempts'], 2)

    def test_non_comparable_runs_continue(self):
        def api(repo, path):
            number = int(path.split('/')[2])
            return {'head_sha': 'a' * 40, 'event': 'push', 'conclusion': 'cancelled' if number == 1 else None,
                    'run_attempt': 2 if number == 2 else 1, 'status': 'in_progress'}
        output = io.StringIO()
        with mock.patch.object(report, 'api', side_effect=api), mock.patch('sys.argv', ['report', '1', '2', '3', '--artifacts', '/tmp/unused']), contextlib.redirect_stdout(output):
            report.main()
        data = json.loads(output.getvalue())
        self.assertEqual(len(data['runs']), 3)
        self.assertTrue(all(not r['comparable'] and r['non_comparable_reason'] for r in data['runs']))
        self.assertEqual(data['by_event']['push']['runs'], 3)

    def test_invalid_duration(self):
        data = self.fixture()
        data['suites'][0]['suites'][0]['specs'][0]['tests'][0]['results'][0]['duration'] = float('nan')
        with self.assertRaises(ValueError):
            report.summarize(data)

    def test_generator_and_duplicate_rejection(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            (root / 'scripts').mkdir()
            (root / 'e2e').mkdir()
            (root / 'input').mkdir()
            (root / 'e2e/root.spec.ts').touch()
            (root / 'e2e/new.spec.ts').touch()
            shutil.copy(ROOT / 'scripts/perfil-duraciones-e2e.js', root / 'scripts')
            (root / 'input/one.json').write_text(json.dumps(self.fixture()))
            for i in range(11):
                (root / f'input/empty{i}.json').write_text(json.dumps({'stats': {'duration': 0, 'unexpected': 0}, 'suites': []}))
            def manifest():
                entries = []
                for i, file in enumerate(sorted(p for p in (root / 'input').glob('*.json') if p.name != 'provenance.json'), 1):
                    if file.name == 'provenance.json':
                        continue
                    name = f'timings-{i}'
                    target = root / 'input' / name / (name + '.json')
                    target.parent.mkdir(exist_ok=True)
                    target.write_bytes(file.read_bytes())
                    entries.append({'name': name, 'runId': 1, 'headSha': 'a' * 40, 'file': f'{name}/{name}.json', 'sha256': hashlib.sha256(target.read_bytes()).hexdigest()})
                (root / 'input/provenance.json').write_text(json.dumps({'runId': 1, 'headSha': 'a' * 40, 'artifacts': entries}))
            manifest()
            cmd = ['node', str(root / 'scripts/perfil-duraciones-e2e.js'), str(root / 'input')]
            subprocess.run(cmd, check=True, capture_output=True)
            profile = json.loads((root / 'e2e/.duration-profile.json').read_text())
            self.assertEqual(profile['profiles'], [{'file': 'root.spec.ts', 'duration': 70, 'seconds': 0}])
            self.assertEqual(profile['fallback'], ['new.spec.ts'])
            self.assertEqual(profile['sourceProjectsMs'], {'chromium': 30, 'webkit-publico': 40})
            provenance = root / 'input/provenance.json'
            original = provenance.read_text()
            bad = json.loads(original)
            bad['artifacts'][0]['headSha'] = 'b' * 40
            provenance.write_text(json.dumps(bad))
            self.assertNotEqual(subprocess.run(cmd, capture_output=True).returncode, 0)
            provenance.write_text(original)
            target = root / 'input' / bad['artifacts'][0]['file']
            target.write_text('{}')
            self.assertNotEqual(subprocess.run(cmd, capture_output=True).returncode, 0)
            (root / 'input/empty0.json').write_text(json.dumps(self.fixture()))
            manifest()
            result = subprocess.run(cmd, capture_output=True)
            self.assertNotEqual(result.returncode, 0)


if __name__ == '__main__':
    unittest.main()
