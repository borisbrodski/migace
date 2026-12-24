# tests/switching

The three projects on which switching rolling upgrades on and off was tried (M7.13).

```sh
node tests/switching/make.mjs <folder>
```

writes `<folder>/empty`, `<folder>/busy` and `<folder>/bookshop`, each made from the bookshop with the commands of the built `mig`. None has rolling upgrades switched on. The projects are not committed: a release file holds the fingerprint of a script, and a committed copy would hold one of a script of yesterday.

The acceptance test `tests/acceptance/switching.slow.test.ts`, of the slow stage, makes the busy project and follows the manual of the website on it.
