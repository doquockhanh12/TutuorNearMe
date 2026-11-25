"""Reproducible code-only Graphify build; never reads .env or connects to a database."""
from pathlib import Path
import json
import sys
from collections import Counter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'graphify-out'

def read(name):
    return json.loads((OUT / name).read_text(encoding='utf-8'))

def write(name, data):
    (OUT / name).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')

def extract_code():
    from graphify.extract import extract
    detected = read('.graphify_detect.json')
    files = [Path(p) for p in detected['files'].get('code', [])]
    result = extract(files, cache_root=ROOT, root=ROOT, max_workers=4)
    write('.graphify_ast.json', result)
    write('.graphify_semantic.json', {'nodes': [], 'edges': [], 'hyperedges': [], 'input_tokens': 0, 'output_tokens': 0})
    write('.graphify_extract.json', result)
    print(json.dumps({'files_requested': len(files), 'nodes': len(result['nodes']), 'edges': len(result['edges']), 'result_keys': list(result),
        'files_with_nodes': len({n.get('source_file') for n in result['nodes'] if n.get('source_file')})}))

def build():
    from graphify.build import build_from_json
    from graphify.cluster import cluster, score_all
    from graphify.analyze import god_nodes, surprising_connections, suggest_questions
    from graphify.report import generate
    from graphify.export import to_json
    from graphify.diagnostics import diagnose_extraction, format_diagnostic_report
    extraction, detection = read('.graphify_extract.json'), read('.graphify_detect.json')
    graph = build_from_json(extraction, root=str(ROOT), directed=False)
    if graph.number_of_nodes() == 0:
        raise RuntimeError('EMPTY_GRAPH_REFUSED')
    communities = cluster(graph)
    cohesion = score_all(graph, communities)
    names = {'auth': 'Danh tính và phiên', 'identity': 'eKYC và bằng chứng', 'users': 'Hồ sơ và Avatar',
        'admin': 'Quản trị và xét duyệt', 'super-admin': 'Quản lý Admin', 'authorization': 'Chính sách phân quyền',
        'payments': 'Thanh toán và ký quỹ', 'wallet': 'Ví và thu nhập', 'classes': 'Đăng lớp và ghép',
        'requests': 'Yêu cầu học', 'scheduling': 'Xếp lịch và định tuyến', 'lessons': 'Buổi học và điểm danh',
        'tutors': 'Gia sư và tài liệu', 'learners': 'Hồ sơ người học', 'messaging': 'Hội thoại và lời mời',
        'notifications': 'Thông báo', 'reviews': 'Đánh giá', 'appeals': 'Khiếu nại', 'catalog': 'Danh mục',
        'common': 'Hạ tầng dùng chung', 'prisma': 'Truy cập PostgreSQL', 'health': 'Giám sát API', 'offerings': 'Gói dạy',
        'migrations': 'Lịch sử PostgreSQL'}
    labels, summaries = {}, []
    for cid, members in communities.items():
        modules = Counter()
        for node in members:
            file = str(graph.nodes[node].get('source_file', '')).replace('\\', '/')
            if 'apps/api/src/' in file:
                module = file.split('apps/api/src/', 1)[1].split('/')[0]
            elif 'supabase/' in file:
                module = 'migrations'
            else:
                module = 'common'
            modules[module] += 1
        module = modules.most_common(1)[0][0] if modules else 'common'
        labels[cid] = names.get(module, module)
        summaries.append({'community': cid, 'name': labels[cid], 'nodes': len(members), 'cohesion': cohesion.get(cid),
            'sample': [graph.nodes[n].get('label', n) for n in members[:8]], 'modules': modules.most_common(3)})
    gods = god_nodes(graph)
    surprises = surprising_connections(graph, communities)
    questions = suggest_questions(graph, communities, labels)
    if not to_json(graph, communities, str(OUT / 'graph.json'), force=False, community_labels=labels):
        raise RuntimeError('GRAPH_SHRINK_REFUSED')
    tokens = {'input': extraction.get('input_tokens', 0), 'output': extraction.get('output_tokens', 0)}
    report = generate(graph, communities, cohesion, labels, gods, surprises, detection, tokens, str(ROOT), suggested_questions=questions)
    (OUT / 'GRAPH_REPORT.md').write_text(report, encoding='utf-8')
    write('.graphify_analysis.json', {'communities': {str(k):v for k,v in communities.items()},
        'cohesion': {str(k):v for k,v in cohesion.items()}, 'gods': gods, 'surprises': surprises, 'questions': questions})
    write('.graphify_labels.json', {str(k):v for k,v in labels.items()})
    write('community-summary.json', summaries)
    diagnostic = diagnose_extraction(extraction, directed=False, root=str(ROOT))
    write('graph-health.json', diagnostic)
    (OUT / 'graph-health.txt').write_text(format_diagnostic_report(diagnostic), encoding='utf-8')
    print(json.dumps({'nodes': graph.number_of_nodes(), 'edges': graph.number_of_edges(), 'communities': len(communities),
        'health': {k:diagnostic.get(k) for k in ['dangling_endpoint_edges','missing_endpoint_edges','self_loop_edges','directed_same_endpoint_collapsed_edges','undirected_same_endpoint_collapsed_edges']},
        'llm_tokens': tokens}, ensure_ascii=False))

if __name__ == '__main__':
    {'extract': extract_code, 'build': build}[sys.argv[1]]()
