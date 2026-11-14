"""
HWPX 출력 틀 만들기 — src/lib/hwpx/template/ 의 파일을 다시 만든다.

웹앱은 이 틀의 header.xml(글자·문단 모양 정의)과 구역 설정 문단을 그대로 쓰고 본문만 채운다.
글자·문단 모양 번호를 바꾸면 src/lib/hwpx/build.ts 의 PARA·CHAR 표도 같이 고쳐야 한다(이 스크립트가 번호를 출력한다).

준비: pip install python-hwpx
실행: python scripts/build-hwpx-template.py
확인: 만들어진 파일로 웹앱에서 HWPX를 받아 한컴오피스 한글에서 열어 본다.
"""
import os, re, shutil, tempfile, warnings, zipfile

warnings.filterwarnings('ignore')
from hwpx.document import HwpxDocument

OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'lib', 'hwpx', 'template')
NS = {
    'http://www.hancom.co.kr/hwpml/2011/head': 'hh',
    'http://www.hancom.co.kr/hwpml/2011/core': 'hc',
    'http://www.hancom.co.kr/hwpml/2011/paragraph': 'hp',
    'http://www.hancom.co.kr/hwpml/2011/section': 'hs',
}


def fix_namespaces(text):
    """ns0: 같은 자동 프리픽스를 한컴 표준(hh/hc/hp/hs)으로 — 안 하면 한글 뷰어에서 빈 쪽이 될 수 있다"""
    for alias, uri in re.findall(r'xmlns:(ns\d+)="([^"]+)"', text):
        if uri in NS:
            new = NS[uri]
            text = text.replace(f'xmlns:{alias}=', f'xmlns:{new}=').replace(f'<{alias}:', f'<{new}:').replace(f'</{alias}:', f'</{new}:')
    return text


doc = HwpxDocument.new()
S = doc.styles
runs = {
    'normal': S.ensure_run(size=10.5),
    'bold': S.ensure_run(size=10.5, bold=True),
    'title': S.ensure_run(size=18, bold=True),
    'meta': S.ensure_run(size=9, color='#555555'),
    'heading': S.ensure_run(size=12, bold=True),
    'history': S.ensure_run(size=9.5, color='#1D4ED8'),
    'org': S.ensure_run(size=10, bold=True),
    'warn': S.ensure_run(size=10, bold=True, color='#B91C1C'),
    'cell': S.ensure_run(size=9.5),
    'cellBold': S.ensure_run(size=9.5, bold=True),
}
paras = [
    ('title', dict(alignment='CENTER', spacing_after_pt=4), 'title'),
    ('meta', dict(alignment='CENTER', spacing_after_pt=2), 'meta'),
    ('body', dict(alignment='JUSTIFY', line_spacing_percent=160), 'normal'),
    ('heading', dict(alignment='LEFT', line_spacing_percent=160, spacing_before_pt=10, spacing_after_pt=2), 'heading'),
    ('jo', dict(alignment='JUSTIFY', line_spacing_percent=160, spacing_before_pt=4), 'bold'),
    ('hang', dict(alignment='JUSTIFY', line_spacing_percent=160, indent_left_mm=4), 'normal'),
    ('ho', dict(alignment='JUSTIFY', line_spacing_percent=160, indent_left_mm=8), 'normal'),
    ('mok', dict(alignment='JUSTIFY', line_spacing_percent=160, indent_left_mm=12), 'normal'),
    ('header', dict(alignment='LEFT', bottom_border=True), 'org'),
    ('cell', dict(alignment='LEFT', line_spacing_percent=130), 'cell'),
    ('cellHead', dict(alignment='CENTER', line_spacing_percent=130), 'cellBold'),
]
for name, _, run in paras:
    doc.add_paragraph(f'@@{name}@@', char_pr_id_ref=runs[run], inherit_style=False)
for i, (_, fmt, _) in enumerate(paras):
    doc.set_paragraph_format(paragraph_index=i + 1, **fmt)  # 0번은 구역 설정 문단

tmp = tempfile.mkdtemp()
path = os.path.join(tmp, 'template.hwpx')
# 표 테두리 — 칸(검은 실선)과 머리 칸(실선 + 옅은 회청색 음영)
borders = {
    'tableLine': doc.ensure_border_fill(border_color='#000000', border_width='0.12 mm'),
    'tableHead': doc.ensure_border_fill(border_color='#000000', border_width='0.12 mm', fill_color='#EEF2F7'),
}
doc.save_to_path(path)
with zipfile.ZipFile(path) as z:
    read = lambda n: fix_namespaces(z.read(n).decode('utf-8'))
    section = read('Contents/section0.xml')
    files = {
        'header.xml': read('Contents/header.xml'),
        'content.hpf': read('Contents/content.hpf'),
        'version.xml': z.read('version.xml').decode('utf-8'),
        'settings.xml': z.read('settings.xml').decode('utf-8'),
        'container.xml': z.read('META-INF/container.xml').decode('utf-8'),
        'container.rdf': z.read('META-INF/container.rdf').decode('utf-8'),
        'manifest.xml': z.read('META-INF/manifest.xml').decode('utf-8'),
    }
shutil.rmtree(tmp)

# 본문의 첫 문단(구역 설정)만 남기고, 단 설정 컨트롤 뒤에 머리말 자리를 둔다
first = section[: section.index('</hp:p>') + len('</hp:p>')]
col_end = first.index('</hp:ctrl>', first.index('<hp:colPr')) + len('</hp:ctrl>')
files['section-head.xml'] = first[:col_end] + '<!--HEADER-->' + first[col_end:]

os.makedirs(OUT, exist_ok=True)
for name, text in files.items():
    with open(os.path.join(OUT, name), 'w', encoding='utf-8', newline='') as f:
        f.write(text)

print('build.ts에 맞춰 확인할 모양 번호:')
for k, v in borders.items():
    print(f'  {k:8s} borderFill {v}')
for m in re.finditer(r'paraPrIDRef="(\d+)"[^>]*>\s*<hp:run charPrIDRef="(\d+)">\s*<hp:t>@@(\w+)@@', section):
    print(f'  {m.group(3):8s} paraPr {m.group(1):>3s}  charPr {m.group(2):>3s}')
