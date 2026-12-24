# MIG-Ace for VS Code

Validation, completion, hover and quick fixes for the snippets of [MIG-Ace](https://migace.openbrod.org), `*.migql.yaml`, and the commands `compile`, `test` and `make` in the palette. The manual is [Editor support](https://migace.openbrod.org/docs/editor-support/).

- The extension starts for a workspace that has a project of MIG-Ace, which is a folder with a file `migace.yaml`, and for a snippet. It starts nothing for the YAML files of another project.
- The language server is the one of the npm package `migace` that the project has installed, so the editor and the build know the same MigQL. A project without the package gets the server that the extension brings. The status bar says which one runs.
- It needs no Node on the computer: the server runs with the Node of VS Code.
- It checks and completes the names of tables and columns as they are when a run reaches each part of a snippet. For that the language server keeps the schema of the project in a PostgreSQL in memory, about 600 MB, and its state in `.migace/state/` of the project, which git does not see. A snippet that is only opened has basic support and costs nothing: the names start with the first edit, or when you have looked at the snippet for five seconds. A name that was checked has a colour, a part whose names cannot be checked is grey, and the status bar says `basic support` or why names are not checked. `editor.schema-state: off` in `migace.local.yaml` switches it off.
- A release file is opened read-only: `mig release` writes it, and nobody edits it.

## For developers of MIG-Ace

This folder is a project of its own, with its own lock. It is not a package of the workspace, so that the tools of VS Code are no dependency of the npm package.

| File | What it is |
|---|---|
| `src/project.ts` | What needs no VS Code: the project of a file, what a file is for MIG-Ace, and the language server to start. Its tests are `test/unit/`, in the fast stage: `npm run test:editor` at the root. |
| `src/extension.ts` | The extension: it starts one language server for each project, shows it in the status bar with what the server says about the names of the file (`migace/names`), runs the commands of the palette and shows their output in a terminal, and makes a release file and an archived snippet read-only. |
| `build.mjs` | Bundles the extension and its tests into `out/`, and installs the npm package of `npm run package` into `server/` with its dependencies. |
| `test/e2e/` | Tests that drive a real VS Code, in `suite/in-vscode.test.ts`; they run inside the extension host, not with Vitest. `run.mjs` downloads VS Code into `.vscode-test/` once and starts it twice: with a copy of the bookshop, and with a project that has nothing of MIG-Ace. With `--vsix <file> --workspace <folder>` it installs a packed extension into a VS Code that has nothing else, and opens a copy of the folder. |
| `pack.mjs` | Packs the built extension as a `.vsix` file, from a folder of its own. `npm run stage` at the root calls it. |

```sh
npm run test:vscode   # at the root: builds the npm package, installs the tools of this folder, and runs the tests in VS Code
```

- The tests open windows of VS Code with settings and extensions of their own, in temporary folders. On Linux without a screen, run them under `xvfb-run -a`.
- `MIGACE_VSCODE_VERSION` names another version of VS Code than `stable`, `MIGACE_VSCODE_CACHE` another folder for the download, and `MIGACE_E2E_DEBUG=1` prints what the language client and the server say.
