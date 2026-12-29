# tests/package

The npm package `migace`, used as a user uses it: built, installed with `npm install <file>` into an empty folder outside the repository, and run through `npx migace`.

`npm run test:package` builds the package first. The install asks the npm registry for the dependencies of the package, so this stage needs the network; it is no part of `npm test`. The workflow runs it on Linux, Windows and macOS.
