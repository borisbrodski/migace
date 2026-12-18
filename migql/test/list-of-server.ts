/**
 * What is wrong between the committed list of the functions of a version and a server of that version, as one
 * sentence; nothing when they agree. `version` is what the server answers to `select version()`.
 *
 * A minor release can add a function, so a server older than the one the list was written from may lack names.
 */
export function problemOfList(version: string, serverNames: string[], lists: Record<number, readonly string[]>, writtenFrom: Record<number, string>): string | undefined {
    const [, major, minor] = /^PostgreSQL (\d+)\.(\d+)/.exec(version) ?? [];
    const list = lists[Number(major)];
    if (list === undefined) {
        return undefined;
    }
    const from = writtenFrom[Number(major)];
    const title = `the list of PostgreSQL ${major}, written from ${from},`;
    const onServer = new Set(serverNames);
    const unknown = serverNames.filter(name => !list.includes(name)).sort();
    if (unknown.length > 0) {
        return `This server has names that ${title} lacks: ${unknown.join(', ')}. Write the lists again: node tools/postgresql-functions.mjs. It says: ${version}`;
    }
    const missing = list.filter(name => !onServer.has(name));
    if (missing.length > 0 && Number(minor) >= Number(from.split('.')[1])) {
        return `T${title.slice(1)} has names that this server lacks: ${missing.join(', ')}. ` +
            `The server may be a build of a distributor, not of the PostgreSQL project. It says: ${version}`;
    }
    return undefined;
}
