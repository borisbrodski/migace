// A module of a run for names that a test gives to the thread of the databases: it says what it was asked, and asks
// the database of the thread one thing, so that the test sees that the run happened there.
export async function statesOfParts(database, schema, ledgerPrefix, parts) {
    const [{ here }] = await database.query('select current_setting($1) as here', ['server_version_num']);
    return { before: parts.map(() => new Map([[`${schema}/${ledgerPrefix}`, new Map([['version', String(here).length > 0 ? 'asked there' : '']])]])), undecided: [] };
}
