import type { GrammarAST } from 'langium';

/** The comment that stands in front of a key in the grammar, as one line of text without `/**`, the stars and `*\/`. */
export function commentOf(keyword: GrammarAST.Keyword): string | undefined {
    const comment = (keyword as { $comment?: string }).$comment;
    return comment?.replace(/\s*\n\s*\*(?!\/)\s?/g, ' ').replace(/^\/\*\*\s*|\s*\*\/$/g, '').trim();
}
