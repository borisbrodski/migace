#!/usr/bin/env python3
"""count-year.py — counts the lines of t10-played.md and compares them with the table at its top.   python3 count-year.py [--write]"""
import collections, pathlib, re, sys
page = pathlib.Path(__file__).resolve().parents[3] / 'MIG-Ace-vault/test-findings/t10-played.md'; text = page.read_text()
kinds = ['right', 'right by hand', 'by the change itself', 'finding', 'no way', 'not judged', 'open']; count = {2: collections.Counter(), 3: collections.Counter()}; lines = 0
for line in text.split('\n'):
    cells = [cell.strip() for cell in line.strip().strip('|').split(' | ')]
    if not re.match(r'^\|.*<br>`[a-z0-9-]+`', line) or len(cells) < 4: continue
    lines += 1
    for at in (2, 3): count[at][max((kind for kind in kinds if cells[at].startswith(kind)), key=len, default=f'? {cells[at][:60]}')] += 1
for at, name in ((2, 'Application stopped'), (3, 'Rolling upgrade')):
    row = f"| {name} | {' | '.join(str(count[at][kind]) for kind in kinds)} |"; strange = [kind for kind in count[at] if kind.startswith('?')]; old = re.search(rf'^\| {name} \|.*$', text, re.M).group(0)
    print(row, 'as in the page' if old == row else f'THE PAGE HAS {old}', strange or ''); text = text.replace(old, row)
print(lines, 'lines'); '--write' in sys.argv and page.write_text(text)
