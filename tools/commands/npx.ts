/**
 * Whether a text writes the command of MIG-Ace as `npx mig`. npm has a package named `mig` of another author: in a
 * folder where MIG-Ace is not installed, `npx mig` downloads that package and runs it. Through `npx` the command is
 * `npx migace`, the name of the package of MIG-Ace, with or without options of `npx` before it.
 */
export function teachesNpxMig(text: string): boolean {
    return /\bnpx(?:\s+--?[A-Za-z][A-Za-z-]*)*\s+mig(?![A-Za-z0-9_@/.-])/.test(text);
}
