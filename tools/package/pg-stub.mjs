// In the package "migace" this file stands in for the client of a PostgreSQL server. The command mig works on PGlite
// in the process; only the tests of the repository start a server. So the package does not bring the client.
export default new Proxy({}, {
    get() {
        throw new Error('The package migace has no client for a PostgreSQL server: the command mig works on PGlite in its own process.');
    },
});
