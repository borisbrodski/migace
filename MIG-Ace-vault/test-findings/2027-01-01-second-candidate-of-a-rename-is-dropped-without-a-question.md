---
type: finding
date: 2027-01-01
commit: 788737a
spec: T11, M7.40-AC-02 to AC-04
severity: misleads
status: in a spec
---

# Two columns go and one comes: only one of the two is asked about, and the other goes without a word

## What I did

`mail` becomes `email` and gets longer, and in the same commit `fax` goes:

```sql
-- 1.0.0
create table customer (id bigint primary key, mail varchar(50), fax varchar(100));
-- 1.1.0
create table customer (id bigint primary key, email varchar(100));
```

## What I expected, and why

*Generated snippets*: "A column that goes and a column that comes in one table are asked about when their types are of one family." Both `mail` and `fax` are texts that go, and `email` is a text that comes.

## What I saw

`mig make --batch` offers the wrong one, because its type is equal:

```text
    ~ customer-rename-column-fax (todo)
    - customer-drop-column-mail
      ! drops data

Removed without confirmation: column customer.mail.

  … Decide whether customer.fax is renamed to customer.email; if not, add customer.email and remove customer.fax
```

Whoever knows that `fax` is not `email` does what the `todo` says: adds `email`, removes `fax`. Then the build passes, and the addresses of all customers are gone with `customer-drop-column-mail`. The `todo` does not say that `mail` is a candidate too.

In a terminal the second candidate is not asked about either:

```text
Is this a rename of column customer.fax to customer.email? [y/N] n
Remove column customer.mail? Its data is lost. [Y/n]
Remove column customer.fax? Its data is lost. [Y/n]
```

## How often

Every time. It needs two columns that go, one that comes, and the wrong one nearer in its type. The pairing is otherwise very good: of 19 cases with up to five columns at once, such as a naming strategy, prefixes, numbers at the end, another order, and names in another language, 17 were paired as a person would, and one of the other two is a question that has to be asked.

## What I think the cause is

The closest fit is paired first and both columns leave the list. An equal type seems to weigh more than a name that holds the other one.

Two things would help: the `todo` names every candidate ("or `customer.mail`, which goes as well"), and in a terminal a "no" leads to the next candidate before the question whether its data may go. And the drop of a column that was a candidate could be a `todo` of its own, as the page promises that such a column "is still one column".

## The scenario as data

`MIG=<mig.mjs> SHOW=1 node tests/field/make/pairs.mjs "new length"`; the other 18 cases are in the same file.

**The same with whole tables, 2027-01-02, acdd7ed (T14).** `reader` and `helper` have equal columns, and `reader` becomes `customer`:

```text
Is this a rename of table helper to customer? [y/N] n
Remove table helper? Its data is lost. [Y/n]
Remove table reader? Its data is lost. [Y/n]
```

The right pair is never offered. With two renames at once, `reader` to `customer` and `helper` to `staff`, both questions name the wrong pair, and two times "no" leads to the removal of both tables.

ThingsBoard 3.8 does this with three tables. Offered were

| `mig make` asks | what ThingsBoard did |
|---|---|
| `oauth2_client_registration` to `domain` | `oauth2_domain` to `domain` |
| `oauth2_client_registration_info` to `oauth2_client` | `oauth2_registration` to `oauth2_client` |
| `oauth2_domain` to `mobile_app` | `oauth2_mobile` to `mobile_app` |

The two sources in the upper rows are tables that an older release left behind, empty at most customers. Three times "yes" is a schema that is right, a green proof, and every login through another service gone. What helps is the rename written by hand **before** `mig make`, in a snippet of its own: then it knows the tables and writes the rest. No page says so.

`MIG= node tests/field/make/which-table.mjs`
