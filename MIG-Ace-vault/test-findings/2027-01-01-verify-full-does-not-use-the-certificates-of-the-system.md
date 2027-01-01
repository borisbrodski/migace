---
type: finding
date: 2027-01-01
commit: 6687ce2 (product as of c956427)
spec: T12
severity: misleads
status: in a spec
---

# `sslmode=verify-full` without `sslrootcert` does not connect; the page says it takes the certificates of the system

## What I did

*Upgrading from a command line*, in a container with Java 11 and nothing else. The server has a certificate for `db.example.org`. Its authority is known to the system (`update-ca-certificates`) and to Java (`keytool -importcert -cacerts`). The connection is written as the page writes `staging` and its three clouds:

```yaml
url: jdbc:postgresql://db.example.org:5432/bookshop?sslmode=verify-full
```

## What I expected, and why

> `sslmode=verify-full` encrypts the connection and checks the certificate of the server against the one of `sslrootcert`, or against the certificates of your system.

And the note of the runner itself: "Add sslmode=verify-full to the address, and the certificate of the server is checked too."

## What I saw

```text
$ bin/migace-runner status --connection staging
No connection to the database: Could not open SSL root certificate file /root/.postgresql/root.crt.
```

## How often

Always, with each of these addresses, also those of the clouds. Nothing is unsafe: the runner does not connect.

What works:

| Address | |
|---|---|
| `…?sslmode=verify-full&sslrootcert=/etc/ssl/certs/db-ca.pem` | connects, and refuses a server of another name |
| `…?sslmode=verify-full&sslfactory=org.postgresql.ssl.DefaultJavaSSLFactory` | connects, with the certificates that **Java** knows, not those of the system |
| `…?sslmode=verify-full&sslrootcert=system`, as psql has it | "Could not open SSL root certificate file system." |

## What I think the cause is

The JDBC driver does as libpq did: without `sslrootcert` it reads `~/.postgresql/root.crt` and nothing else. The sentence of the page, the examples without `sslrootcert`, the example of `init` and the note of the runner need one of the two addresses that work. In place of the driver's message, the runner could name them.

## The scenario as data

The address above, and any server with TLS.
