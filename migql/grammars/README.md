# The grammars for the colours of native SQL

The language server reads the SQL of a native part with a grammar of [tree-sitter](https://tree-sitter.github.io/) and gives an editor the colours of its words (`migql/src/lsp/native-colours.ts`). The grammars are files of WebAssembly, which Node runs as they are: a computer that uses MIG-Ace needs no compiler and runs no script for them.

| File | What it is | Where it comes from |
|---|---|---|
| `postgres.wasm.gz` | The grammar of the SQL of PostgreSQL, compressed with gzip | `tree-sitter-postgres.wasm` of the release v19.0.0 of [gmr/tree-sitter-postgres](https://github.com/gmr/tree-sitter-postgres), as it is: 14,977,858 bytes, SHA-256 `5147a8d6816424d3dc3527e824ff1579d392441a6de5b2ca54e35f2d0314413c` |
| `plpgsql.wasm.gz` | The grammar of PL/pgSQL, compressed with gzip | Built from the folder `plpgsql/` of the sources of the same release, which has no prebuilt file for it: 135,122 bytes, SHA-256 `fae3d23d0758cfc79fc374295cb584e3db08de3b9d2560828bd644ae9c737ba6` |
| `postgres-highlights.scm`, `plpgsql-highlights.scm` | The queries that say which node of a tree is a keyword, a name, a text | `postgres/queries/highlights.scm` and `plpgsql/queries/highlights.scm` of the release, unchanged |
| `LICENSE-tree-sitter-postgres.txt` | The licence of all of them, BSD with three clauses | `LICENSE` of the release |

`tools/grammars/grammars.test.ts` holds the two files against the sizes and digests above.

## Making them again

For a newer release of the grammar. It needs the network once and no docker: the command line of tree-sitter fetches a compiler for WebAssembly, about 300 MB, into the cache folder that is named.

```sh
V=v19.0.0
curl -sLO https://github.com/gmr/tree-sitter-postgres/releases/download/$V/tree-sitter-postgres.wasm
curl -sL https://github.com/gmr/tree-sitter-postgres/releases/download/$V/tree-sitter-postgres.tar.gz | tar xz --one-top-level=src
npm install --no-save tree-sitter-cli@0.27.3          # in a folder outside the repository
XDG_CACHE_HOME=$PWD/cache npx tree-sitter build --wasm -o tree-sitter-plpgsql.wasm src/plpgsql
node -e 'const fs=require("fs"),z=require("zlib");for(const n of ["postgres","plpgsql"])fs.writeFileSync(n+".wasm.gz",z.gzipSync(fs.readFileSync("tree-sitter-"+n+".wasm"),{level:9}))'
```

Then copy the two `.wasm.gz` files, the two queries and the licence here, and write the new sizes and digests into this file and into the test. The runtime is the npm package `web-tree-sitter`, with an exact version in `migql/package.json`; a grammar must be built by the command line of the same version line.
