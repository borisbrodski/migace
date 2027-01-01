import { describe, expect, test } from 'vitest';
import { hasSqlValueWord, isPartSlug, migqlDefault, migqlType, name, partSlug, postgresqlType, slug } from '../../src/make/sql.js';
import { column } from './models.js';

// M6.1-AC-17, choice 2: where MigQL cannot say it, the part is native.
describe('A type in MigQL', () => {
    test.each([
        [['character varying', '100'], 'varchar(100)'],
        [['character varying'], 'varchar'],
        [['numeric', '12,2'], 'numeric(12, 2)'],
        [['numeric'], 'numeric'],
        [['integer'], 'integer'],
        [['bigint'], 'bigint'],
        [['text'], 'text'],
        [['boolean'], 'boolean'],
        [['date'], 'date'],
        [['timestamp without time zone'], 'timestamp'],
        [['timestamp without time zone', '3'], 'timestamp(3)'],
        [['timestamp with time zone'], 'timestamptz'],
        [['character', '3'], 'char(3)'],
        [['double precision'], 'double precision'],
    ])('%j is %s', ([type, details], written) => {
        expect(migqlType(column('c', type, details))).toBe(written);
    });

    test.each([['smallint'], ['uuid'], ['jsonb'], ['bytea'], ['integer[]']])('%s is none', type => {
        expect(migqlType(column('c', type))).toBeUndefined();
    });
});

describe('A type in PostgreSQL', () => {
    test.each([
        [['character varying', '100'], 'character varying(100)'],
        [['numeric', '12,2'], 'numeric(12,2)'],
        [['timestamp without time zone', '3'], 'timestamp(3) without time zone'],
        [['time with time zone', '0'], 'time(0) with time zone'],
        [['smallint'], 'smallint'],
        [['uuid'], 'uuid'],
        [['text[]'], 'text[]'],
        [['character varying[]', '10'], 'character varying(10)[]'],
        [['timestamp with time zone[][]', '3'], 'timestamp(3) with time zone[][]'],
    ])('%j is %s', ([type, details], written) => {
        expect(postgresqlType(column('c', type, details))).toBe(written);
    });
});

// A default is written so that PostgreSQL stores the same text again: the check after writing compares that text.
describe('A default in MigQL', () => {
    test.each([
        ['0', '0'],
        ['1.5', '1.5'],
        ["'-1'::integer", '-1'],
        ["'-2.5'::numeric", '-2.5'],
        ['true', 'true'],
        ['false', 'false'],
        ["'BRONZE'::character varying", "'BRONZE'"],
        ["'it''s'::text", "'it''s'"],
        ["''::character varying", "''"],
        ["'2026-01-01'::date", "date '2026-01-01'"],
        ["'2026-01-01 10:00:00'::timestamp without time zone", "timestamp '2026-01-01 10:00:00'"],
        ["'2026-01-01 10:00:00+00'::timestamp with time zone", "timestamptz '2026-01-01 10:00:00+00'"],
        // M6.4-AC-04
        ['CURRENT_DATE', 'current_date'],
        ['CURRENT_TIMESTAMP', 'current_timestamp'],
    ])('%s is %s', (written, migql) => {
        expect(migqlDefault(written)).toBe(migql);
    });

    // now() is PostgreSQL's own spelling, and PostgreSQL would store current_timestamp in its place.
    test.each([["nextval('seq'::regclass)"], ['gen_random_uuid()'], ["'{}'::jsonb"], ['(1 + 2)'], ['CURRENT_TIME'], ['LOCALTIMESTAMP'], ['now()']])('%s is none', written => {
        expect(migqlDefault(written)).toBeUndefined();
    });
});

describe('An expression of PostgreSQL with a word that is a value in SQL and a name in MigQL', () => {
    test.each([['(at <= CURRENT_TIME)'], ['(owner = CURRENT_USER)'], ['(at < LOCALTIMESTAMP)'], ['(who = SESSION_USER)'], ['(who = USER)']])('%s has one', expression => {
        expect(hasSqlValueWord(expression)).toBe(true);
    });

    test.each([['(price_cents >= 0)'], ["(state = 'CURRENT_DATEX')"], ['(user_id > 0)'], ['(current_dates > 0)'], ['(day <= CURRENT_DATE)'], ['(at <= CURRENT_TIMESTAMP)']])('%s has none', expression => {
        expect(hasSqlValueWord(expression)).toBe(false);
    });
});

describe('A name', () => {
    test.each([['customer', 'customer'], ['order_item', 'order_item'], ['Customer', '"Customer"'], ['Loyalty Level', '"Loyalty Level"'], ['order', '"order"'], ['user', '"user"'], ['a"b', '"a""b"'], ['where', '"where"'], ['left', '"left"']])(
        '%s is written %s', (written, quoted) => {
            expect(name(written)).toBe(quoted);
        });

    test.each([['order_item', 'order-item'], ['ix_Orders__customer', 'ix-orders-customer'], ['Loyalty Level', 'loyalty-level'], ['_x_', 'x']])('%s as a slug is %s', (written, expected) => {
        expect(slug(written)).toBe(expected);
    });

    // Found by the tester on 1 January 2027: a table "2fa_token" gave the part "2fa-token-create-table", which MigQL does not read.
    test.each([['2fa-token-create-table', 'the-2fa-token-create-table'], ['orders-add-note', 'orders-add-note'], ['7', 'the-7']])('the name of a part begins with a letter: %s becomes %s', (written, expected) => {
        expect(partSlug(written)).toBe(expected);
        expect(isPartSlug(expected)).toBe(true);
    });

    test.each(['2fa-token', 'Orders', 'a_b', '', '-a'])('%s is no name of a part', written => {
        expect(isPartSlug(written)).toBe(false);
    });
});
