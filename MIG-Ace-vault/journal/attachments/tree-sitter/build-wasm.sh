#!/bin/sh
# How the files in built/ were made (2026-12-27). Needs no docker and no emscripten:
# tree-sitter-cli 0.27.3 downloads wasi-sdk 34 (183 MB) and binaryen 132 (111 MB) into $XDG_CACHE_HOME/tree-sitter.
# The cache folder was deleted after the build; this script fetches it again.
set -eu
S=<the folder of the attachments>
export XDG_CACHE_HOME=$S/cache
TS=$S/node_modules/.bin/tree-sitter
NODE=node
mkdir -p $S/built
# sources: src/gmr-postgres (sparse clone, folder plpgsql, commit efc0323), src/njank-plsql (commit c22a1be),
# src/grammar-grove-tsql (commit 6c97fac), src/polyglot/<dialect> (files of npm @relativelyunknown/tree-sitter-sql-polyglot@0.1.0 from unpkg.com)
$TS build --wasm -o $S/built/tree-sitter-plpgsql.wasm $S/src/gmr-postgres/plpgsql
$TS build --wasm -o $S/built/tree-sitter-plsql.wasm $S/src/njank-plsql
$TS build --wasm -o $S/built/tree-sitter-tsql.wasm $S/src/grammar-grove-tsql
for d in postgres mysql mariadb oracle tsql; do
  # the npm package holds parser.c compressed with brotli and no grammar.json: unpack, and name the language
  $NODE -e 'const fs=require("fs"),z=require("zlib");const d=process.argv[1];fs.writeFileSync(d+"/src/parser.c",z.brotliDecompressSync(fs.readFileSync(d+"/src/parser.c.br")))' $S/src/polyglot/$d
  # src/grammar.json ({"name":"<dialect>_sql"}, for tsql {"name":"tsql"}) and an empty grammar.js older than parser.c are already in place
  out=tree-sitter-${d}_sql.wasm; [ $d = tsql ] && out=tree-sitter-tsql_polyglot.wasm
  $TS build --wasm -o $S/built/$out $S/src/polyglot/$d
done
