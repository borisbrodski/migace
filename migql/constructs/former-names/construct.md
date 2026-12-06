# former-names

The names that a part had before, or the slugs that a snippet had before, without date and time.

```text
former-names: <name>
former-names: [<name>, <name>]
```

## Rules

- A part that ran under a former name is done. It does not run again, and a step that failed under the old name continues under the new one.
- A condition `ran <slug>.<part>` finds the part by its present names and by its former names, for the slug and for the part. A released snippet that names the old name is not edited.
- A former name belongs to one part, or to one snippet, only. It is not the present name, and not the name of another part of the snippet or the slug of another snippet.
- The name of a part and its former names do not count for its checksum.
- A run that finds a record of a part that the script does not know, in a snippet with a part that did not run, stops before that snippet and proposes `former-names`.

## For administrators

Changes no statement and takes no lock: the ledger finds a part or a snippet that ran under an older name. A part that ran under one of its former names does not run again.
