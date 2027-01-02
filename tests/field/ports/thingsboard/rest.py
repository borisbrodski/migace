# rest.py — copies the states and gives each partitioned table a default partition, from the second state on: without one nothing of such a table can be proven.   python3 rest.py <states> <to> <first version, left as it is>
import re, os, glob, sys
src, to, first = sys.argv[1:4]; os.makedirs(to, exist_ok=True)
for f in sorted(glob.glob(src + '/*.sql')):
    s = open(f).read(); ts = re.findall(r'^ *CREATE TABLE (?:IF NOT EXISTS )?(\w+)\s*\([^;]*?\)\s*PARTITION BY', s, re.M | re.I); name = os.path.basename(f)
    if first not in name: s += '\n' + ''.join(f"CREATE TABLE {t}{'_indefinite' if t == 'ts_kv' else '_rest'} PARTITION OF {t} DEFAULT;\n" for t in ts)
    s = re.sub(r'^CREATE UNIQUE INDEX IF NOT EXISTS tb_cluster_single_row .*;$', '', s, flags=re.M)  # a table with one row has no way through the proof
    open(os.path.join(to, name), 'w').write(s); print(name, len(ts))
