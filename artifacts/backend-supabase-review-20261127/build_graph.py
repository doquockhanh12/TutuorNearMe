"""Build the local Graphify snapshot from tracked backend TypeScript and migrations."""

from collections import Counter
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import subprocess
import sys

from graphify.detect import detect, save_manifest


ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent / 'graphify-out'
SCOPES = ('apps/api/src', 'supabase/migrations')


def main():
    OUT.mkdir(exist_ok=True)
    tracked = set(subprocess.check_output(
        ['git', '--no-pager', 'ls-files', '-z', '--', *SCOPES], cwd=ROOT,
    ).decode('utf-8').split('\0'))
    files = []
    skipped_sensitive = []
    for scope in SCOPES:
        result = detect(ROOT / scope, follow_symlinks=False, google_workspace=False, cache_root=OUT.parent,
                        extra_excludes=['*.spec.ts', '*.test.ts', '*.md'])
        skipped_sensitive.extend(result.get('skipped_sensitive', []))
        for value in result.get('files', {}).get('code', []):
            path = Path(value)
            relative = path.relative_to(ROOT).as_posix()
            if relative in tracked and path.suffix in {'.ts', '.sql'} and not path.name.endswith(('.spec.ts', '.test.ts')):
                files.append(path)
    files = sorted(set(files))
    if not files or len(files) > 500:
        raise RuntimeError(f'Unexpected scoped corpus size: {len(files)}')

    detection = {'scan_root': str(ROOT), 'files': {'code': list(map(str, files))},
                 'total_files': len(files), 'skipped_sensitive': skipped_sensitive,
                 'total_words': sum(len(path.read_text(encoding='utf-8-sig').split()) for path in files)}
    print('Corpus:', dict(Counter(path.suffix for path in files)), 'words:', detection['total_words'],
          'sensitive skips:', skipped_sensitive, flush=True)
    (OUT / '.graphify_python').write_text(sys.executable, encoding='utf-8')
    (OUT / '.graphify_root').write_text(str(ROOT), encoding='utf-8')

    spec = spec_from_file_location('repo_graphify_build', ROOT / 'graphify-out/build_backend_graph.py')
    builder = module_from_spec(spec)
    spec.loader.exec_module(builder)
    builder.OUT = OUT
    builder.write('.graphify_detect.json', detection)
    # Isolate this extraction cache from the older tracked Graphify run.
    from graphify.extract import extract
    ast = extract(files, cache_root=OUT.parent, root=ROOT, max_workers=4)
    builder.write('.graphify_extract.json', ast)
    builder.build()
    parsed = {str(node.get('source_file', '')).replace('\\', '/') for node in ast['nodes']}
    coverage = {'detected_by_suffix': dict(Counter(path.suffix for path in files)),
                'sources_with_nodes_by_suffix': dict(Counter(Path(path).suffix for path in parsed if path)),
                'no_node_sources': [path.relative_to(ROOT).as_posix() for path in files
                                    if path.relative_to(ROOT).as_posix() not in parsed
                                    and path.as_posix() not in parsed]}
    builder.write('coverage.json', coverage)
    save_manifest(detection['files'], manifest_path=str(OUT / 'manifest.json'), root=ROOT)
    print(json.dumps(coverage), flush=True)


if __name__ == '__main__':
    main()
