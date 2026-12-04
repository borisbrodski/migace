/** Colours a word of the output by its kind, or leaves it as it is when the output has no colours. */
export type Painter = (kind: 'error' | 'warning' | 'ok', text: string) => string;

const CODES = { error: 31, warning: 33, ok: 32 } as const;

export function painter(colours: boolean): Painter {
    return colours ? (kind, text) => `\u001b[${CODES[kind]}m${text}\u001b[0m` : (_kind, text) => text;
}
