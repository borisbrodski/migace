# table.py <results.jsonl>... — the table of T10: the last result of each change, with the verdicts of verdicts.json. Writes Markdown.
# A line that is not clean and has no verdict is printed as OPEN, and the exit code is 1.
import json, os, re, sys, collections
here = os.path.dirname(os.path.abspath(__file__)); verdicts = json.load(open(f'{here}/year/verdicts.json')); kinds = verdicts['kinds']; last = {}
for name in sys.argv[1:]:
    for line in open(name): one = json.loads(line); last[(one['change'], one['way'])] = one
doc = lambda c: json.load(open(f'{here}/year/{c}/change.json'))['doc'].rstrip('.').replace('|', '/')
def own(c, way):
    # The player wrote more into the snippet than the answers to the todos: patterns of "edits", or a copy that no todo proposes.
    change = json.load(open(f'{here}/year/{c}/change.json')); return any(change.get(k) for k in ('edits', 'editsPlain' if way == 'plain' else 'editsRolling')) or isinstance(change.get('copies'), dict)
def verdict(change, way):
    one = last.get((change, way))
    if one is None: return 'open', 'not played'
    if all(s['right'] for s in one['steps']): return ('hand' if own(change, way) else 'right'), f"{one['compared']:,} values"
    for pattern, kind, text in verdicts[way]:
        if re.fullmatch(pattern, change): return kind, text
    return 'open', 'OPEN: ' + next(s['what'] for s in one['steps'] if not s['right'])
groups = [('field', 'Fields'), ('type', 'Types'), ('enum', 'Enums'), ('key', 'Keys'), ('ref', 'References'), ('entity', 'Entities'), ('project', 'The project'), ('pair', 'Two changes at once')]
changes = sorted({c for c, _ in last}); counts = {w: collections.Counter(verdict(c, w)[0] for c in changes) for w in ('plain', 'rolling')}; out = []
out.append('| | ' + ' | '.join(kinds[k] for k in kinds) + ' |\n|---|' + '---|' * len(kinds))
for w, title in (('plain', 'Application stopped'), ('rolling', 'Rolling upgrade')): out.append(f'| {title} | ' + ' | '.join(str(counts[w][k]) for k in kinds) + ' |')
known = [g for g, _ in groups]
for group, title in groups + [(None, 'Others')]:
    mine = [c for c in changes if (c.split('-')[0] == group if group else c.split('-')[0] not in known)]
    if not mine: continue
    out.append(f'\n## {title}\n\n| The change | `mig make` | Application stopped | Rolling upgrade |\n|---|---|---|---|')
    for c in mine:
        one = last.get((c, 'plain')) or last[(c, 'rolling')]; todos = len(one['todos']) if isinstance(one['todos'], list) else one['todos']; parts = len(one['parts']) if isinstance(one['parts'], list) else one['parts']
        cell = lambda w: (lambda k, t: f'{kinds[k]}' + (f', {t}' if k in ('right', 'hand') else f': {t}'))(*verdict(c, w))
        out.append(f"| {doc(c)}<br>`{c}` | {parts} part{'s' * (parts != 1)}{f', {todos} `todo`' if todos else ''} | {cell('plain')} | {cell('rolling')} |")
print('\n'.join(out)); left = [(c, w) for c in changes for w in ('plain', 'rolling') if verdict(c, w)[0] == 'open']
if left: print('\n'.join(f'OPEN {c} {w}: {verdict(c, w)[1]}' for c, w in left), file=sys.stderr); sys.exit(1)
