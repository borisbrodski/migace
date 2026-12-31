# jq -rs -f summary.jq *.jsonl | column -t   — one line for each case of runs-at-once.sh
def n(f): map(select(f)) | length;
["setup","entry","load","runs","tries","overlap","two_changed","ledger_overlap","max_lock_sessions","went_through","no_run_through","waited","lock_left","again_waited","schema_differs"],
(group_by([.name,.entry,.load,.runs])[] | [.[0].name,.[0].entry,.[0].load,.[0].runs,length,
  n(.changes.overlap), n((.changes.of|length)>1), n(.ledger_overlap), (map(.lock_sessions)|max),
  n(.said|index("done")), n((.said|index("done"))|not), n(.said|index("waits")), n(.lock_left!="none"), n(.again!="0"), n(.same_schema|not)]) | @tsv
