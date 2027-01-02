-- @migace script format=3
\set ON_ERROR_STOP on
\set AUTOCOMMIT on
select set_config('migace.fingerprint', $migace_fingerprint$
-- @migace fingerprint s1:3b6e34b68b1d2b915325d60cec1c49a3c412afc1b8353113f72e7f774942ff05
$migace_fingerprint$, false)
;
-- @migace stored-fingerprint select (xpath('/table/row/value/text()', query_to_xml(format($migace_question$select case when exists (select 1 from %1$I.%2$I r where r.key in ('run', 'phase-run') and r.value <> 'done') then null when exists (select 1 from %1$I.%2$I p where p.key = 'phase') then (select case when p.value like 'finished %%' or (%3$L = 'start' and (p.value like 'started %%' or p.value like 'finishing %%')) then split_part(p.value, ' ', 2) end from %1$I.%2$I p where p.key = 'phase') else (select f.value from %1$I.%2$I f where f.key = 'fingerprint') end as value$migace_question$, run_schema, 'mig_meta', phase), false, false, '')))[1]::text as fingerprint from (select coalesce(nullif(current_setting('migace.schema', true), ''), current_schema()) as run_schema, 'all' as phase) as run where to_regclass(format('%I.%I', run_schema, 'mig_meta')) is not null
do $migace$
begin
    if pg_is_in_recovery() then
        -- refusal: a replica
        raise exception 'This server only reads: it is a replica, and a migration needs the primary, the server that takes writes. Nothing was changed and nothing was locked. Connect to the primary and start the run again. Its address is often the service whose name ends in -rw, or the port of the primary where a proxy has two.';
    end if;
end
$migace$
;
select set_config('migace.session_search_path', current_setting('search_path'), false),
    set_config('migace.session_lock_timeout', current_setting('lock_timeout'), false),
    set_config('migace.session_statement_timeout', current_setting('statement_timeout'), false),
    set_config('migace.session_client_check', current_setting('client_connection_check_interval'), false),
    set_config('migace.session_strings', current_setting('standard_conforming_strings'), false),
    set_config('migace.session_time_zone', current_setting('timezone'), false),
    set_config('migace.session_escape_warning', current_setting('escape_string_warning'), false),
    set_config('migace.session_read_only', current_setting('default_transaction_read_only'), false),
    set_config('migace.session_client_messages', current_setting('client_min_messages'), false),
    set_config('migace.session_pid', pg_backend_pid()::text, false),
    set_config('migace.session_saved', 'yes', false)
;
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
do $migace$
begin
    if coalesce(current_setting('migace.session_pid', true), '') = pg_backend_pid()::text and current_setting('migace.session_strings') <> 'on' then
        raise notice 'This database reads a backslash in an ordinary text another way than the project of this script: standard_conforming_strings is % here, and on for the native SQL of the project. The native SQL of the script is read as the project says, not as this database does, and everything else of the run the standard way. No other session of the database is touched. See https://migace.openbrod.org/docs/host/#a-database-that-reads-a-backslash-the-old-way', current_setting('migace.session_strings');
    end if;
end
$migace$
;
do $migace$
declare
    v_named text[];
    v_unknown text;
    v_unnamed text[];
    v_empty text;
begin
    select coalesce(array_agg(trim(name)), '{}') into v_named
    from unnest(string_to_array(coalesce(current_setting('migace.parameters', true), ''), ',')) as name where trim(name) <> '';
    select string_agg(format('"%s"', name), ', ') into v_unknown from unnest(v_named) as name where name <> all (array['schema', 'extra_schemas', 'lock_timeout', 'lock_attempts', 'lock_pause', 'lock_report', 'statement_timeout', 'replace_objects', 'install', 'dry_run', 'decide_again']::text[]);
    if v_unknown is not null then
        -- refusal: a parameter that is not known
        raise exception 'The parameter % is unknown. The parameters of this script are: schema, extra_schemas, lock_timeout, lock_attempts, lock_pause, lock_report, statement_timeout, replace_objects, install, dry_run, decide_again.', v_unknown;
    end if;
    select array_agg(name order by position) into v_unnamed from unnest(array['schema', 'extra_schemas', 'lock_timeout', 'lock_attempts', 'lock_pause', 'lock_report', 'statement_timeout', 'replace_objects', 'install', 'dry_run', 'decide_again']::text[]) with ordinality as known (name, position)
    where coalesce(current_setting('migace.' || name, true), '') <> '' and name <> all (v_named);
    if cardinality(v_unnamed) = 1 then
        -- refusal: a setting that migace.parameters does not name
        raise exception 'The setting migace.% has a value, and migace.parameters does not name it. A run takes the parameters that migace.parameters names, separated by commas: add % there, or take the value away. With psql both are given the same way, such as PGOPTIONS="-c migace.parameters=install -c migace.install=yes".', v_unnamed[1], v_unnamed[1];
    elsif v_unnamed is not null then
        -- refusal: a setting that migace.parameters does not name
        raise exception 'The settings % have a value, and migace.parameters does not name them. A run takes the parameters that migace.parameters names, separated by commas: add % there, or take the values away. With psql both are given the same way, such as PGOPTIONS="-c migace.parameters=install -c migace.install=yes".',
            (select string_agg('migace.' || name, case when position = cardinality(v_unnamed) then ' and ' else ', ' end order by position) from unnest(v_unnamed) with ordinality as each (name, position)),
            (select string_agg(name, case when position = cardinality(v_unnamed) then ' and ' else ', ' end order by position) from unnest(v_unnamed) with ordinality as each (name, position));
    end if;
    select name into v_empty from unnest(v_named) as name where coalesce(current_setting('migace.' || name, true), '') = '' limit 1;
    if v_empty is not null then
        -- refusal: a parameter without a value
        raise exception 'The parameter % is named in migace.parameters, and the setting migace.% has no value. Give it one, or take the name out of migace.parameters.', v_empty, v_empty;
    end if;
end
$migace$
;
do $migace$
declare
    v_given text := coalesce(current_setting('migace.dry_run', true), '');
    v_again text := coalesce(current_setting('migace.decide_again', true), '');
begin
    if v_given not in ('', 'yes', 'no') then
        -- refusal: a value that a parameter does not take
        raise exception 'The parameter dry_run is "%". It takes yes or no.', v_given;
    end if;
    if v_again not in ('', 'yes', 'no') then
        -- refusal: a value that a parameter does not take
        raise exception 'The parameter decide_again is "%". It takes yes or no.', v_again;
    end if;
    if coalesce(current_setting('migace.install', true), '') not in ('', 'yes', 'no') then
        -- refusal: a value that a parameter does not take
        raise exception 'The parameter install is "%". It takes yes or no.', current_setting('migace.install');
    end if;
    if coalesce(current_setting('migace.replace_objects', true), '') not in ('', 'all') then
        -- refusal: a value that a parameter does not take
        raise exception 'The parameter replace_objects is "%". It takes all.', current_setting('migace.replace_objects');
    end if;
    if coalesce(current_setting('migace.lock_attempts', true), '') !~ '^[0-9]*$' then
        -- refusal: a value that a parameter does not take
        raise exception 'The parameter lock_attempts is "%". It takes a whole number; 0 means that the tries have no limit.', current_setting('migace.lock_attempts');
    end if;
    perform set_config('migace.again', case when v_again = 'yes' then 'yes' else '' end, false);
    perform set_config('migace.dry', case when v_given = 'yes' then 'yes' else '' end, false);
    if v_given <> 'yes' then
        return;
    end if;
    raise notice 'A dry run: it says what a run of this script would do here, and changes nothing.';
    if not has_database_privilege(current_database(), 'TEMPORARY') then
        -- refusal: a dry run without the right for temporary objects
        raise exception 'A dry run cannot be made with the user %: it has no right for temporary objects in the database %, and a dry run makes temporary functions for its session, as every run does. The owner of the database gives the right with: grant temporary on database % to %', current_user, current_database(), quote_ident(current_database()), quote_ident(current_user);
    end if;
end
$migace$
;
select set_config('migace.run_schema', coalesce(nullif(current_setting('migace.schema', true), ''), current_schema()), false)
;
select set_config('migace.failed', '', false), set_config('migace.failed_at', '', false), set_config('migace.refused', '', false), set_config('migace.further', '', false), set_config('migace.gave_up', '', false), set_config('migace.other_session', '', false), set_config('migace.executed', '0', false), set_config('migace.skip', '', false),
    set_config('migace.run', '', false), set_config('migace.try', '', false), set_config('migace.cleanup', '', false), set_config('migace.waited_since', '', false), set_config('migace.mode', '', false),
    set_config('migace.error_code', '', false), set_config('migace.error_message', '', false),
    set_config('migace.dry_stop', '', false), set_config('migace.dry_changed', '', false), set_config('migace.dry_said', '', false),
    set_config('migace.dry_start', '0', false), set_config('migace.dry_finish', '0', false),
    set_config('migace.dry_created', '0', false), set_config('migace.dry_replaced', '0', false), set_config('migace.dry_dropped', '0', false),
    set_config('migace.dry_taken', '0', false), set_config('migace.taken_away', '', false)
;
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
do $migace$
declare
    v_said timestamptz;
    v_holder text;
begin
    -- The lock belongs to the session of the run. In a session of a pool it would stay when the run has gone.
    if not (coalesce(current_setting('migace.session_pid', true), '') = pg_backend_pid()::text) then
        -- refusal: another session
        raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active')) is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'))) end;
    end if;
    -- A session of its own never holds the lock of a run at this moment. One that a pooler shares with another run
    -- does, and PostgreSQL would give the lock to it a second time. The lock stays with the run that took it. A dry run
    -- is asked too: it says what the run would say.
    if exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.database = (select oid from pg_database where datname = current_database())
            and l.classid = 1296648001 and l.objid = quote_ident(current_setting('migace.run_schema'))::regnamespace::oid and l.objsubid = 1) then
        -- refusal: a session that a pooler shares
        perform set_config('migace.failed', 'Another run of a migration script works in this same session of the database: the session held the lock of a run before this run asked for it. That happens behind a pooler in transaction mode, which gives every transaction a session that others use too. This run changed nothing. Connect to the server itself, or through a pooler in session mode, and start the run again.', false);
        return;
    end if;
    -- A dry run changes nothing, so it does not keep a run away: it takes the lock in the shared form, which a run
    -- that goes on refuses, and then it says so and ends.
    if current_setting('migace.dry') = 'yes' then
        if not pg_try_advisory_lock_shared((1296648001::bigint << 32) | quote_ident(current_setting('migace.run_schema'))::regnamespace::oid::bigint) then
            -- refusal: a dry run while a run goes on
            perform set_config('migace.failed', format('A run of the migration script is going on in the schema %s. A dry run waits for nothing: start it again when that run has ended.', current_setting('migace.run_schema')), false);
        else
            perform set_config('migace.lock_taken', 'yes', false);
        end if;
        return;
    end if;
    while not pg_try_advisory_lock((1296648001::bigint << 32) | quote_ident(current_setting('migace.run_schema'))::regnamespace::oid::bigint) loop
        if current_setting('migace.waited_since') = '' then
            perform set_config('migace.waited_since', clock_timestamp()::text, false);
            v_said := clock_timestamp();
        elsif clock_timestamp() - v_said >= coalesce(nullif(current_setting('migace.lock_report', true), ''), '1min')::interval then
            -- The owner's rule is to wait without a limit. So the wait says what it can see of the session that holds the lock.
            v_said := clock_timestamp();
            select coalesce(max(case when (a.state) like 'idle%' then format(' The session that holds the lock (process %s) has been idle for %s%s', l.pid, case when (extract(epoch from clock_timestamp() - a.state_change)) >= 120 then floor((extract(epoch from clock_timestamp() - a.state_change)) / 60)::bigint::text || ' minutes' when (extract(epoch from clock_timestamp() - a.state_change)) >= 60 then '1 minute' when floor(extract(epoch from clock_timestamp() - a.state_change))::bigint = 1 then '1 second' else floor(extract(epoch from clock_timestamp() - a.state_change))::bigint::text || ' seconds' end, case when (extract(epoch from clock_timestamp() - a.state_change)) >= 300 then ': the run may be over, and its lock left behind in a pooler, which keeps a session open when its client has gone. This wait goes on. Look at that session, and end it if no run belongs to it.' else '.' end) else '' end), '') into v_holder
            from pg_locks l left join pg_stat_activity a on a.pid = l.pid
            where l.locktype = 'advisory' and l.granted and l.mode = 'ExclusiveLock' and l.database = (select oid from pg_database where datname = current_database())
                and l.classid = 1296648001 and l.objid = quote_ident(current_setting('migace.run_schema'))::regnamespace::oid and l.objsubid = 1;
            raise notice 'Still waiting for the end of another run of the migration script in the schema %, for %.%', current_setting('migace.run_schema'),
                (select case when (extract(epoch from clock_timestamp() - current_setting('migace.waited_since')::timestamptz)) >= 120 then floor((extract(epoch from clock_timestamp() - current_setting('migace.waited_since')::timestamptz)) / 60)::bigint::text || ' minutes' when (extract(epoch from clock_timestamp() - current_setting('migace.waited_since')::timestamptz)) >= 60 then '1 minute' when floor(extract(epoch from clock_timestamp() - current_setting('migace.waited_since')::timestamptz))::bigint = 1 then '1 second' else floor(extract(epoch from clock_timestamp() - current_setting('migace.waited_since')::timestamptz))::bigint::text || ' seconds' end), v_holder;
        end if;
        commit;
        perform pg_sleep(0.2);
        commit;
    end loop;
    perform set_config('migace.lock_taken', 'yes', false);
end
$migace$
;
select set_config('standard_conforming_strings', 'on', false) where coalesce(current_setting('migace.session_pid', true), '') = pg_backend_pid()::text and coalesce(current_setting('migace.lock_taken', true), '') = 'yes' and exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.granted and l.pid = pg_backend_pid()
        and l.classid = 1296648001 and l.objsubid = 1 and l.database = (select oid from pg_database where datname = current_database()))
;
select set_config('client_min_messages', 'notice', false)
where coalesce(current_setting('migace.session_pid', true), '') = pg_backend_pid()::text and coalesce(current_setting('migace.lock_taken', true), '') = 'yes' and exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.granted and l.pid = pg_backend_pid()
        and l.classid = 1296648001 and l.objsubid = 1 and l.database = (select oid from pg_database where datname = current_database())) and current_setting('client_min_messages') in ('warning', 'error')
;
do $migace$
begin
    if not (coalesce(current_setting('migace.session_pid', true), '') = pg_backend_pid()::text and coalesce(current_setting('migace.lock_taken', true), '') = 'yes' and exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.granted and l.pid = pg_backend_pid()
        and l.classid = 1296648001 and l.objsubid = 1 and l.database = (select oid from pg_database where datname = current_database()))) then
        return;
    end if;
    -- Another zone is one that gives another time: GMT and UTC are two names of one, and so are many others. Two days
    -- of a year, one in each half, tell zones with summer time apart.
    if exists (select 1 from unnest(array[timestamp '2026-01-15 12:00:00', timestamp '2026-07-15 12:00:00']) as day
            where day at time zone current_setting('migace.session_time_zone') <> day at time zone 'UTC') then
        raise notice 'This session came with the time zone %. A run has a time zone of its own, UTC, so that a statement means the same whoever sends the script; the session has its own again after the run.',
            current_setting('migace.session_time_zone');
    end if;
    perform set_config('timezone', 'UTC', false);
end
$migace$
;
select set_config('migace.views', '{"v_order_totals":{"sql":"create view v_order_totals as\n  select o.customer_id,\n         count(*)           as orders,\n         sum(o.total_cents) as total_cents,\n         max(o.created_at)  as last_order_at\n  from orders o\n  group by o.customer_id","checksum":"v1:b96e7210e9ae9f220392021897630ec9185c449642d8010f8c6e32815d2dca72","extras":[]},"v_top_customers":{"sql":"-- Built on v_order_totals: a change of that view replaces this one in the same transaction.\ncreate view v_top_customers as\n  select t.customer_id, c.name, t.total_cents\n  from v_order_totals t\n  join customer c on c.id = t.customer_id\n  where t.total_cents >= 100000","checksum":"v1:8a4e47c59bcac1ce127cdc09f0dcd2fe370781c30778cd650a5e39f68b7b96a1","extras":["comment on view v_top_customers is ''Customers whose orders add up to 1000 or more''"]}}', false), set_config('migace.routines', '["function refresh_order_total()","function sum_order_total()","procedure cancel_open_orders(interval)"]', false)
;
do $migace$
begin
    if coalesce(current_setting('migace.session_pid', true), '') = pg_backend_pid()::text and coalesce(current_setting('migace.lock_taken', true), '') = 'yes' and exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.granted and l.pid = pg_backend_pid()
        and l.classid = 1296648001 and l.objsubid = 1 and l.database = (select oid from pg_database where datname = current_database())) then
        perform set_config('client_connection_check_interval', '1s', false);
    end if;
exception when others then
    null;
end
$migace$
;
select set_config('search_path', (select string_agg(quote_ident(trim(name)), ', ' order by position)
    from unnest(array[current_setting('migace.run_schema')] || string_to_array(coalesce(current_setting('migace.extra_schemas', true), ''), ','))
        with ordinality as schemas (name, position)
    where trim(name) <> ''), false)
where coalesce(current_setting('migace.session_pid', true), '') = pg_backend_pid()::text and coalesce(current_setting('migace.lock_taken', true), '') = 'yes' and exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.granted and l.pid = pg_backend_pid()
        and l.classid = 1296648001 and l.objsubid = 1 and l.database = (select oid from pg_database where datname = current_database()))
;
select set_config('lock_timeout', lock_limit, false), set_config('statement_timeout', statement_limit, false)
from (select coalesce(nullif(current_setting('migace.lock_timeout', true), ''), '500ms') as lock_limit,
    coalesce(nullif(current_setting('migace.statement_timeout', true), ''), '0') as statement_limit) as limits
where coalesce(current_setting('migace.session_pid', true), '') = pg_backend_pid()::text and coalesce(current_setting('migace.lock_taken', true), '') = 'yes' and exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.granted and l.pid = pg_backend_pid()
        and l.classid = 1296648001 and l.objsubid = 1 and l.database = (select oid from pg_database where datname = current_database()))
;
do $migace_in_schema$
begin
    execute replace($migace_body$do $migace$
declare
    v_script text := substring(current_setting('migace.fingerprint') from 'fingerprint (\S+)');
    v_release text := nullif(substring(current_setting('migace.fingerprint') from '-- @migace release ([^\n]*)'), '');
    -- Every snippet that this script ever had, the archived ones too.
    v_uids text[] := array['01JF2A6QW3ZK8M4T7R9B5X0C1D', '01JF4C9S2M7H5K3P8V6N1Y0E4R', '01JFM8W1Y3A5C7E9G1J3L5N7Q9', '01JG1D5R8Y3B6F9J2L4N7Q0T3W', '01JG2K8T5W1Z4C7F0H3M6P9S2V', '01JG3A1D4G7K0N3R6U9X2B5E8H', '01JG3N7V4C8Q1S6W9Y2A5E0H3K', '01JG5R2T8V3X6Z9B1D4F7H0K2M', '01JG8T3B6X9D2F5H7K1M4Q0W8Z', '01JH5P2R4T6V8X0Z2B4D6F8H0K']::text[];
    v_meta jsonb;
    v_phase text;
    v_at text;
    v_database text;
    v_this text;
    v_known text;
    v_snippet text;
    v_message text;
    v_stranger text;
begin
    if current_setting('migace.failed') <> '' or to_regclass(quote_ident(current_setting('migace.run_schema')) || '.mig_meta') is null then
        return;
    end if;
    select coalesce(jsonb_object_agg(key, value), '{}') into v_meta from @migace_schema@.mig_meta
    where key in ('format', 'fingerprint', 'fingerprint-before', 'phase', 'release', 'releases', 'migrated-at', 'name');
    -- The ledger of a newer format is refused by the statement behind this one, with words of its own.
    if (v_meta ->> 'format')::integer > 5 then
        return;
    end if;
    v_phase := v_meta ->> 'phase';
    -- The release that the database is finished at: while a phase finish is on its way, the fingerprint is that of the new release already.
    v_at := case when v_phase like 'finishing %' then v_meta ->> 'fingerprint-before' else v_meta ->> 'fingerprint' end;
    select substring(each from '^(.*) \S+$') into v_known from unnest(string_to_array(v_meta ->> 'releases', ', ')) as each
    where substring(each from ' (\S+)$') = v_script or substring(each from '^(.*) \S+$') = v_release limit 1;
    -- A release is named with its fingerprint, never alone.
    v_database := coalesce('This database is at ' || case when (v_meta ->> 'release') is null then 'a build without a release' when (v_meta ->> 'release') like 'after %' then 'a build after release ' || substring((v_meta ->> 'release') from 7) else 'release ' || (v_meta ->> 'release') end || ' (' || v_at || coalesce('), migrated on ' || left(v_meta ->> 'migrated-at', 10), ')'),
        'This database holds no fingerprint');
    v_this := '. This script is ' || case when (coalesce(v_release, v_known)) is null then 'a build without a release' when (coalesce(v_release, v_known)) like 'after %' then 'a build after release ' || substring((coalesce(v_release, v_known)) from 7) else 'release ' || (coalesce(v_release, v_known)) end || ' (' || v_script;
    if (v_meta ->> 'name') is distinct from nullif(substring(current_setting('migace.fingerprint') from '-- @migace name ([^\n]*)'), '') and (v_meta ->> 'name') is not null and nullif(substring(current_setting('migace.fingerprint') from '-- @migace name ([^\n]*)'), '') is not null then
        -- The database names another product than the script. A name can change and be missing, so it proves nothing
        -- alone; where both have one, it makes the message plain.
        v_stranger := 'This database belongs to ' || (v_meta ->> 'name') || ': it is at ' || substring(v_database from 21) || v_this || ') of ' || nullif(substring(current_setting('migace.fingerprint') from '-- @migace name ([^\n]*)'), '')
            || '. This run changed nothing. Send the script to the database of ' || nullif(substring(current_setting('migace.fingerprint') from '-- @migace name ([^\n]*)'), '') || '.';
    elsif v_at = v_script and v_phase like 'started %' then
        -- A rolling upgrade from the release of this script to another one has started. Its phase start leaves what the
        -- database says about its release as it was, so that the instances of this release go on: they check, and do not migrate.
        v_message := v_database || '. An upgrade to a later release has started on it: ' || split_part(v_phase, ' ', 2) || v_this
            || '), the one that the upgrade started from, which is older. This run changed nothing: MIG-Ace has no way back to an older release. '
            || 'Until the phase finish of that upgrade has run, the version of the application that this script belongs to still works on this database: it checks the database and does not migrate it.';
    elsif v_at = v_script and v_phase like 'finishing %' then
        v_message := 'The upgrade of this database to a later release is being finished: ' || split_part(v_phase, ' ', 2) || v_this
            || '), the one that the upgrade started from, which is older. Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.';
    elsif v_at is distinct from v_script and v_known is not null
            and not exists (select 1 from unnest(string_to_array(nullif(substring(current_setting('migace.fingerprint') from '-- @migace releases ([^\n]*)'), ''), ', ')) as each where substring(each from ' (\S+)$') = v_at) then
        -- The database names the releases that its script knew as older, each with its fingerprint: this script is one of
        -- them, by its fingerprint or by its release. A script that names the fingerprint of the database among the releases
        -- before its own is the newer of the two all the same: a release that took a change of a view back has the script
        -- that an older release had.
        v_message := v_database || v_this || '), which is older. Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.';
    elsif v_at is distinct from v_script and v_release like 'after %' and (v_meta ->> 'release') not like 'after %'
            and exists (select 1 from unnest(string_to_array(v_meta ->> 'releases', ', ')) as each where substring(each from '^(.*) \S+$') = substring(v_release from 7))
            and not exists (select 1 from unnest(string_to_array(nullif(substring(current_setting('migace.fingerprint') from '-- @migace releases ([^\n]*)'), ''), ', ')) as each where substring(each from ' (\S+)$') = v_at or substring(each from '^(.*) \S+$') = v_meta ->> 'release') then
        -- A build after a release, which no release file names: the database is at a release that the build does not know,
        -- and that release names the newest release of the build among those before its own. The release files say it.
        v_message := v_database || v_this || '), which does not know release ' || (v_meta ->> 'release') || ': the database names ' || substring(v_release from 7)
            || ' among the releases before its own, so this build is older, or of a branch that does not have release ' || (v_meta ->> 'release') || '. Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.';
    else
        -- The ledger has a part done, or a snippet that came with an install, which this script never had: a script
        -- of another line ran here, or a later build of this one.
        select coalesce(
            (select r.snippet_name from @migace_schema@.mig_part_run r where r.state = 'done' and r.snippet_uid not in ('@install', '@objects') and r.snippet_uid <> all (v_uids) order by r.id limit 1),
            (select s.name from @migace_schema@.mig_snippet s where s.state = 'included' and s.uid <> all (v_uids) order by s.name limit 1)) into v_snippet;
        v_message := v_database || v_this || '). This database has run the snippet ' || v_snippet
            || ', which this script does not have. That happens when a later build than this one migrated the database, or when a release of another branch was installed that was not merged into this one. Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.';
    end if;
    if v_message is null and v_stranger is null and v_at is distinct from v_script and v_release is not null and v_known is null
            and (v_meta ->> 'release') not like 'after %' and (v_meta ->> 'release') is distinct from v_release and v_release is distinct from 'after ' || (v_meta ->> 'release')
            and not exists (select 1 from unnest(string_to_array(nullif(substring(current_setting('migace.fingerprint') from '-- @migace releases ([^\n]*)'), ''), ', ')) as each where substring(each from '^(.*) \S+$') = v_meta ->> 'release' or substring(each from ' (\S+)$') = v_at) then
        -- Two histories that do not meet: the database is at a release, the script says what it is, neither knows the
        -- other, and the ledger has no snippet that would say more. A script that is sent to the database of another
        -- product says so, and does not say "Nothing to do".
        v_stranger := v_database || v_this || '). The histories of the two do not meet: the script knows no release ' || (v_meta ->> 'release')
            || ', and the database does not name ' || case when (v_release) is null then 'a build without a release' when (v_release) like 'after %' then 'a build after release ' || substring((v_release) from 7) else 'release ' || (v_release) end || ' among the releases before its own. '
            || 'So this is the database of another product, or of a line of releases that this script does not come from. This run changed nothing. Send the script to the database that it belongs to.';
    end if;
    if v_stranger is not null then
        -- refusal: a database of another history
        perform set_config('migace.failed', v_stranger, false);
    elsif v_message is not null then
        -- refusal: an older script
        perform set_config('migace.failed', v_message, false), set_config('migace.further', 'yes', false);
    end if;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
do $migace_in_schema$
begin
    execute replace($migace_body$do $migace$
declare
    v_format integer;
    v_run bigint;
    v_died integer;
    v_missing text;
    v_objects text[];
    v_mode text := 'migrate';
    v_phase text;
begin
    if current_setting('migace.failed') <> '' then
        return;
    end if;
    -- A run never creates an extension: that needs rights that the owner of a schema need not have.
    select string_agg(name, ', ' order by position) into v_missing from unnest(null::text[]) with ordinality as extensions (name, position)
    where not exists (select 1 from pg_extension e where e.extname = name);
    if v_missing is not null then
        -- refusal: an extension that the database does not have
        perform set_config('migace.failed', format('The schema needs the extension %s, which this database does not have. ' ||
            'A user who may create extensions creates it once; then run again. This run changes nothing.', v_missing), false);
        return;
    end if;
    if to_regclass(quote_ident(current_setting('migace.run_schema')) || '.mig_meta') is not null then
        select value::integer into v_format from @migace_schema@.mig_meta where key = 'format';
        if v_format > 5 then
            -- refusal: a ledger of a newer format
            perform set_config('migace.failed', format('The ledger of this database has the format %s. This script knows the format %s and changes nothing. Use the script of a newer version.', v_format, 5), false);
            return;
        end if;
        -- A project can switch rolling upgrades off. A database that the script with phases started and did not finish
        -- holds what only its phase finish takes away, such as the old column of a rename and the trigger of MIG-Ace.
        select value into v_phase from @migace_schema@.mig_meta where key = 'phase';
        if v_phase like 'started %' or v_phase like 'finishing %' then
            -- refusal: a script without phases in the middle of a rolling upgrade
            perform set_config('migace.failed', format('This database is in the middle of a rolling upgrade: it is started at %s, and the phase finish of that script has not run. ' ||
                'This script has no phases, because the project has no ha.enabled, and it changes nothing here. ' ||
                'Run the phase finish of that script first, which is the script of the project with ha.enabled; then run this one.', split_part(v_phase, ' ', 2)), false);
            return;
        end if;
        -- A dry run reads the ledger as it is. A run would bring it to the format of this script first.
        if current_setting('migace.dry') = 'yes' and v_format < 5 then
            perform set_config('migace.dry_stop', 'yes', false);
            -- refusal: a dry run on a ledger of an older format
            perform set_config('migace.failed', format('Dry run: the ledger of this database has the format %s, and a run of this script brings it to the format 5 first. What the run would do after that, a dry run cannot say from the ledger as it is. Nothing was changed.', v_format), false);
            return;
        end if;
        -- Format 2 adds the table of the replaceable objects.
        if v_format < 2 then
            create table @migace_schema@.mig_object (
                kind text not null, identity text not null, checksum text, run_id bigint, installed_at timestamptz, saved_grants text,
                primary key (kind, identity));
            update @migace_schema@.mig_meta set value = '2' where key = 'format';
        end if;
        -- Format 3 records the rows that a data part changed, and the progress of a batch.
        if v_format < 3 then
            alter table @migace_schema@.mig_part_run add column rows_changed bigint;
            create table @migace_schema@.mig_batch (
                snippet_uid text not null, part text not null, last_key text, portions integer not null, rows_changed bigint not null,
                started_at timestamptz not null, ended_at timestamptz, primary key (snippet_uid, part));
            update @migace_schema@.mig_meta set value = '3' where key = 'format';
        end if;
        -- Format 4 records for every run which script it was.
        if v_format < 4 then
            alter table @migace_schema@.mig_run add column fingerprint text;
            update @migace_schema@.mig_meta set value = '4' where key = 'format';
        end if;
        -- Format 5 records for every run which release it was, of which revision and build, and who ran it: the table of runs is the history of the database.
        if v_format < 5 then
            alter table @migace_schema@.mig_run add column if not exists release text, add column if not exists revision text, add column if not exists built text,
                add column if not exists migace text, add column if not exists db_user text;
            update @migace_schema@.mig_meta set value = '5' where key = 'format';
        end if;
        if exists (select 1 from @migace_schema@.mig_meta where key = 'install' and value = 'started') then
            v_mode := 'install';
        end if;
    else
        -- No ledger: an empty schema is installed; a schema with objects is not taken over.
        select array_agg(listed order by listed) into v_objects from (
            select case c.relkind when 'v' then 'view ' when 'm' then 'materialized view ' when 'S' then 'sequence ' else 'table ' end || c.relname as listed
            from pg_class c
            where c.relnamespace = quote_ident(current_setting('migace.run_schema'))::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
                and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
            union all
            select case p.prokind when 'p' then 'procedure ' else 'function ' end || p.proname
            from pg_proc p
            where p.pronamespace = quote_ident(current_setting('migace.run_schema'))::regnamespace
                and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
            union all
            select 'type ' || y.typname
            from pg_type y
            where y.typnamespace = quote_ident(current_setting('migace.run_schema'))::regnamespace and y.typtype in ('e', 'd', 'r')
                and not exists (select 1 from pg_depend d where d.classid = 'pg_type'::regclass and d.objid = y.oid and d.deptype = 'e')
        ) as objects;
        if v_objects is not null then
            -- refusal: a schema with objects and no ledger
            perform set_config('migace.failed', format('This schema has objects and no ledger of MIG-Ace: %s%s. ' ||
                'Adopting such a database is not available yet. This run changes nothing.',
                array_to_string(v_objects[1:10], ', '), case when cardinality(v_objects) > 10 then format(' and %s more', cardinality(v_objects) - 10) else '' end), false);
            return;
        end if;
        -- An empty schema is installed only when the caller allows it. An upgrade that is pointed at a wrong, empty
        -- database must not quietly build a new schema, on which the application would start without its data.
        if coalesce(current_setting('migace.install', true), '') <> 'yes' then
            -- refusal: an empty schema without install
            perform set_config('migace.failed', format('The schema %s of the database %s is empty: it has no ledger of MIG-Ace and no table. ' ||
                'This run does not install a new schema there, and changes nothing. ' ||
                'If this is the database that the application is to start on, allow the install: the parameter install=yes, which a runner takes as --install and the Java API as installIfEmpty().',
                current_setting('migace.run_schema'), current_database()), false);
            return;
        end if;
        if current_setting('migace.dry') = 'yes' then
            perform set_config('migace.dry_stop', 'yes', false);
            -- refusal: a dry run of an install
            perform set_config('migace.failed', format('Dry run: the schema %s is empty, and this run may install. It would run the 11 statements of schema/, create 6 views, functions, procedures and triggers, and record every snippet as included: no part would run. Nothing was changed.', current_setting('migace.run_schema')), false);
            return;
        end if;
        v_mode := 'install';
        create table @migace_schema@.mig_meta (key text primary key, value text not null);
        create table @migace_schema@.mig_run (
            id bigint generated always as identity primary key,
            started_at timestamptz not null, ended_at timestamptz, outcome text not null, fingerprint text,
            release text, revision text, built text, migace text, db_user text);
        create table @migace_schema@.mig_snippet (uid text primary key, name text not null, state text not null, updated_at timestamptz not null);
        create table @migace_schema@.mig_part_run (
            id bigint generated always as identity primary key,
            run_id bigint not null, snippet_uid text not null, snippet_name text not null, part text not null,
            step integer not null, steps integer not null, state text not null, sql text, checksum text not null,
            started_at timestamptz not null, ended_at timestamptz,
            error_code text, error_message text, error_detail text, error_context text, rows_changed bigint);
        create index mig_part_run_step on @migace_schema@.mig_part_run (snippet_uid, part, step);
        create table @migace_schema@.mig_log (
            id bigint generated always as identity primary key, run_id bigint, at timestamptz not null,
            event text not null, snippet_name text, part text, step integer, message text);
        create table @migace_schema@.mig_object (
            kind text not null, identity text not null, checksum text, run_id bigint, installed_at timestamptz, saved_grants text,
            primary key (kind, identity));
        create table @migace_schema@.mig_batch (
            snippet_uid text not null, part text not null, last_key text, portions integer not null, rows_changed bigint not null,
            started_at timestamptz not null, ended_at timestamptz, primary key (snippet_uid, part));
        insert into @migace_schema@.mig_meta (key, value) values ('install', 'started');
    end if;
    perform set_config('migace.mode', v_mode, false);
    -- A dry run has no run of its own in the ledger: every function of the script that writes knows it by that.
    if current_setting('migace.dry') = 'yes' then
        return;
    end if;
    insert into @migace_schema@.mig_meta (key, value) values ('format', '5') on conflict (key) do nothing;
    -- This run holds the lock of the schema, so a run that still says running is over: its session was lost or its
    -- process was stopped. The lock says whether a run is going on; the rows and the marks say where it was.
    update @migace_schema@.mig_run set outcome = 'interrupted', ended_at = clock_timestamp() where outcome = 'running';
    get diagnostics v_died = row_count;
    insert into @migace_schema@.mig_run (started_at, outcome, fingerprint, release, revision, built, migace, db_user)
    values (clock_timestamp(), 'running', substring(current_setting('migace.fingerprint') from 'fingerprint (\S+)'), nullif(substring(current_setting('migace.fingerprint') from '-- @migace release ([^\n]*)'), ''), nullif(substring(current_setting('migace.fingerprint') from '-- @migace revision ([^\n]*)'), ''), nullif(substring(current_setting('migace.fingerprint') from '-- @migace built ([^\n]*)'), ''), nullif(substring(current_setting('migace.fingerprint') from '-- @migace migace ([^\n]*)'), ''), session_user::text) returning id into v_run;
    perform set_config('migace.run', v_run::text, false);
    insert into @migace_schema@.mig_log (run_id, at, event) values (v_run, clock_timestamp(), 'run started');
    if v_died > 0 then
        insert into @migace_schema@.mig_log (run_id, at, event, message) values (v_run, clock_timestamp(), 'run before did not end',
            'The run before this one ended without a word: its session was lost, its process was stopped, or it failed where it could record nothing.');
        raise notice 'The run before this one ended without a word: its session was lost, its process was stopped, or it failed where it could record nothing. This run goes on where it stopped.';
    end if;
    if current_setting('migace.waited_since') <> '' then
        insert into @migace_schema@.mig_log (run_id, at, event, message) values (v_run, clock_timestamp(), 'waited',
            format('waited %s for the lock of another run', clock_timestamp() - current_setting('migace.waited_since')::timestamptz));
    end if;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
create or replace function pg_temp.migace_has_rows(p_table text) returns boolean language plpgsql as $migace$
declare
    v_found boolean;
begin
    if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = current_schema() and c.relname = p_table and c.relkind in ('r', 'p')) then
        return false;
    end if;
    execute format('select exists (select 1 from %I.%I)', current_schema(), p_table) into v_found;
    return v_found;
end
$migace$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_ran(p_uid text, p_names text[]) returns boolean language plpgsql as $migace$
begin
    -- The part may have run under a name it had before.
    return exists (select 1 from @migace_schema@.mig_part_run r where r.snippet_uid = p_uid and r.part = any(p_names) and r.state = 'done' and r.step = r.steps);
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
create or replace function pg_temp.migace_first_untrue(p_conditions text[]) returns integer language plpgsql as $migace$
declare
    v_true boolean;
begin
    for v_index in 1 .. coalesce(array_length(p_conditions, 1), 0) loop
        execute 'select (' || p_conditions[v_index] || ')' into v_true;
        if v_true is not true then
            return v_index;
        end if;
    end loop;
    return 0;
end
$migace$
;
create or replace function pg_temp.migace_gone(p_conditions text[], p_texts text[]) returns text language plpgsql as $migace$
declare
    v_true boolean;
    v_message text;
begin
    for v_index in 1 .. coalesce(array_length(p_conditions, 1), 0) loop
        begin
            execute 'select (' || p_conditions[v_index] || ')' into v_true;
        exception when undefined_column or undefined_table then
            get stacked diagnostics v_message = message_text;
            return 'asks for something that is gone (' || v_message || '): ' || p_texts[v_index];
        end;
    end loop;
    return null;
end
$migace$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_log(p_event text, p_snippet text, p_part text, p_step integer, p_message text) returns void language plpgsql as $migace$
begin
    if current_setting('migace.dry') = 'yes' then
        return;
    end if;
    insert into @migace_schema@.mig_log (run_id, at, event, snippet_name, part, step, message)
    values (current_setting('migace.run')::bigint, clock_timestamp(), p_event, p_snippet, p_part, p_step, p_message);
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
create or replace function pg_temp.migace_refuse(p_message text) returns void language plpgsql as $migace$
begin
    -- A refusal is no failure of a part: nothing was tried. It ends the run as a failed part does, with its own word in
    -- the log and its own outcome of the run, and without a mark in the meta table.
    perform set_config('migace.failed', p_message, false), set_config('migace.refused', 'yes', false);
    perform pg_temp.migace_log('refused', null, null, null, p_message);
    raise notice 'FAILED: %', p_message;
end
$migace$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_record(p_uid text, p_snippet text, p_part text, p_checksum text, p_step integer, p_steps integer, p_state text, p_sql text, p_started timestamptz,
    p_code text, p_message text, p_detail text, p_context text) returns bigint language plpgsql as $migace$
declare
    v_id bigint;
begin
    if current_setting('migace.dry') = 'yes' then
        return null;
    end if;
    insert into @migace_schema@.mig_part_run (run_id, snippet_uid, snippet_name, part, step, steps, state, sql, checksum, started_at, ended_at,
        error_code, error_message, error_detail, error_context)
    values (current_setting('migace.run')::bigint, p_uid, p_snippet, p_part, p_step, p_steps, p_state, p_sql, p_checksum, p_started,
        case when p_state = 'started' then null else clock_timestamp() end, p_code, p_message, p_detail, p_context)
    returning id into v_id;
    return v_id;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_running(p_snippet text, p_part text) returns void language plpgsql as $migace$
begin
    if current_setting('migace.dry') = 'yes' then
        return;
    end if;
    insert into @migace_schema@.mig_meta (key, value) values ('run', format('running: %s, part %s', p_snippet, p_part))
    on conflict (key) do update set value = excluded.value;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
create or replace function pg_temp.migace_start_try(p_uid text, p_snippet text, p_part text, p_checksum text, p_step integer, p_steps integer, p_sql text) returns void language plpgsql as $migace$
begin
    perform set_config('migace.try', pg_temp.migace_record(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, 'started', p_sql, clock_timestamp(),
        null, null, null, null)::text, false);
    perform pg_temp.migace_log('started', p_snippet, p_part, p_step, null);
    perform pg_temp.migace_running(p_snippet, p_part);
end
$migace$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_end_try(p_state text, p_code text, p_message text, p_detail text, p_context text) returns void language plpgsql as $migace$
begin
    if current_setting('migace.dry') = 'yes' then
        return;
    end if;
    update @migace_schema@.mig_part_run set state = p_state, ended_at = clock_timestamp(),
        error_code = p_code, error_message = p_message, error_detail = p_detail, error_context = p_context
    where id = current_setting('migace.try')::bigint;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_undo_before(p_uid text, p_snippet text, p_part text, p_step integer) returns void language plpgsql as $migace$
declare
    v_undo text[];
    v_message text;
begin
    if current_setting('migace.dry') = 'yes' or p_step < 2 or coalesce(current_setting('migace.undo', true), '') = '' then
        return;
    end if;
    v_undo := array(select each.value from jsonb_array_elements_text(current_setting('migace.undo')::jsonb) with ordinality as each (value, position) order by each.position);
    begin
        for v_index in reverse least(p_step - 1, cardinality(v_undo)) .. 1 loop
            if v_undo[v_index] is not null then
                execute v_undo[v_index];
            end if;
        end loop;
    exception when others then
        get stacked diagnostics v_message = message_text;
        perform pg_temp.migace_log('not undone', p_snippet, p_part, p_step, v_message);
        raise notice '%, part %: what its steps before had made could not be taken away (%). It stays, and the part goes on at this step when it runs again.', p_snippet, p_part, v_message;
        return;
    end;
    -- The tries up to this one count for nothing from now on: the message names the part and the last of them.
    perform pg_temp.migace_log('undone', p_snippet, p_part, p_step,
        p_uid || ' ' || (select max(r.id) from @migace_schema@.mig_part_run r where r.snippet_uid = p_uid and r.part = p_part));
    raise notice '%, part %: what its steps before had made is taken away again. The part starts at its first step when it runs again.', p_snippet, p_part;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
create or replace function pg_temp.migace_fail(p_uid text, p_snippet text, p_part text, p_checksum text, p_step integer, p_steps integer, p_sql text, p_started timestamptz,
    p_code text, p_message text, p_detail text, p_context text) returns void language plpgsql as $migace$
begin
    if current_setting('migace.try') <> '' then
        perform pg_temp.migace_end_try('failed', p_code, p_message, p_detail, p_context);
    else
        perform pg_temp.migace_record(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, 'failed', p_sql, p_started, p_code, p_message, p_detail, p_context);
    end if;
    -- A server that only reads refused the statement (the error 25006), on a run that began on the primary: the
    -- statement went to a replica. The database is not broken by that, and the run says what stands in its way.
    if p_code = '25006' and not current_setting('migace.dry') = 'yes' then
        perform set_config('migace.other_session', 'yes', false);
        p_message := 'This statement reached a server that only reads, a replica: a proxy that sends statements to several servers stands between this run and the primary. What the run did before is recorded, and nothing is half done by this. Connect to the primary itself and start the run again. PostgreSQL said: ' || p_message;
    end if;
    perform set_config('migace.failed', format('%s, part %s: %s', p_snippet, p_part, p_message), false);
    perform set_config('migace.failed_at', format('%s, part %s', p_snippet, p_part), false);
    perform pg_temp.migace_log('failed', p_snippet, p_part, p_step, p_message);
    raise notice '%, part %: FAILED: %', p_snippet, p_part, p_message ||
        case when current_setting('migace.part_doc') <> '' then chr(10) || 'About this part:' || chr(10) || current_setting('migace.part_doc') else '' end;
    perform pg_temp.migace_undo_before(p_uid, p_snippet, p_part, p_step);
end
$migace$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_would_run(p_uid text, p_snippet text, p_part text, p_step integer, p_former text[], p_when text[], p_when_text text[])
    returns void language plpgsql as $migace$
declare
    v_phase text := '';
    v_in_phase text := '';
    -- The parts that would run are counted for each phase; a script without phases counts them as those of the phase start.
    v_count text := case when v_phase = 'finish' then 'migace.dry_finish' else 'migace.dry_start' end;
    v_untrue integer;
    v_last text;
begin
    if current_setting('migace.dry_said') = p_uid || '/' || p_part || '/' || v_phase then
        return;
    end if;
    perform set_config('migace.dry_said', p_uid || '/' || p_part || '/' || v_phase, false);
    if p_step = 1 and cardinality(p_when) > 0 then
        if current_setting('migace.dry_changed') = 'yes' then
            perform set_config(v_count, (current_setting(v_count)::integer + 1)::text, false);
            raise notice '%, part %: would be tried: a part before it has not run, so its condition is asked when it runs%', p_snippet, p_part, v_in_phase;
            return;
        end if;
        v_untrue := pg_temp.migace_first_untrue(p_when);
        if v_untrue > 0 then
            -- Not a part to run. The steps behind this one say nothing.
            perform set_config('migace.skip', p_uid || '/' || p_part, false);
            raise notice '%, part %: would be left out as the database is now, because this is not true: %', p_snippet, p_part, p_when_text[v_untrue];
            return;
        end if;
    end if;
    perform set_config('migace.dry_changed', 'yes', false);
    perform set_config(v_count, (current_setting(v_count)::integer + 1)::text, false);
    select r.state into v_last from @migace_schema@.mig_part_run r where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) order by r.id desc limit 1;
    raise notice '%, part %: %', p_snippet, p_part,
        case v_last when 'failed' then 'would run again: it failed at its last try' when 'started' then 'would run again: its last try did not end' else 'would run' end || v_in_phase;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_begin(p_uid text, p_snippet text, p_part text, p_checksum text, p_step integer, p_steps integer, p_sql text, p_when text[], p_when_text text[], p_before text[], p_before_text text[], p_cleanup text, p_former text[], p_doc text, p_undo text[] default null,
    p_outside boolean default false) returns boolean language plpgsql as $migace$
declare
    v_done text;
    v_other bigint;
    v_last text;
    v_decided timestamptz;
    v_by text;
    v_gone text;
    v_portions boolean := false;
    v_undone integer;
    v_taken_away bigint;
    v_untrue integer;
    v_abandoned integer;
    v_started timestamptz := clock_timestamp();
    v_code text;
    v_message text;
    v_detail text;
    v_context text;
begin
    perform set_config('migace.try', '', false);
    -- The notice of a failure of this part repeats its description.
    perform set_config('migace.part_doc', coalesce(p_doc, ''), false);
    -- How each step of this part is undone: a step that fails takes away what the steps before it made. Every part says it with its first step.
    if p_step = 1 then
        perform set_config('migace.undo', coalesce(to_jsonb(p_undo)::text, ''), false);
    end if;
    if current_setting('migace.failed') <> '' then
        return false;
    end if;
    -- An install runs the statements of the schema folder and no snippet; a migration runs no statement of an install.
    if (p_uid = '@install') <> (current_setting('migace.mode') = 'install') then
        return false;
    end if;
    -- A snippet that came with the install never runs: its schema is there already.
    if exists (select 1 from @migace_schema@.mig_snippet s where s.uid = p_uid and s.state = 'included') then
        return false;
    end if;
    -- The rows of a part that was renamed keep the name they were written with. The first run that meets them says so once.
    if p_step = 1 and not current_setting('migace.dry') = 'yes' then
        insert into @migace_schema@.mig_log (run_id, at, event, snippet_name, part, message)
        select current_setting('migace.run')::bigint, clock_timestamp(), 'renamed', p_snippet, p_part, old
        from unnest(p_former) as old
        where exists (select 1 from @migace_schema@.mig_part_run r where r.snippet_uid = p_uid and r.part = old)
            and not exists (select 1 from @migace_schema@.mig_log l where l.event = 'renamed' and l.snippet_name = p_snippet and l.part = p_part and l.message = old);
    end if;
    -- A part whose last step is done is done, whatever number that step had: a part that was edited after it ran, such
    -- as a rename that got the description of its new column later, may have more steps than it had, or fewer.
    select r.checksum into v_done from @migace_schema@.mig_part_run r
    where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.step = r.steps and r.state = 'done' order by r.id desc limit 1;
    if found then
        if p_step = p_steps and v_done <> p_checksum then
            raise notice '%, part %: already done, in another version than this script has (ran %, now %)%', p_snippet, p_part, v_done, p_checksum,
                (coalesce(', and not run again. Changed: ' || ('{"01JG1D5R8Y3B6F9J2L4N7Q0T3W":"Status values were matched exactly; now case and spaces are ignored"}'::jsonb ->> p_uid), '')) || '';
        elsif p_step = p_steps then
            raise notice '%, part %: already done%', p_snippet, p_part, '';
        end if;
        return false;
    end if;
    -- A part that stopped before its end, and whose text was changed since: what a step of the other text did counts
    -- for nothing, because the same step of this text may do another thing. The part starts again at its first step,
    -- behind the last try that the other text made. Not so an install: there a step is a statement of a file of
    -- schema/, each with a checksum of its own, and an install goes on at the statement that failed.
    select max(r.id) into v_other from @migace_schema@.mig_part_run r
    where p_uid <> '@install' and r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.checksum <> p_checksum and r.state in ('done', 'failed', 'started', 'abandoned', 'no lock');
    -- A step that failed took away what the steps before it had made: the tries up to it count for nothing either.
    select max(substring(l.message from ' (\d+)$')::bigint) into v_taken_away from @migace_schema@.mig_log l
    where l.event = 'undone' and l.part = any(array[p_part] || p_former) and l.message like p_uid || ' %';
    if exists (select 1 from @migace_schema@.mig_part_run r where r.id > coalesce(v_taken_away, 0)
            and r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.step = p_step and r.state = 'done' and r.id > coalesce(v_other, 0)) then
        return false;
    end if;
    if current_setting('migace.skip') = p_uid || '/' || p_part then
        return false;
    end if;
    -- A script decides a condition once for a database. A part that a run of a script with this fingerprint left out
    -- stays left out, whatever the condition says today: a runner sends nothing to a database that holds the fingerprint
    -- of its script, and psql and the library must not come to another result than the runner. A script with another
    -- fingerprint decides again, and so does a run with the parameter decide_again, the word of a person.
    if p_step = 1 and cardinality(p_when) > 0 then
        select r.state, coalesce(r.ended_at, r.started_at), u.fingerprint into v_last, v_decided, v_by from @migace_schema@.mig_part_run r
        left join @migace_schema@.mig_run u on u.id = r.run_id
        where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) order by r.id desc limit 1;
        if v_last = 'skipped' and v_by = substring(current_setting('migace.fingerprint') from 'fingerprint (\S+)') and current_setting('migace.again') <> 'yes' then
            perform set_config('migace.skip', p_uid || '/' || p_part, false);
            raise notice '%, part %: left out by its condition, decided on %', p_snippet, p_part, to_char(v_decided, 'YYYY-MM-DD') || '';
            return false;
        end if;
        -- A part that an earlier script left out, and whose condition asks for a column or a table that is gone since:
        -- the condition counts as not true, and the part stays left out. A part that no script has decided yet gets the
        -- error of PostgreSQL, so that a typing mistake is seen. A dry run asks only as long as no part before it would run.
        if v_last = 'skipped' and not (current_setting('migace.dry') = 'yes' and current_setting('migace.dry_changed') = 'yes') then
            v_gone := pg_temp.migace_gone(p_when, p_when_text);
        end if;
        if v_gone is not null then
            perform set_config('migace.skip', p_uid || '/' || p_part, false);
            if current_setting('migace.dry') = 'yes' then
                raise notice '%, part %: would be left out as before: its condition %', p_snippet, p_part, v_gone;
                return false;
            end if;
            perform pg_temp.migace_record(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, 'skipped', null, v_started, null, 'when ' || v_gone, null, null);
            perform pg_temp.migace_log('skipped', p_snippet, p_part, p_step, 'when ' || v_gone);
            raise notice '%, part %: left out as before: its condition %', p_snippet, p_part, v_gone;
            return false;
        end if;
    end if;
    -- A dry run says what this step would do, and starts no try: the statement behind it finds none and does nothing.
    if current_setting('migace.dry') = 'yes' then
        perform pg_temp.migace_would_run(p_uid, p_snippet, p_part, p_step, p_former, p_when, p_when_text);
        return false;
    end if;
    -- The portions that another text of the part made: the text of the script starts at the first row.
    if p_step = 1 and v_other is not null and not exists (select 1 from @migace_schema@.mig_part_run r
            where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.id > v_other and r.state in ('done', 'failed', 'started', 'abandoned', 'no lock')) then
        delete from @migace_schema@.mig_batch b where b.snippet_uid = p_uid and b.part = any(array[p_part] || p_former) and b.portions > 0;
        v_portions := found;
    end if;
    -- The conditions are decided before the first step only. A part that has started has to end, and so has a batch:
    -- its portions have changed what the conditions look at.
    if p_step = 1 and not exists (select 1 from @migace_schema@.mig_batch b where b.snippet_uid = p_uid and b.part = p_part) then
        begin
            v_untrue := pg_temp.migace_first_untrue(p_when);
            if v_untrue > 0 then
                perform set_config('migace.skip', p_uid || '/' || p_part, false);
                perform pg_temp.migace_record(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, 'skipped', null, v_started,
                    null, 'when is not true: ' || p_when_text[v_untrue], null, null);
                perform pg_temp.migace_log('skipped', p_snippet, p_part, p_step, 'when is not true: ' || p_when_text[v_untrue]);
                raise notice '%, part %: skipped, because this is not true: %', p_snippet, p_part, p_when_text[v_untrue];
                return false;
            end if;
            v_untrue := pg_temp.migace_first_untrue(p_before);
            if v_untrue > 0 then
                raise exception using message = 'verify-before is not true: ' || p_before_text[v_untrue], errcode = 'MA002';
            end if;
        exception when others then
            get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
            perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_code, v_message, v_detail, v_context);
            return false;
        end;
    end if;
    -- A try that started and never ended: its session, the server or the computer ended in the middle.
    update @migace_schema@.mig_part_run r set state = 'abandoned', ended_at = clock_timestamp()
    where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.step = p_step and r.state = 'started';
    get diagnostics v_abandoned = row_count;
    if v_abandoned > 0 then
        perform pg_temp.migace_log('abandoned', p_snippet, p_part, p_step, format('%s earlier try did not end', v_abandoned));
    end if;
    -- Before a statement outside a transaction is tried again, what the try before left goes: a try that did not end,
    -- and one that failed, where what it left could not go at once, because another session held the table.
    if p_cleanup is not null and exists (select 1 from @migace_schema@.mig_part_run r
            where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.step = p_step and r.state in ('abandoned', 'failed')) then
        execute p_cleanup;
    end if;
    -- The part starts again with another text than it had. What the steps of the other text did is undone first, the
    -- last step first: a constraint goes before the index that it took, a trigger before its function. A step is
    -- undone by what the step of that number says in this script, which names the same things where a repair kept the names.
    select max(r.step) into v_undone from @migace_schema@.mig_part_run r
    where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.state = 'done' and r.id <= v_other and r.id > coalesce(v_taken_away, 0);
    if p_step = 1 and (v_portions or v_undone is not null) then
        select format('ran %s, now %s', r.checksum, p_checksum) into v_message from @migace_schema@.mig_part_run r where r.id = v_other;
        perform pg_temp.migace_log('starts again', p_snippet, p_part, p_step, v_message);
        raise notice '%, part %: starts again at its first step: it stopped before its end in another version than this script has (%)', p_snippet, p_part, v_message;
        begin
            for v_index in reverse least(coalesce(v_undone, 0), coalesce(cardinality(p_undo), 0)) .. 1 loop
                if p_undo[v_index] is not null then
                    execute p_undo[v_index];
                end if;
            end loop;
        exception when others then
            get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
            perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_code,
                'what the text of before left cannot be taken away: ' || v_message, v_detail, v_context);
            return false;
        end;
    end if;
    perform pg_temp.migace_start_try(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql);
    if p_outside then
        perform pg_temp.migace_outside_begin(p_snippet, p_part, p_step, p_cleanup);
    end if;
    return true;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
create or replace function pg_temp.migace_outside_begin(p_snippet text, p_part text, p_step integer, p_cleanup text) returns void language plpgsql as $migace$
declare
    v_attempts integer := pg_temp.migace_setting('lock_attempts', '0')::integer;
    v_patience interval := v_attempts * pg_temp.migace_setting('lock_timeout', '500ms')::interval
        + greatest(v_attempts - 1, 0) * pg_temp.migace_setting('lock_pause', '5s')::interval;
    v_older text := pg_temp.migace_older();
begin
    perform set_config('migace.cleanup', coalesce(p_cleanup, ''), false),
        set_config('lock_timeout', case when v_attempts = 0 then '0' else (extract(epoch from v_patience) * 1000)::bigint || 'ms' end, false);
    if v_older is not null then
        perform pg_temp.migace_log('waits for', p_snippet, p_part, p_step, v_older);
        raise notice '%, part %: this statement runs outside a transaction and waits for every transaction of this database that began before it, also for one that never touches the table. Open now: %. It waits %.',
            p_snippet, p_part, v_older, case when v_attempts = 0 then 'without a limit' else 'for at most ' || current_setting('lock_timeout') end;
    end if;
end
$migace$
;
create or replace function pg_temp.migace_older() returns text language sql as $migace$
    select string_agg(format('process %s, user %s, application %s, since %s', a.pid, coalesce(a.usename::text, 'unknown'), coalesce(nullif(a.application_name, ''), 'unknown'),
        coalesce(to_char(a.xact_start at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS "UTC"'), 'unknown')), '; ' order by a.xact_start, a.pid)
    from pg_stat_activity a
    where a.datname = current_database() and a.pid <> pg_backend_pid() and (a.backend_xmin is not null or a.backend_xid is not null)
$migace$
;
create or replace function pg_temp.migace_setting(p_name text, p_default text) returns text language plpgsql as $migace$
begin
    return coalesce(nullif(current_setting('migace.' || p_name, true), ''), p_default);
end
$migace$
;
create or replace function pg_temp.migace_blockers() returns text language plpgsql as $migace$
declare
    v_blockers text;
begin
    -- Who holds a lock on a table of the schema. The text of their statements is not read: it can hold data of persons.
    select string_agg(format('%s: process %s, user %s, application %s, %s since %s', c.relname, l.pid, coalesce(a.usename::text, 'unknown'),
            coalesce(nullif(a.application_name, ''), 'unknown'), l.mode, coalesce(a.xact_start::text, 'unknown')), '; ' order by c.relname, l.pid, l.mode)
    into v_blockers
    from pg_locks l join pg_class c on c.oid = l.relation join pg_namespace n on n.oid = c.relnamespace
    left join pg_stat_activity a on a.pid = l.pid
    where l.granted and l.pid <> pg_backend_pid() and l.locktype = 'relation' and c.relkind in ('r', 'p') and n.nspname = current_setting('migace.run_schema')
        -- pg_locks shows every database of the server, and a copy of a database has the same numbers for its tables.
        and l.database = (select d.oid from pg_database d where d.datname = current_database());
    return v_blockers;
end
$migace$
;
create or replace function pg_temp.migace_portion_wait() returns text language sql as $migace$
    select greatest((extract(epoch from current_setting('deadlock_timeout')::interval) * 500)::integer, 1) || 'ms'
$migace$
;
create or replace function pg_temp.migace_portion_pause(p_attempt integer) returns interval language sql as $migace$
    select least(interval '50 milliseconds' * power(2, least(p_attempt, 20) - 1), pg_temp.migace_setting('lock_pause', '5s')::interval)
$migace$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace procedure pg_temp.migace_batch(p_uid text, p_snippet text, p_part text, p_checksum text, p_step integer, p_steps integer, p_sql text, p_head text, p_tail text, p_table text, p_column text, p_key text, p_size integer,
    p_after text[], p_after_text text[]) language plpgsql as $migace$
declare
    v_started timestamptz := clock_timestamp();
    v_attempts integer := pg_temp.migace_setting('lock_attempts', '0')::integer;
    v_attempt integer;
    v_size integer := p_size;
    v_type text;
    v_from text;
    v_to text;
    v_rows bigint;
    v_portions integer;
    v_total bigint;
    v_untrue integer;
    v_code text;
    v_message text;
    v_detail text;
    v_context text;
begin
    if current_setting('migace.try') = '' then
        return;
    end if;
    begin
        -- Every row must be in exactly one portion: the key is unique and not null.
        select format_type(a.atttypid, a.atttypmod) into v_type
        from pg_attribute a
        where a.attrelid = p_table::regclass and a.attname = (parse_ident(p_column))[1] and a.attnotnull
            and exists (select 1 from pg_index i where i.indrelid = a.attrelid and i.indisunique and i.indnkeyatts = 1 and i.indkey[0] = a.attnum and i.indpred is null);
        if v_type is null then
            raise exception using errcode = 'MA004',
                message = format('batch: the column %s of the table %s must be unique and not null, so that every row is in exactly one portion', p_column, p_table);
        end if;
        select b.last_key, b.portions, b.rows_changed into v_from, v_portions, v_total from @migace_schema@.mig_batch b where b.snippet_uid = p_uid and b.part = p_part;
        if not found then
            insert into @migace_schema@.mig_batch (snippet_uid, part, last_key, portions, rows_changed, started_at) values (p_uid, p_part, null, 0, 0, clock_timestamp());
            v_portions := 0;
            v_total := 0;
        end if;
    exception when others then
        get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
        perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_code, v_message, v_detail, v_context);
        return;
    end;
    commit;
    -- One portion is the next rows of the table in the order of the key. Each is saved with its progress, so a run that stops continues after it.
    loop
        v_attempt := 0;
        loop
            v_attempt := v_attempt + 1;
            begin
                -- A portion holds rows that the application may ask for while it holds a row of the portion. It gives
                -- way before PostgreSQL looks for a deadlock and ends one of the two, so it is never the one that is ended.
                perform set_config('lock_timeout', pg_temp.migace_portion_wait(), true);
                -- The last row of the ordered selection: every type that can be ordered has one, and not every one has a max, such as uuid.
                -- The text has a name of its own: "order by k" would take a result column of that name, and order the keys as texts.
                execute format('select k::text as last_key from (select %s as k from %s where %s order by %s limit %s) as portion order by k desc limit 1', p_column, p_table,
                    case when v_from is null then 'true' else format('%s > %L::%s', p_column, v_from, v_type) end, p_column, v_size) into v_to;
                if v_to is not null then
                    execute p_head || case when v_from is null then '' else format('%s > %L::%s and ', p_key, v_from, v_type) end
                        || format('%s <= %L::%s', p_key, v_to, v_type) || p_tail;
                    get diagnostics v_rows = row_count;
                    update @migace_schema@.mig_batch set last_key = v_to, portions = portions + 1, rows_changed = rows_changed + v_rows
                    where snippet_uid = p_uid and part = p_part;
                end if;
                exit;
            exception
                when lock_not_available then
                    if not pg_temp.migace_lock_attempt(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_attempt, v_attempts,
                        '55P03', pg_temp.migace_portion_wait(), pg_temp.migace_portion_pause(v_attempt)) then
                        return;
                    end if;
                    -- A smaller portion holds fewer rows for a shorter time, and meets the application less.
                    v_size := greatest(v_size / 2, 1);
                when others then
                    get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
                    perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_code, v_message, v_detail, v_context);
                    return;
            end;
        end loop;
        exit when v_to is null;
        v_portions := v_portions + 1;
        v_total := v_total + v_rows;
        raise notice '%, part %: portion %, % so far', p_snippet, p_part, v_portions, pg_temp.migace_count(v_total, 'row');
        commit;
        v_from := v_to;
        v_size := least(v_size * 2, p_size);
    end loop;
    begin
        v_untrue := pg_temp.migace_first_untrue(p_after);
        if v_untrue > 0 then
            raise exception using message = 'verify-after is not true: ' || p_after_text[v_untrue], errcode = 'MA002';
        end if;
        update @migace_schema@.mig_batch set ended_at = clock_timestamp() where snippet_uid = p_uid and part = p_part;
        update @migace_schema@.mig_part_run set rows_changed = v_total where id = current_setting('migace.try')::bigint;
        perform pg_temp.migace_end_try('done', null, null, null, null);
        perform pg_temp.migace_log('done', p_snippet, p_part, p_step, format('in %s, %s', pg_temp.migace_count(v_portions, 'portion'), pg_temp.migace_count(v_total, 'row')));
    exception when others then
        get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
        perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_code, v_message, v_detail, v_context);
        return;
    end;
    perform set_config('migace.executed', (current_setting('migace.executed')::integer + 1)::text, false);
    raise notice '%, part %: done', p_snippet, p_part;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
create or replace function pg_temp.migace_count(p_number bigint, p_thing text) returns text language sql immutable as $migace$
    select p_number || ' ' || p_thing || case when p_number = 1 then '' else 's' end
$migace$
;
create or replace function pg_temp.migace_no_lock(p_label text, p_attempt integer, p_attempts integer, p_code text default '55P03', p_within text default null,
    out o_message text, out o_detail text, out o_give_up boolean)
    language plpgsql as $migace$
declare
    v_locked text;
    v_waited interval;
    v_within text := coalesce(p_within, current_setting('lock_timeout'));
    v_what text := case when p_code = '40P01' then 'ended by PostgreSQL in a deadlock with another session' else 'no lock within ' || v_within end;
begin
    o_detail := pg_temp.migace_blockers();
    select string_agg(distinct split_part(blocker, ':', 1), ', ') into v_locked from unnest(string_to_array(o_detail, '; ')) as blocker;
    o_give_up := p_attempt = p_attempts;
    if o_give_up then
        o_message := format('%s in %s. Locked by another session: %s. Nothing is wrong with the database: start the same run again when the table is free.',
            v_what, case when p_attempts = 1 then '1 try' else p_attempts || ' tries' end, coalesce(v_locked, 'unknown'));
        return;
    end if;
    o_message := format('%s, attempt %s %s. Locked by another session: %s',
        v_what, p_attempt, case when p_attempts = 0 then 'without a limit' else 'of ' || p_attempts end, coalesce(v_locked, 'unknown'));
    if p_attempt = 1 then
        -- The waiting began with the first try, which has just ended.
        perform set_config('migace.lock_since', (clock_timestamp() - v_within::interval)::text, false), set_config('migace.lock_said', '', false);
    end if;
    v_waited := clock_timestamp() - current_setting('migace.lock_since')::timestamptz;
    -- Said with the first try of a step, whose pause is long, and then as often as lock_report says. A portion gives way
    -- many times in a second, and says so once it has waited for a second.
    if current_setting('migace.lock_said') = '' then
        if p_within is null or v_waited >= interval '1 second' then
            perform set_config('migace.lock_said', clock_timestamp()::text, false);
            raise notice '%: waiting for a lock. Held by another session: %. Each try takes at most %; tries: %.', p_label, coalesce(o_detail, 'unknown'),
                v_within, case when p_attempts = 0 then 'without a limit' else p_attempts::text end;
        end if;
    elsif clock_timestamp() - current_setting('migace.lock_said')::timestamptz >= pg_temp.migace_setting('lock_report', '1min')::interval then
        perform set_config('migace.lock_said', clock_timestamp()::text, false);
        raise notice '%: still waiting for a lock, for %. Held by another session: %.', p_label,
            case when v_waited < interval '2 minutes' then pg_temp.migace_count(extract(epoch from v_waited)::bigint, 'second')
                else pg_temp.migace_count((extract(epoch from v_waited) / 60)::bigint, 'minute') end, coalesce(o_detail, 'unknown');
    end if;
end
$migace$
;
create or replace function pg_temp.migace_give_up(p_uid text, p_snippet text, p_part text, p_checksum text, p_step integer, p_steps integer, p_sql text, p_started timestamptz, p_message text, p_detail text) returns void language plpgsql as $migace$
begin
    if current_setting('migace.try') <> '' then
        perform pg_temp.migace_end_try('failed', '55P03', p_message, p_detail, null);
    else
        perform pg_temp.migace_record(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, 'failed', p_sql, p_started, '55P03', p_message, p_detail, null);
    end if;
    perform set_config('migace.failed', format('%s, part %s: %s', p_snippet, p_part, p_message), false);
    perform set_config('migace.failed_at', format('%s, part %s', p_snippet, p_part), false);
    perform set_config('migace.gave_up', 'yes', false);
    perform pg_temp.migace_log('gave up at a lock', p_snippet, p_part, p_step, p_message);
    raise notice '%, part %: STOPPED AT A LOCK: %', p_snippet, p_part, p_message;
end
$migace$
;
create or replace function pg_temp.migace_lock_attempt(p_uid text, p_snippet text, p_part text, p_checksum text, p_step integer, p_steps integer, p_sql text, p_started timestamptz, p_attempt integer, p_attempts integer,
    p_code text default '55P03', p_within text default null, p_pause interval default null)
    returns boolean language plpgsql as $migace$
declare
    v_detail text;
    v_message text;
    v_give_up boolean;
begin
    -- A statement that waits for a lock makes everybody behind it wait too. It gives up after lock_timeout and tries
    -- again: without an end by default, because waiting is no failure. With a limit of tries the run ends there.
    select o_message, o_detail, o_give_up into v_message, v_detail, v_give_up
    from pg_temp.migace_no_lock(format('%s, part %s', p_snippet, p_part), p_attempt, p_attempts, p_code, p_within);
    if v_give_up then
        perform pg_temp.migace_give_up(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, p_started, v_message, v_detail);
        return false;
    end if;
    perform pg_temp.migace_end_try('no lock', p_code, v_message, v_detail, null);
    perform pg_temp.migace_log('no lock', p_snippet, p_part, p_step, v_message || coalesce('. ' || v_detail, ''));
    perform pg_sleep(extract(epoch from least(coalesce(p_pause, interval '1 day'), pg_temp.migace_setting('lock_pause', '5s')::interval)));
    perform pg_temp.migace_log('attempt', p_snippet, p_part, p_step,
        format('attempt %s %s', p_attempt + 1, case when p_attempts = 0 then 'without a limit' else 'of ' || p_attempts end));
    perform pg_temp.migace_start_try(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql);
    return true;
end
$migace$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_step(p_uid text, p_snippet text, p_part text, p_checksum text, p_step integer, p_steps integer, p_sql text, p_after text[], p_after_text text[], p_stop text, p_columns text[],
    p_min integer, p_max integer, p_expect text, p_strings text default null) returns void language plpgsql as $migace$
declare
    v_untrue integer;
    v_rows bigint;
    v_started timestamptz := clock_timestamp();
    v_attempts integer := pg_temp.migace_setting('lock_attempts', '0')::integer;
    v_attempt integer := 0;
    v_code text;
    v_message text;
    v_detail text;
    v_context text;
begin
    if current_setting('migace.dry') = 'yes' and p_columns is not null then
        perform pg_temp.migace_would_take_away(p_uid, p_snippet, p_part, p_columns);
    end if;
    if current_setting('migace.try') = '' then
        return;
    end if;
    -- A statement that waits for a lock makes everybody behind it wait too. It gives up after lock_timeout and tries again.
    loop
        v_attempt := v_attempt + 1;
        begin
            if p_stop is not null then
                raise exception using message = p_stop, errcode = 'MA001';
            end if;
            -- PostgreSQL refuses to drop a column or to change its type while a view uses it. The views go first, in the same transaction.
            if p_columns is not null then
                perform pg_temp.migace_clear_views(p_snippet, p_part, p_columns);
            end if;
            -- Native SQL of a project that reads a backslash in an ordinary text the old way: this one statement is read so.
            -- The value goes back right behind it, and a failure takes it back with everything else of the try.
            -- PostgreSQL would warn at every such backslash; the build of the project has said it already.
            if p_strings is not null then
                perform set_config('standard_conforming_strings', p_strings, true), set_config('escape_string_warning', 'off', true);
            end if;
            execute p_sql;
            get diagnostics v_rows = row_count;
            if p_strings is not null then
                perform set_config('standard_conforming_strings', 'on', true), set_config('escape_string_warning', current_setting('migace.session_escape_warning'), true);
            end if;
            -- expect-rows: a number outside the bounds undoes the statement, as every failure of a step does.
            if p_expect is not null then
                if v_rows < p_min or v_rows > coalesce(p_max, v_rows) then
                    raise exception using errcode = 'MA003', message = format('changed %s; expect-rows allows %s', pg_temp.migace_count(v_rows, 'row'), p_expect);
                end if;
                update @migace_schema@.mig_part_run set rows_changed = v_rows where id = current_setting('migace.try')::bigint;
            end if;
            if p_step = p_steps then
                v_untrue := pg_temp.migace_first_untrue(p_after);
                if v_untrue > 0 then
                    raise exception using message = 'verify-after is not true: ' || p_after_text[v_untrue], errcode = 'MA002';
                end if;
            end if;
            perform pg_temp.migace_end_try('done', null, null, null, null);
            perform pg_temp.migace_log('done', p_snippet, p_part, p_step, null);
            exit;
        exception
            when lock_not_available or deadlock_detected then
                if not pg_temp.migace_lock_attempt(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_attempt, v_attempts, sqlstate) then
                    return;
                end if;
            when others then
                get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
                perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_code, v_message, v_detail, v_context);
                return;
        end;
    end loop;
    perform set_config('migace.executed', (current_setting('migace.executed')::integer + 1)::text, false);
    if p_step = p_steps then
        raise notice '%, part %: done', p_snippet, p_part;
    end if;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
create or replace function pg_temp.migace_outside_end(p_uid text, p_snippet text, p_part text, p_checksum text, p_step integer, p_steps integer, p_after text[], p_after_text text[]) returns void language plpgsql as $migace$
declare
    v_untrue integer;
begin
    if current_setting('migace.failed') <> '' or current_setting('migace.try') = '' then
        return;
    end if;
    -- The statement has ended: the limit of one wait holds again for what follows.
    perform set_config('lock_timeout', pg_temp.migace_setting('lock_timeout', '500ms'), false), set_config('migace.cleanup', '', false);
    perform set_config('migace.executed', (current_setting('migace.executed')::integer + 1)::text, false);
    if p_step = p_steps then
        v_untrue := pg_temp.migace_first_untrue(p_after);
    end if;
    -- The statement ran and cannot be undone. Its try is done; a verify-after that is not true is a failure of its own.
    perform pg_temp.migace_end_try('done', null, null, null, null);
    perform pg_temp.migace_log('done', p_snippet, p_part, p_step, null);
    if v_untrue > 0 then
        perform set_config('migace.try', '', false);
        perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, null, clock_timestamp(),
            'MA002', 'verify-after is not true: ' || p_after_text[v_untrue], null, null);
        return;
    end if;
    if p_step = p_steps then
        raise notice '%, part %: done', p_snippet, p_part;
    end if;
end
$migace$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_retired(p_uid text, p_snippet text, p_part text, p_checksum text, p_reason text, p_former text[]) returns void language plpgsql as $migace$
begin
    if current_setting('migace.failed') <> '' then
        return;
    end if;
    -- Recorded once. A database where the part ran before keeps that record, so "ran" stays true there.
    if not exists (select 1 from @migace_schema@.mig_part_run r where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.state = 'retired') then
        perform pg_temp.migace_record(p_uid, p_snippet, p_part, p_checksum, 0, 0, 'retired', null, clock_timestamp(), null, p_reason, null, null);
        perform pg_temp.migace_log('retired', p_snippet, p_part, null, p_reason);
    end if;
    raise notice '%, part %: retired, never runs: %', p_snippet, p_part, p_reason || '';
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_known(p_uid text, p_snippet text, p_known text[]) returns void language plpgsql as $migace$
declare
    v_unknown text[];
begin
    if current_setting('migace.failed') <> '' or current_setting('migace.mode') = 'install' then
        return;
    end if;
    select array_agg(distinct r.part order by r.part) into v_unknown from @migace_schema@.mig_part_run r
    where r.snippet_uid = p_uid and r.state = 'done' and r.part <> all(coalesce(p_known, array[]::text[]));
    if v_unknown is not null then
        raise notice '%: the ledger has %, which this script does not know. % removed, or renamed without former-names.', p_snippet,
            case when cardinality(v_unknown) = 1 then 'the part "' || v_unknown[1] || '"' else 'the parts "' || array_to_string(v_unknown, '", "') || '"' end,
            case when cardinality(v_unknown) = 1 then 'It was' else 'They were' end;
    end if;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_snippet(p_uid text, p_name text, p_parts text[], p_retired text) returns void language plpgsql as $migace$
declare
    v_run bigint := nullif(current_setting('migace.run'), '')::bigint;
    v_state text;
begin
    if v_run is null then
        if current_setting('migace.dry') = 'yes' and p_retired is not null and current_setting('migace.failed') = '' then
            raise notice '%: retired, never runs: %', p_name, p_retired;
        end if;
        return;
    end if;
    -- A run that was refused tried nothing: it records no snippet of its script, and leaves those of the ledger as they are.
    if current_setting('migace.refused') <> '' then
        return;
    end if;
    v_state := case
        -- An install records every snippet as included: the schema that it would produce came with the install.
        when current_setting('migace.mode') = 'install' then 'included'
        when exists (select 1 from @migace_schema@.mig_snippet s where s.uid = p_uid and s.state = 'included') then 'included'
        when p_retired is not null then 'retired'
        when exists (select 1 from @migace_schema@.mig_part_run r where r.run_id = v_run and r.snippet_uid = p_uid and r.state = 'failed') then 'failed'
        when not exists (select 1 from unnest(p_parts) as part where not pg_temp.migace_ran(p_uid, string_to_array(part, ' '))) then 'done'
        -- Left out in this run, or left out by the run that decided it: a part whose condition was decided before records
        -- nothing in a later run of the same script, and the snippet stays what that decision made it.
        when exists (select 1 from @migace_schema@.mig_part_run r where r.snippet_uid = p_uid and r.state = 'skipped' and (r.run_id = v_run
            or not exists (select 1 from @migace_schema@.mig_part_run later where later.snippet_uid = r.snippet_uid and later.part = r.part and later.id > r.id))) then 'skipped'
        else 'pending'
    end;
    insert into @migace_schema@.mig_snippet (uid, name, state, updated_at) values (p_uid, p_name, v_state, clock_timestamp())
    on conflict (uid) do update set name = excluded.name, state = excluded.state, updated_at = excluded.updated_at;
    if p_retired is not null and current_setting('migace.failed') = '' then
        raise notice '%: retired, never runs: %', p_name, p_retired;
    end if;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
create or replace function pg_temp.migace_qualified(p_name text) returns text language sql as $migace$
    select quote_ident(current_setting('migace.run_schema')) || '.' || quote_ident(p_name)
$migace$
;
create or replace function pg_temp.migace_routine(p_name text, p_identity text) returns text language sql as $migace$
    select pg_temp.migace_qualified(p_name) || substr(p_identity, length(p_name) + 1)
$migace$
;
create or replace function pg_temp.migace_object_exists(p_kind text, p_name text, p_identity text, p_table text) returns boolean language plpgsql as $migace$
begin
    if p_kind = 'view' then
        return exists (select 1 from pg_class c where c.relnamespace = quote_ident(current_setting('migace.run_schema'))::regnamespace and c.relname = p_name and c.relkind = 'v');
    elsif p_kind = 'trigger' then
        return exists (select 1 from pg_trigger g join pg_class c on c.oid = g.tgrelid
            where c.relnamespace = quote_ident(current_setting('migace.run_schema'))::regnamespace and c.relname = p_table and g.tgname = p_name and not g.tgisinternal);
    end if;
    return exists (select 1 from pg_proc p where p.oid = to_regprocedure(pg_temp.migace_routine(p_name, p_identity))
        and p.prokind = case p_kind when 'procedure' then 'p' else 'f' end);
end
$migace$
;
create or replace function pg_temp.migace_grants(p_view oid) returns text language sql as $migace$
    -- The permissions on a view that others than its owner have, as statements that give them again.
    select string_agg(format('grant %s on %s to %s', a.privilege_type, pg_temp.migace_qualified(c.relname),
        case when a.grantee = 0 then 'public' else quote_ident(pg_get_userbyid(a.grantee)) end), E'\n' order by a.grantee, a.privilege_type)
    from pg_class c, aclexplode(c.relacl) a
    where c.oid = p_view and a.grantee <> c.relowner
$migace$
;
create or replace function pg_temp.migace_give_back(p_grants text) returns void language plpgsql as $migace$
declare
    v_grant text;
begin
    foreach v_grant in array coalesce(string_to_array(p_grants, E'\n'), array[]::text[]) loop
        begin
            execute v_grant;
        exception when insufficient_privilege then
            -- Only the owner that an object had can be refused here: the user of the run is no member of that role.
            if v_grant not like 'alter %' then
                raise;
            end if;
            raise notice 'The owner is not given back, and the object belongs to % now: % was refused. Run it as a member of that role.', current_user, v_grant;
        end;
    end loop;
end
$migace$
;
create or replace function pg_temp.migace_no_materialized(p_views oid[], p_what text) returns void language plpgsql as $migace$
declare
    v_name text;
begin
    select string_agg(c.relname, ', ') into v_name from pg_class c where c.oid = any(p_views) and c.relkind <> 'v';
    if v_name is not null then
        raise exception 'The materialized view % uses %. It holds data and is not dropped by a run; change it with a snippet first.', v_name, p_what;
    end if;
end
$migace$
;
create or replace function pg_temp.migace_routine_label(p_routine oid, p_qualified boolean) returns text language sql as $migace$
    -- A function or a procedure as the ledger and a statement name it: "function total_of(bigint)".
    select case p.prokind when 'p' then 'procedure ' else 'function ' end || case when p_qualified then pg_temp.migace_qualified(p.proname) else p.proname::text end
        || '(' || oidvectortypes(p.proargtypes) || ')'
    from pg_proc p where p.oid = p_routine
$migace$
;
create or replace function pg_temp.migace_owner(p_class oid, p_object oid) returns text language sql as $migace$
    -- The statement that gives a view, a function or a procedure its owner again: an object that is made again belongs to
    -- who made it, and a function with security definer runs with those rights.
    select format('alter view %s owner to %s', pg_temp.migace_qualified(c.relname), quote_ident(pg_get_userbyid(c.relowner)))
    from pg_class c where p_class = 'pg_class'::regclass and c.oid = p_object
    union all
    select format('alter %s owner to %s', pg_temp.migace_routine_label(p.oid, true), quote_ident(pg_get_userbyid(p.proowner)))
    from pg_proc p where p_class = 'pg_proc'::regclass and p.oid = p_object
$migace$
;
create or replace function pg_temp.migace_routine_grants(p_routine oid) returns text language sql as $migace$
    -- The permissions on a function or a procedure that differ from those of a new one, as statements that set them again.
    select string_agg(line, E'\n' order by position, line) from (
        select 1 as position, format('revoke execute on %s from public', pg_temp.migace_routine_label(p.oid, true)) as line from pg_proc p
        where p.oid = p_routine and p.proacl is not null and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)
        union all
        select 2, format('grant execute on %s to %s', pg_temp.migace_routine_label(p.oid, true), quote_ident(pg_get_userbyid(a.grantee))) from pg_proc p, aclexplode(p.proacl) a
        where p.oid = p_routine and a.grantee not in (0, p.proowner)
    ) as lines
$migace$
;
create or replace function pg_temp.migace_view_as_it_is(p_view oid) returns text language sql as $migace$
    -- What brings a view back as it is: the view with its options, its owner, its comment and its permissions, each as
    -- a statement that can be run. For a view that a run takes away and that is not of schema/.
    select format('create view %s%s as %s;', pg_temp.migace_qualified(c.relname), coalesce(' with (' || array_to_string(c.reloptions, ', ') || ')', ''),
            rtrim(pg_get_viewdef(c.oid), E'; \n'))
        || format(E'\nalter view %s owner to %s;', pg_temp.migace_qualified(c.relname), quote_ident(pg_get_userbyid(c.relowner)))
        || coalesce(format(E'\ncomment on view %s is ', pg_temp.migace_qualified(c.relname)) || quote_literal(obj_description(c.oid, 'pg_class')) || ';', '')
        || coalesce(E'\n' || replace(pg_temp.migace_grants(c.oid), E'\n', E';\n') || ';', '')
    from pg_class c where c.oid = p_view
$migace$
;
create or replace function pg_temp.migace_routine_as_it_is(p_routine oid) returns text language sql as $migace$
    -- The same for a function or a procedure.
    select rtrim(pg_get_functiondef(p.oid), E'; \n') || ';'
        || format(E'\nalter %s owner to %s;', pg_temp.migace_routine_label(p.oid, true), quote_ident(pg_get_userbyid(p.proowner)))
        || coalesce(format(E'\ncomment on %s is ', pg_temp.migace_routine_label(p.oid, true)) || quote_literal(obj_description(p.oid, 'pg_proc')) || ';', '')
        || coalesce(E'\n' || replace(pg_temp.migace_routine_grants(p.oid), E'\n', E';\n') || ';', '')
    from pg_proc p where p.oid = p_routine
$migace$
;
create or replace function pg_temp.migace_using(p_relation oid, p_attnum integer) returns table (class oid, object oid) language sql as $migace$
    -- What PostgreSQL ties to a column, or without a column to a whole relation, and a run can take away and bring back:
    -- the views that use it, the functions and procedures whose body PostgreSQL knows (begin atomic, or return), and the
    -- views and routines built on those. A routine that returns the rows of a relation or takes one hangs on its row type,
    -- or on the array of it, and not on a column: it is found where the whole relation is asked for.
    with recursive found (class, object, top) as (
        select 'pg_class'::regclass::oid, p_relation, true
        union
        select u.class, u.object, false from found f
        join pg_depend d on ((d.refclassid = f.class and d.refobjid = f.object and (not f.top or p_attnum is null or d.refobjsubid = p_attnum))
                or (f.class = 'pg_class'::regclass and (not f.top or p_attnum is null) and d.refclassid = 'pg_type'::regclass and d.classid = 'pg_proc'::regclass
                    and d.refobjid in (select unnest(array[y.oid, y.typarray]) from pg_type y where y.typrelid = f.object)))
            and d.classid in ('pg_rewrite'::regclass, 'pg_proc'::regclass)
        left join pg_rewrite r on d.classid = 'pg_rewrite'::regclass and r.oid = d.objid
        left join pg_class v on v.oid = r.ev_class and v.relkind in ('v', 'm')
        cross join lateral (select case when d.classid = 'pg_proc'::regclass then d.classid else 'pg_class'::regclass end::oid as class,
            case when d.classid = 'pg_proc'::regclass then d.objid else v.oid end as object) u
        where u.object is not null and (u.class, u.object) is distinct from (f.class, f.object)
    )
    select class, object from found where not top
$migace$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_in_the_way(p_columns text[]) returns table (class oid, object oid) language plpgsql as $migace$
declare
    -- What PostgreSQL ties to the columns of a step, each named "table.column", and to the tables that it drops, each
    -- named alone: a table that is not there, or a column that it does not have, has nothing in its way.
    v_entry text;
    v_table oid;
    v_column text;
    v_attnum integer;
begin
    foreach v_entry in array p_columns loop
        -- A table that the step creates, written with a plus before its name: a view of that name which MIG-Ace installed
        -- and which the schema of this script no longer has goes, with what is built on it. Every other relation of that
        -- name stays, and PostgreSQL says that the name is taken.
        if left(v_entry, 1) = '+' then
            v_table := to_regclass(pg_temp.migace_qualified(substr(v_entry, 2)));
            if exists (select 1 from pg_class c where c.oid = v_table and c.relkind = 'v')
                    and exists (select 1 from @migace_schema@.mig_object o where o.kind = 'view' and o.identity = substr(v_entry, 2))
                    and not (current_setting('migace.views')::jsonb ? substr(v_entry, 2)) then
                return query select 'pg_class'::regclass::oid, v_table::oid;
                return query select u.class, u.object from pg_temp.migace_using(v_table, null) u;
            end if;
            continue;
        end if;
        v_table := to_regclass(pg_temp.migace_qualified(split_part(v_entry, '.', 1)));
        v_column := substr(v_entry, length(split_part(v_entry, '.', 1)) + 2);
        select a.attnum into v_attnum from pg_attribute a
        where a.attrelid = v_table and a.attname = v_column and a.attnum > 0 and not a.attisdropped;
        -- A table has no number of a column, which asks for everything that is tied to the table.
        if v_column = '' or v_attnum is not null then
            return query select u.class, u.object from pg_temp.migace_using(v_table, v_attnum) u;
        end if;
    end loop;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
create or replace function pg_temp.migace_uses(p_columns text[], p_what boolean) returns text language sql as $migace$
    -- The words for what stands in the way of a step: of one that drops tables, and of one that changes columns.
    select case when left(p_columns[1], 1) = '+' then case when p_what then '' else 'has ' end || 'the name of a table that this part creates, or is built on the view of that name'
        when p_columns[1] like '%.%' then case when p_what then '' else 'uses ' end || 'a column that this part changes'
        else case when p_what then '' else 'uses ' end || 'a table that this part drops' end
$migace$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_clear_views(p_snippet text, p_part text, p_columns text[]) returns void language plpgsql as $migace$
declare
    v_entry text;
    v_table text;
    v_names text[];
    v_name text;
begin
    perform pg_temp.migace_take_away(p_snippet, p_part, p_snippet || ', part ' || p_part,
        array(select distinct w.object from pg_temp.migace_in_the_way(p_columns) w where w.class = 'pg_class'::regclass),
        array(select distinct w.object from pg_temp.migace_in_the_way(p_columns) w where w.class = 'pg_proc'::regclass),
        pg_temp.migace_uses(p_columns, false), pg_temp.migace_uses(p_columns, true));
    -- A trigger that names a column, with "update of" or in its "when", hangs on that column as a view does. One that
    -- MIG-Ace installed goes before the step, and the one of schema/ is created again at the end of the run, where the
    -- triggers that are missing are made. A trigger of somebody else stays: a run does not know how to bring it back.
    foreach v_entry in array p_columns loop
        continue when left(v_entry, 1) = '+' or v_entry not like '%.%';
        v_table := split_part(v_entry, '.', 1);
        v_names := array(select distinct g.tgname::text from pg_trigger g
            join pg_depend d on d.classid = 'pg_trigger'::regclass and d.objid = g.oid and d.refclassid = 'pg_class'::regclass and d.refobjid = g.tgrelid
            join pg_attribute a on a.attrelid = g.tgrelid and a.attnum = d.refobjsubid
            where g.tgrelid = to_regclass(pg_temp.migace_qualified(v_table)) and not g.tgisinternal and a.attname = split_part(v_entry, '.', 2)
                and exists (select 1 from @migace_schema@.mig_object o where o.kind = 'trigger' and o.identity = g.tgname || ' on ' || v_table)
            order by 1);
        continue when cardinality(v_names) = 0;
        foreach v_name in array v_names loop
            execute format('drop trigger %I on %s', v_name, pg_temp.migace_qualified(v_table));
        end loop;
        perform pg_temp.migace_log('triggers dropped', p_snippet, p_part, null, array_to_string(v_names, ', '));
        raise notice '%, part %: the trigger% % on % name% a column that this part changes. % for a time, and % of schema/ % created again at the end of the run.', p_snippet, p_part,
            case when cardinality(v_names) = 1 then '' else 's' end, array_to_string(v_names, ', '), v_table, case when cardinality(v_names) = 1 then 's' else '' end,
            case when cardinality(v_names) = 1 then 'It goes' else 'They go' end, case when cardinality(v_names) = 1 then 'the one' else 'those' end,
            case when cardinality(v_names) = 1 then 'is' else 'are' end;
    end loop;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
create or replace function pg_temp.migace_would_take_away(p_uid text, p_snippet text, p_part text, p_columns text[]) returns void language plpgsql as $migace$
declare
    -- A dry run, at a step of a part that would run or would be tried: what stands in the way of the step.
    v_phase text := '';
    v_each record;
begin
    if current_setting('migace.dry_said') <> p_uid || '/' || p_part || '/' || v_phase or current_setting('migace.skip') = p_uid || '/' || p_part then
        return;
    end if;
    perform pg_temp.migace_would_go(p_snippet || ', part ' || p_part,
        array(select w.object from pg_temp.migace_in_the_way(p_columns) w where w.class = 'pg_class'::regclass),
        array(select w.object from pg_temp.migace_in_the_way(p_columns) w where w.class = 'pg_proc'::regclass), pg_temp.migace_uses(p_columns, false));
    -- A policy or a trigger of somebody else that names a column of the step: PostgreSQL refuses the step while it does,
    -- and a run takes neither away. The trigger with which a rename keeps its two columns the same names no column in
    -- the sense of the catalog, since it fires on every write, so it is not among them.
    for v_each in
        select kind, name, relation, attribute from (
            select 1 as position, 'policy' as kind, p.polname::text as name, c.relname::text as relation, a.attname::text as attribute
            from pg_depend d join pg_policy p on p.oid = d.objid join pg_class c on c.oid = d.refobjid join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
            where d.classid = 'pg_policy'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjsubid > 0
                and d.refobjid = to_regclass(pg_temp.migace_qualified(c.relname))
            union
            select 2, 'trigger', g.tgname::text, c.relname::text, a.attname::text
            from pg_depend d join pg_trigger g on g.oid = d.objid join pg_class c on c.oid = d.refobjid join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
            where d.classid = 'pg_trigger'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjsubid > 0 and not g.tgisinternal
                and d.refobjid = to_regclass(pg_temp.migace_qualified(c.relname))
        ) as found
        where relation || '.' || attribute = any(p_columns)
        order by position, name
    loop
        raise notice '%, part %: would stop: the % % of the table % names the column %.%, and PostgreSQL does not let a column go or change its type while it does. Take it away for the upgrade and bring it back afterwards, or change it so that it names the column no more.',
            p_snippet, p_part, v_each.kind, v_each.name, v_each.relation, v_each.relation, v_each.attribute;
    end loop;
end
$migace$
;
create or replace function pg_temp.migace_would_lose(p_uid text, p_snippet text, p_part text, p_checksum text, p_table text, p_from text, p_to text, p_carried text[]) returns void language plpgsql as $migace$
declare
    -- A dry run, behind the step that drops the old column of a rename by way of a second column. The description of the
    -- new column says which indexes and constraints it gets. An index, a check constraint or extended statistics that
    -- somebody put on the old column and that the description does not name goes with the old column.
    v_phase text := '';
    v_table regclass := to_regclass(pg_temp.migace_qualified(p_table));
    v_old smallint;
    v_each record;
begin
    if current_setting('migace.dry_said') <> p_uid || '/' || p_part || '/' || v_phase or current_setting('migace.skip') = p_uid || '/' || p_part then
        return;
    end if;
    select a.attnum into v_old from pg_attribute a where a.attrelid = v_table and a.attname = p_from and a.attnum > 0 and not a.attisdropped;
    if v_old is null then
        return;
    end if;
    for v_each in
        select kind, name from (
            select 1 as position, 'index' as kind, c.relname::text as name from pg_index i join pg_class c on c.oid = i.indexrelid
            where i.indrelid = v_table and v_old = any(i.indkey) and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)
            union
            select 2, 'check constraint', k.conname::text from pg_constraint k where k.conrelid = v_table and k.contype = 'c' and v_old = any(k.conkey)
            union
            select 3, 'extended statistics', x.stxname::text from pg_statistic_ext x where x.stxrelid = v_table and v_old = any(x.stxkeys)
        ) as found
        where name <> all(p_carried) and name not like replace('mig_', '_', '\_') || '%'
        order by position, name
    loop
        raise notice '%, part %: would lose the % %, which names the column %.%, and the description of the new column does not name it: it would go with the old column in the phase finish, and % would have none. Name it under new-column, or make it again for % afterwards.',
            p_snippet, p_part, v_each.kind, v_each.name, p_table, p_from, p_to, p_to;
    end loop;
end
$migace$
;
create or replace function pg_temp.migace_would_go(p_who text, p_views oid[], p_routines oid[], p_uses text) returns void language plpgsql as $migace$
declare
    -- A dry run names what a run would take away and not bring back: the views, functions and procedures that are not
    -- of schema/, as the catalog has them now. A materialized view among them would stop the run there.
    v_known jsonb := current_setting('migace.views')::jsonb;
    v_script jsonb := current_setting('migace.routines')::jsonb;
    v_name text;
begin
    select string_agg(c.relname, ', ' order by c.oid) into v_name from pg_class c where c.relkind <> 'v' and c.oid = any(p_views);
    if v_name is not null then
        raise notice '%: would stop: the materialized view % %. It holds data and is not dropped by a run; change it with a snippet first.', p_who, v_name, p_uses;
        return;
    end if;
    for v_name in
        select listed from (
            select 1 as position, c.oid, 'view ' || c.relname as listed from pg_class c where c.oid = any(p_views) and not v_known ? c.relname
            union all
            select 2, p.oid, pg_temp.migace_routine_label(p.oid, false) from pg_proc p
            where p.oid = any(p_routines) and not v_script ? pg_temp.migace_routine_label(p.oid, false)
        ) as found order by position, oid
    loop
        perform set_config('migace.dry_taken', (current_setting('migace.dry_taken')::integer + 1)::text, false);
        raise notice '%: would take away the %, which %. It is not in schema/ and would not come back; a run keeps in the log what brings it back.', p_who, v_name, p_uses;
    end loop;
end
$migace$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_take_away(p_snippet text, p_part text, p_who text, p_views oid[], p_routines oid[], p_uses text, p_what text)
    returns void language plpgsql as $migace$
declare
    -- Takes views, functions and procedures away that stand in the way of a change, without cascade. Those of schema/
    -- come back at the end of the run with the permissions they had; of every other one the definition goes to the log.
    v_views oid[] := p_views;
    v_routines oid[] := p_routines;
    v_view record;
    v_routine record;
    v_known jsonb := current_setting('migace.views')::jsonb;
    v_script jsonb := current_setting('migace.routines')::jsonb;
    v_gone text[] := array[]::text[];
    v_left text[];
    v_drops text[];
    v_drop text;
    v_message text;
    v_detail text;
begin
    if cardinality(v_views) = 0 and cardinality(v_routines) = 0 then
        return;
    end if;
    perform pg_temp.migace_no_materialized(v_views, p_what);
    for v_view in select c.oid, c.relname from pg_class c where c.oid = any(v_views) order by c.oid loop
        v_gone := v_gone || v_view.relname::text;
        if v_known ? v_view.relname then
            -- A view of the script comes back at the end of the run, from its definition, with the permissions it had.
            insert into @migace_schema@.mig_object (kind, identity, checksum, saved_grants) values ('view', v_view.relname, null, nullif(concat_ws(E'\n', pg_temp.migace_grants(v_view.oid), pg_temp.migace_owner('pg_class'::regclass, v_view.oid)), ''))
            on conflict (kind, identity) do update set saved_grants = excluded.saved_grants;
        else
            perform pg_temp.migace_log('view dropped', p_snippet, p_part, null, pg_temp.migace_view_as_it_is(v_view.oid));
            perform set_config('migace.taken_away', concat_ws(', ', nullif(current_setting('migace.taken_away'), ''), 'view ' || v_view.relname), false);
            raise notice '%: the view % %. It is not in schema/ and does not come back; its definition is in the log.', p_who, v_view.relname, p_uses;
        end if;
    end loop;
    if cardinality(v_views) > 0 then
        perform pg_temp.migace_log('views dropped', p_snippet, p_part, null, array_to_string(v_gone, ', '));
        raise notice '%: the views % go for a time. Those of schema/ are created again at the end of the run.', p_who, array_to_string(v_gone, ', ');
    end if;
    v_gone := array[]::text[];
    for v_routine in select p.oid, split_part(pg_temp.migace_routine_label(p.oid, false), ' ', 1) as kind,
            substr(pg_temp.migace_routine_label(p.oid, false), strpos(pg_temp.migace_routine_label(p.oid, false), ' ') + 1) as identity
            from pg_proc p where p.oid = any(v_routines) order by 3 loop
        v_gone := v_gone || v_routine.identity;
        if v_script ? (v_routine.kind || ' ' || v_routine.identity) then
            -- A function or a procedure of the script comes back at the end of the run too, with the permissions it had.
            insert into @migace_schema@.mig_object (kind, identity, checksum, saved_grants) values (v_routine.kind, v_routine.identity, null,
                nullif(concat_ws(E'\n', pg_temp.migace_routine_grants(v_routine.oid), pg_temp.migace_owner('pg_proc'::regclass, v_routine.oid)), ''))
            on conflict (kind, identity) do update set saved_grants = excluded.saved_grants;
        else
            perform pg_temp.migace_log('routine dropped', p_snippet, p_part, null, pg_temp.migace_routine_as_it_is(v_routine.oid));
            perform set_config('migace.taken_away', concat_ws(', ', nullif(current_setting('migace.taken_away'), ''), v_routine.kind || ' ' || v_routine.identity), false);
            raise notice '%: the % % %. It is not in schema/ and does not come back; its definition is in the log.', p_who, v_routine.kind, v_routine.identity, p_uses;
        end if;
    end loop;
    if cardinality(v_routines) > 0 then
        perform pg_temp.migace_log('routines dropped', p_snippet, p_part, null, array_to_string(v_gone, ', '));
        raise notice '%: the functions and procedures % go for a time. Those of schema/ are created again at the end of the run.', p_who, array_to_string(v_gone, ', ');
    end if;
    -- One of them may be built on another: what nothing of the list is built on goes first. Nothing else goes with them:
    -- when something else is built on one, such as a default of a column, PostgreSQL refuses and the part stops.
    v_drops := array(select format('drop view %s', c.oid::regclass) from pg_class c where c.oid = any(v_views) order by c.oid desc)
        || array(select 'drop ' || pg_temp.migace_routine_label(p.oid, true) from pg_proc p where p.oid = any(v_routines) order by p.oid desc);
    while cardinality(v_drops) > 0 loop
        v_left := array[]::text[];
        foreach v_drop in array v_drops loop
            begin
                execute v_drop;
            exception when dependent_objects_still_exist then
                get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
                v_left := v_left || v_drop;
            end;
        end loop;
        if cardinality(v_left) = cardinality(v_drops) then
            raise exception using message = v_message || ': ' || replace(v_detail, E'\n', '; '), errcode = '2BP01';
        end if;
        v_drops := v_left;
    end loop;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
create or replace function pg_temp.migace_replace_view(p_name text, p_sql text) returns void language plpgsql as $migace$
declare
    v_target oid;
    v_grants text;
begin
    -- What is built on the view goes first, without cascade: the views, and the functions and procedures whose body
    -- PostgreSQL knows. Those of schema/ are created again behind this view, each by its own statement of the run.
    select c.oid into v_target from pg_class c where c.relnamespace = quote_ident(current_setting('migace.run_schema'))::regnamespace and c.relname = p_name and c.relkind = 'v';
    v_grants := nullif(concat_ws(E'\n', pg_temp.migace_grants(v_target), pg_temp.migace_owner('pg_class'::regclass, v_target)), '');
    perform pg_temp.migace_take_away('objects', 'view ' || p_name, 'view ' || p_name,
        array(select u.object from pg_temp.migace_using(v_target, null) u where u.class = 'pg_class'::regclass),
        array(select u.object from pg_temp.migace_using(v_target, null) u where u.class = 'pg_proc'::regclass),
        format('is built on the view %s, which changed', p_name), 'the view ' || p_name);
    execute format('drop view %s', pg_temp.migace_qualified(p_name));
    execute p_sql;
    perform pg_temp.migace_give_back(v_grants);
end
$migace$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_object(p_kind text, p_name text, p_identity text, p_table text, p_checksum text,
    p_sql text, p_replace text, p_extras text[]) returns void language plpgsql as $migace$
declare
    v_label text := p_kind || ' ' || p_identity;
    v_installed text;
    v_saved text;
    v_exists boolean;
    v_action text;
    v_extra text;
    v_started timestamptz := clock_timestamp();
    v_attempts integer := pg_temp.migace_setting('lock_attempts', '0')::integer;
    v_attempt integer := 0;
    v_give_up boolean;
    v_code text;
    v_message text;
    v_detail text;
    v_context text;
begin
    perform set_config('migace.try', '', false);
    if current_setting('migace.failed') <> '' then
        return;
    end if;
    select o.checksum, o.saved_grants into v_installed, v_saved from @migace_schema@.mig_object o where o.kind = p_kind and o.identity = p_identity;
    v_exists := pg_temp.migace_object_exists(p_kind, p_name, p_identity, p_table);
    -- What the ledger installed with this checksum, and what is still there, is left alone.
    if v_installed is not distinct from p_checksum and v_exists and coalesce(current_setting('migace.replace_objects', true), '') <> 'all' then
        return;
    end if;
    v_action := case when v_exists then 'replaced' else 'created' end;
    if current_setting('migace.dry') = 'yes' then
        if v_exists then
            perform set_config('migace.dry_replaced', (current_setting('migace.dry_replaced')::integer + 1)::text, false);
        else
            perform set_config('migace.dry_created', (current_setting('migace.dry_created')::integer + 1)::text, false);
        end if;
        raise notice '%: would be %', v_label, v_action;
        if v_exists and p_kind = 'view' then
            perform pg_temp.migace_would_go(v_label,
                array(select u.object from pg_temp.migace_using(to_regclass(pg_temp.migace_qualified(p_name)), null) u where u.class = 'pg_class'::regclass),
                array(select u.object from pg_temp.migace_using(to_regclass(pg_temp.migace_qualified(p_name)), null) u where u.class = 'pg_proc'::regclass),
                format('is built on the view %s, which would change', p_name));
        end if;
        return;
    end if;
    perform pg_temp.migace_running('objects', v_label);
    loop
        v_attempt := v_attempt + 1;
        begin
            if not v_exists then
                execute p_sql;
            elsif p_kind = 'view' then
                perform pg_temp.migace_replace_view(p_name, p_sql);
            elsif p_kind = 'trigger' then
                execute format('drop trigger %I on %s', p_name, pg_temp.migace_qualified(p_table));
                execute p_sql;
            else
                begin
                    execute p_replace;
                exception when invalid_function_definition then
                    -- Another result type: PostgreSQL cannot give the routine a new body. It is dropped and created.
                    begin
                        execute format('drop %s %s', p_kind, pg_temp.migace_routine(p_name, p_identity));
                    exception when dependent_objects_still_exist then
                        get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
                        raise exception using message = v_message || ': ' || replace(v_detail, E'\n', '; '), errcode = '2BP01';
                    end;
                    execute p_sql;
                end;
                -- A routine that is replaced keeps its comment, and schema/ may have none any more: the comment goes, and the
                -- statements of schema/ that follow write the one that it has.
                execute format('comment on %s %s is null', p_kind, pg_temp.migace_routine(p_name, p_identity));
            end if;
            foreach v_extra in array coalesce(p_extras, array[]::text[]) loop
                execute v_extra;
            end loop;
            perform pg_temp.migace_give_back(v_saved);
            insert into @migace_schema@.mig_object (kind, identity, checksum, run_id, installed_at, saved_grants)
            values (p_kind, p_identity, p_checksum, current_setting('migace.run')::bigint, clock_timestamp(), null)
            on conflict (kind, identity) do update set checksum = excluded.checksum, run_id = excluded.run_id, installed_at = excluded.installed_at, saved_grants = null;
            perform pg_temp.migace_record('@objects', 'objects', v_label, p_checksum, 1, 1, 'done', p_sql, v_started, null, null, null, null);
            perform pg_temp.migace_log('object ' || v_action, 'objects', v_label, null, null);
            exit;
        exception
            when lock_not_available or deadlock_detected then
                v_code := sqlstate;
                select o_message, o_detail, o_give_up into v_message, v_detail, v_give_up from pg_temp.migace_no_lock(v_label, v_attempt, v_attempts, v_code);
                if v_give_up then
                    perform pg_temp.migace_give_up('@objects', 'objects', v_label, p_checksum, 1, 1, p_sql, v_started, v_message, v_detail);
                    return;
                end if;
                perform pg_temp.migace_record('@objects', 'objects', v_label, p_checksum, 1, 1, 'no lock', p_sql, v_started, v_code, v_message, v_detail, null);
                perform pg_temp.migace_log('no lock', 'objects', v_label, null, v_message || coalesce('. ' || v_detail, ''));
                perform pg_sleep(extract(epoch from pg_temp.migace_setting('lock_pause', '5s')::interval));
                v_started := clock_timestamp();
            when others then
                get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
                perform pg_temp.migace_fail('@objects', 'objects', v_label, p_checksum, 1, 1, p_sql, v_started, v_code, v_message, v_detail, v_context);
                return;
        end;
    end loop;
    perform set_config('migace.executed', (current_setting('migace.executed')::integer + 1)::text, false);
    raise notice '%: %', v_label, v_action;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_would_drop(p_script text[]) returns void language plpgsql as $migace$
declare
    v_row record;
begin
    if current_setting('migace.dry_dropped') <> '0' then
        return;
    end if;
    for v_row in select o.kind, o.identity from @migace_schema@.mig_object o where (o.kind || ' ' || o.identity) <> all(p_script) order by o.kind, o.identity loop
        perform set_config('migace.dry_dropped', (current_setting('migace.dry_dropped')::integer + 1)::text, false);
        raise notice '% %: would be dropped', v_row.kind, v_row.identity;
    end loop;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_dropped(p_kind text, p_identity text) returns void language plpgsql as $migace$
begin
    delete from @migace_schema@.mig_object o where o.kind = p_kind and o.identity = p_identity;
    perform pg_temp.migace_log('object dropped', 'objects', p_kind || ' ' || p_identity, null, null);
    perform set_config('migace.executed', (current_setting('migace.executed')::integer + 1)::text, false);
    raise notice '% %: dropped', p_kind, p_identity;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_objects_end(p_script text[]) returns void language plpgsql as $migace$
declare
    v_row record;
    v_views text[];
    v_left text[];
    v_name text;
    v_unknown text;
    v_counts record;
    v_started timestamptz := clock_timestamp();
    v_code text;
    v_message text;
    v_detail text;
    v_context text;
begin
    perform set_config('migace.try', '', false);
    if current_setting('migace.failed') <> '' then
        return;
    end if;
    if current_setting('migace.dry') = 'yes' then
        perform pg_temp.migace_would_drop(p_script);
        raise notice 'Views, functions, procedures and triggers: % would be created, % replaced, % dropped, % left alone.',
            current_setting('migace.dry_created'), current_setting('migace.dry_replaced'), current_setting('migace.dry_dropped'),
            cardinality(p_script) - current_setting('migace.dry_created')::integer - current_setting('migace.dry_replaced')::integer;
        return;
    end if;
    -- What the ledger installed and the script no longer has goes: triggers, then views, then functions and procedures.
    begin
        for v_row in select o.identity from @migace_schema@.mig_object o where o.kind = 'trigger' and ('trigger ' || o.identity) <> all(p_script) order by o.identity loop
            execute format('drop trigger if exists %I on %s', split_part(v_row.identity, ' on ', 1), pg_temp.migace_qualified(split_part(v_row.identity, ' on ', 2)));
            perform pg_temp.migace_dropped('trigger', v_row.identity);
        end loop;
        -- A routine that returns the rows of a view or takes one hangs on the row type of the view, and the view cannot go
        -- before it. One that a view of the list uses in its turn waits for the loop of the routines.
        for v_row in select o.kind, o.identity from @migace_schema@.mig_object o where o.kind in ('function', 'procedure') and (o.kind || ' ' || o.identity) <> all(p_script)
                and pg_temp.migace_object_exists(o.kind, split_part(o.identity, '(', 1), o.identity, null)
                and exists (select 1 from pg_depend d join pg_type y on d.refobjid in (y.oid, y.typarray) join pg_class c on c.oid = y.typrelid and c.relkind = 'v'
                    where d.classid = 'pg_proc'::regclass and d.refclassid = 'pg_type'::regclass
                        and d.objid = pg_temp.migace_routine(split_part(o.identity, '(', 1), o.identity)::regprocedure)
                order by o.identity loop
            begin
                execute format('drop %s %s', v_row.kind, pg_temp.migace_routine(split_part(v_row.identity, '(', 1), v_row.identity));
                perform pg_temp.migace_dropped(v_row.kind, v_row.identity);
            exception when dependent_objects_still_exist then
                null;
            end;
        end loop;
        -- A view that another view of the list is built on goes after it.
        v_views := array(select o.identity from @migace_schema@.mig_object o where o.kind = 'view' and ('view ' || o.identity) <> all(p_script) order by o.identity);
        while cardinality(v_views) > 0 loop
            v_left := array[]::text[];
            foreach v_name in array v_views loop
                begin
                    -- What went before a part, or by hand, is only taken out of the ledger.
                    if pg_temp.migace_object_exists('view', v_name, v_name, null) then
                        execute format('drop view %s', pg_temp.migace_qualified(v_name));
                    end if;
                    perform pg_temp.migace_dropped('view', v_name);
                exception when dependent_objects_still_exist then
                    get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
                    v_left := v_left || v_name;
                end;
            end loop;
            if cardinality(v_left) = cardinality(v_views) then
                raise exception using message = v_message || ': ' || replace(v_detail, E'\n', '; '), errcode = '2BP01';
            end if;
            v_views := v_left;
        end loop;
        for v_row in select o.kind, o.identity from @migace_schema@.mig_object o where o.kind in ('function', 'procedure') and (o.kind || ' ' || o.identity) <> all(p_script)
                order by o.identity loop
            if pg_temp.migace_object_exists(v_row.kind, split_part(v_row.identity, '(', 1), v_row.identity, null) then
                execute format('drop %s %s', v_row.kind, pg_temp.migace_routine(split_part(v_row.identity, '(', 1), v_row.identity));
            end if;
            perform pg_temp.migace_dropped(v_row.kind, v_row.identity);
        end loop;
    exception when others then
        get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
        perform pg_temp.migace_fail('@objects', 'objects', 'drop', '', 1, 1, null, v_started, v_code, v_message, v_detail, v_context);
        return;
    end;
    -- Objects of these kinds that MIG-Ace did not install, such as those of an administrator, are left alone.
    select string_agg(listed, ', ' order by listed) into v_unknown from (
        select 'view ' || c.relname as listed from pg_class c
        where c.relnamespace = quote_ident(current_setting('migace.run_schema'))::regnamespace and c.relkind = 'v'
            and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
        union all
        select case p.prokind when 'p' then 'procedure ' else 'function ' end || p.proname || '(' || oidvectortypes(p.proargtypes) || ')' from pg_proc p
        where p.pronamespace = quote_ident(current_setting('migace.run_schema'))::regnamespace and p.prokind in ('f', 'p')
            and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
        union all
        select 'trigger ' || g.tgname || ' on ' || c.relname from pg_trigger g join pg_class c on c.oid = g.tgrelid
        where c.relnamespace = quote_ident(current_setting('migace.run_schema'))::regnamespace and not g.tgisinternal
    ) as objects
    where listed <> all(p_script) and not exists (select 1 from @migace_schema@.mig_object o where o.kind || ' ' || o.identity = listed);
    if v_unknown is not null then
        raise notice 'Left alone, not installed by MIG-Ace: %', v_unknown;
    end if;
    select count(distinct l.part) filter (where l.event = 'object created') as created, count(distinct l.part) filter (where l.event = 'object replaced') as replaced,
        count(distinct l.part) filter (where l.event = 'object dropped') as dropped
    into v_counts from @migace_schema@.mig_log l where l.run_id = current_setting('migace.run')::bigint;
    raise notice 'Views, functions, procedures and triggers: % created, % replaced, % dropped, % left alone.',
        v_counts.created, v_counts.replaced, v_counts.dropped, cardinality(p_script) - v_counts.created - v_counts.replaced;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
do $migace_in_schema$
begin
    execute replace($migace_body$create or replace function pg_temp.migace_finish() returns void language plpgsql as $migace$
declare
    v_run bigint := nullif(current_setting('migace.run'), '')::bigint;
    v_failed boolean := current_setting('migace.failed') <> '';
    v_gave_up boolean := current_setting('migace.gave_up') <> '';
    v_other_session boolean := current_setting('migace.other_session') <> '';
    v_refused boolean := current_setting('migace.refused') <> '';
    v_at text := nullif(current_setting('migace.failed_at'), '');
    v_executed integer := current_setting('migace.executed')::integer;
    v_outcome text;
    v_start integer := current_setting('migace.dry_start')::integer;
    v_left integer := current_setting('migace.dry_start')::integer + current_setting('migace.dry_finish')::integer;
    v_rest text;
begin
    if current_setting('migace.dry') = 'yes' and not v_failed and current_setting('migace.dry_taken') <> '0' then
        raise notice 'Would be taken away, not of schema/: %. This is as the database is now: a view that is made before the run is not in this list.', current_setting('migace.dry_taken');
    end if;
    if current_setting('migace.dry') = 'yes' and not v_failed then
        -- What a run would still do where no part would run: the views, functions, procedures and triggers that would
        -- change, and the fingerprint that it would store. Nothing is left only on a database that holds the fingerprint of this script.
        v_rest := case
            when current_setting('migace.dry_created')::integer + current_setting('migace.dry_replaced')::integer + current_setting('migace.dry_dropped')::integer > 0
                then 'no part would run. The views, functions, procedures and triggers above would change'
                    || case when exists (select 1 from @migace_schema@.mig_meta m where m.key = 'fingerprint' and m.value = substring(current_setting('migace.fingerprint') from 'fingerprint (\S+)')) then '' else ', and the fingerprint of this script would be stored' end
            when exists (select 1 from @migace_schema@.mig_meta m where m.key = 'fingerprint' and m.value = substring(current_setting('migace.fingerprint') from 'fingerprint (\S+)')) then 'nothing is left to run'
            else 'no part would run, and no view, function, procedure or trigger would change. A run would store the fingerprint of this script, which this database does not hold' end;
        raise notice 'Dry run: %. Nothing was changed.', case when v_left = 0 then v_rest else pg_temp.migace_count(v_left, 'part') || ' would run' end;
    end if;
    if v_run is null then
        return;
    end if;
    if current_setting('migace.taken_away') <> '' then
        raise notice 'Taken away, not of schema/: % (%). They do not come back; the log keeps what brings each back.',
            cardinality(string_to_array(current_setting('migace.taken_away'), ', ')),
            (select string_agg(taken, ', ' order by taken) from unnest(string_to_array(current_setting('migace.taken_away'), ', ')) as taken);
    end if;
    -- A run that gave up at a lock did not fail: nothing is wrong with the database, and the same run goes on later.
    -- Neither did a run whose statement reached another session or server than its own.
    v_outcome := case when v_gave_up then 'gave up at a lock' when v_other_session then 'another session' when v_refused then 'refused'
        when v_failed then 'failed' when v_executed = 0 then 'nothing to do' else 'done' end;
    update @migace_schema@.mig_run set ended_at = clock_timestamp(), outcome = v_outcome where id = v_run;
    perform pg_temp.migace_log('run ended', null, null, null, v_outcome);
    -- A run that was refused tried nothing and changed nothing: the meta table stays as the run before left it, so that
    -- the application that is installed starts as before, and every move that was allowed is allowed.
    if v_refused then
        raise notice 'Stopped. No part was run.';
        return;
    end if;
    insert into @migace_schema@.mig_meta (key, value) values ('run',
        case when v_gave_up then 'no lock' || coalesce(': ' || v_at, '') when v_other_session then 'no session' || coalesce(': ' || v_at, '')
            when v_failed then 'failed' || coalesce(': ' || v_at, '') else 'done' end)
    on conflict (key) do update set value = excluded.value;
    if v_gave_up then
        raise notice 'Stopped at a lock. Nothing is wrong with the database: start the same run again when the table is free.';
        return;
    end if;
    if v_other_session then
        raise notice 'Stopped: a statement did not reach the session of this run on the primary. Nothing is wrong with the database: start the same run again on the server itself.';
        return;
    end if;
    if v_failed then
        -- A run that was refused before its first part has no part that failed.
        raise notice '%', case when v_at is null then 'Stopped. No part was run.' else 'Stopped. Nothing after the failed part was run.' end;
        return;
    end if;
    insert into @migace_schema@.mig_meta (key, value) values ('fingerprint', substring(current_setting('migace.fingerprint') from 'fingerprint (\S+)'))
    on conflict (key) do update set value = excluded.value;
    delete from @migace_schema@.mig_meta where key in ('release', 'revision', 'built', 'migace', 'releases', 'migrated-at', 'migrated-by');
    -- The name of the product stays when a script has none: a name that is missing once does not make the database nameless.
    delete from @migace_schema@.mig_meta where key = 'name' and nullif(substring(current_setting('migace.fingerprint') from '-- @migace name ([^\n]*)'), '') is not null;
    insert into @migace_schema@.mig_meta (key, value) select 'name', nullif(substring(current_setting('migace.fingerprint') from '-- @migace name ([^\n]*)'), '') where nullif(substring(current_setting('migace.fingerprint') from '-- @migace name ([^\n]*)'), '') is not null;
    insert into @migace_schema@.mig_meta (key, value) select key, value from (values ('release', nullif(substring(current_setting('migace.fingerprint') from '-- @migace release ([^\n]*)'), '')), ('revision', nullif(substring(current_setting('migace.fingerprint') from '-- @migace revision ([^\n]*)'), '')), ('built', nullif(substring(current_setting('migace.fingerprint') from '-- @migace built ([^\n]*)'), '')),
        ('migace', nullif(substring(current_setting('migace.fingerprint') from '-- @migace migace ([^\n]*)'), '')), ('releases', nullif(substring(current_setting('migace.fingerprint') from '-- @migace releases ([^\n]*)'), '')),
        ('migrated-at', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), ('migrated-by', session_user::text)) as said (key, value) where value is not null;

    -- A database that had rolling upgrades keeps the state of its phases in step: it is finished at this script.
    -- So the project can switch them on again, and the phase start runs from where this script left the database.
    update @migace_schema@.mig_meta set value = 'finished ' || substring(current_setting('migace.fingerprint') from 'fingerprint (\S+)') where key = 'phase';
    if current_setting('migace.mode') = 'install' then
        update @migace_schema@.mig_meta set value = 'done' where key = 'install';
        raise notice 'Installed. Every snippet is recorded as included.';
    end if;
    if v_executed = 0 then
        raise notice 'Nothing to do.';
    else
        raise notice 'Done: % ran.', pg_temp.migace_count(v_executed, 'step');
    end if;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
select set_config('default_transaction_read_only', 'on', false) where current_setting('migace.dry') = 'yes' and coalesce(current_setting('migace.session_pid', true), '') = pg_backend_pid()::text and coalesce(current_setting('migace.lock_taken', true), '') = 'yes' and exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.granted and l.pid = pg_backend_pid()
        and l.classid = 1296648001 and l.objsubid = 1 and l.database = (select oid from pg_database where datname = current_database()))
;
-- @migace label="install, schema/101-generated.sql:3"
select pg_temp.migace_begin('@install', 'install', '101-generated.sql', 'v1:3ec98e8afa076b566f9cf093f5fb4174bb66ee40203ac87b08eb862bf9f7a561', 1, 7,
    'create sequence bookshop_seq start with 1 increment by 50',
    null::text[], null::text[], null::text[], null::text[],
    null, null::text[], null)
;
-- @migace label="install, schema/101-generated.sql:3"
select pg_temp.migace_step('@install', 'install', '101-generated.sql', 'v1:3ec98e8afa076b566f9cf093f5fb4174bb66ee40203ac87b08eb862bf9f7a561', 1, 7,
    'create sequence bookshop_seq start with 1 increment by 50',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="install, schema/101-generated.sql:5"
select pg_temp.migace_begin('@install', 'install', '101-generated.sql', 'v1:65416e529e94d9140e3c10a4ba6ed85daea7f7cd85f8eaa1aa1befe9e258c348', 2, 7,
    'create table customer (
  id            bigint        not null,
  name          varchar(100)  not null,
  email         varchar(255),
  created_at    timestamp     not null,
  loyalty_level varchar(10)   not null,
  primary key (id)
)',
    null::text[], null::text[], null::text[], null::text[],
    null, null::text[], null)
;
-- @migace label="install, schema/101-generated.sql:5"
select pg_temp.migace_step('@install', 'install', '101-generated.sql', 'v1:65416e529e94d9140e3c10a4ba6ed85daea7f7cd85f8eaa1aa1befe9e258c348', 2, 7,
    'create table customer (
  id            bigint        not null,
  name          varchar(100)  not null,
  email         varchar(255),
  created_at    timestamp     not null,
  loyalty_level varchar(10)   not null,
  primary key (id)
)',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="install, schema/101-generated.sql:14"
select pg_temp.migace_begin('@install', 'install', '101-generated.sql', 'v1:0f1ce1b37032e6d84c10fc2b5812fc0928f5efeefc015240b5f54f5c49152da7', 3, 7,
    'create table book (
  id          bigint        not null,
  title       varchar(200)  not null,
  author      varchar(200)  not null,
  price_cents integer       not null,
  stock       integer       not null,
  primary key (id),
  constraint ck_book_price check (price_cents >= 0)
)',
    null::text[], null::text[], null::text[], null::text[],
    null, null::text[], null)
;
-- @migace label="install, schema/101-generated.sql:14"
select pg_temp.migace_step('@install', 'install', '101-generated.sql', 'v1:0f1ce1b37032e6d84c10fc2b5812fc0928f5efeefc015240b5f54f5c49152da7', 3, 7,
    'create table book (
  id          bigint        not null,
  title       varchar(200)  not null,
  author      varchar(200)  not null,
  price_cents integer       not null,
  stock       integer       not null,
  primary key (id),
  constraint ck_book_price check (price_cents >= 0)
)',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="install, schema/101-generated.sql:24"
select pg_temp.migace_begin('@install', 'install', '101-generated.sql', 'v1:7da83c6df3b1d01fea1b8fb07481db121dbce0b0d3a54154dfd93c3dfc128af8', 4, 7,
    'create table order_status (
  id    bigint      not null,
  code  varchar(20) not null,
  label varchar(50) not null,
  primary key (id),
  constraint uq_order_status_code unique (code)
)',
    null::text[], null::text[], null::text[], null::text[],
    null, null::text[], null)
;
-- @migace label="install, schema/101-generated.sql:24"
select pg_temp.migace_step('@install', 'install', '101-generated.sql', 'v1:7da83c6df3b1d01fea1b8fb07481db121dbce0b0d3a54154dfd93c3dfc128af8', 4, 7,
    'create table order_status (
  id    bigint      not null,
  code  varchar(20) not null,
  label varchar(50) not null,
  primary key (id),
  constraint uq_order_status_code unique (code)
)',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="install, schema/101-generated.sql:32"
select pg_temp.migace_begin('@install', 'install', '101-generated.sql', 'v1:6fa1ea4a1dd32cd6e3dcf4529fb14156c41c2f3c5f79ee61c893fcfb648c5cb5', 5, 7,
    'create table orders (
  id          bigint        not null,
  customer_id bigint        not null references customer,
  status      varchar(20)   not null,
  created_at  timestamp     not null,
  total_cents bigint        not null,
  status_id   bigint        not null,
  ship_by     date,
  primary key (id),
  constraint fk_orders_status foreign key (status_id) references order_status
)',
    null::text[], null::text[], null::text[], null::text[],
    null, null::text[], null)
;
-- @migace label="install, schema/101-generated.sql:32"
select pg_temp.migace_step('@install', 'install', '101-generated.sql', 'v1:6fa1ea4a1dd32cd6e3dcf4529fb14156c41c2f3c5f79ee61c893fcfb648c5cb5', 5, 7,
    'create table orders (
  id          bigint        not null,
  customer_id bigint        not null references customer,
  status      varchar(20)   not null,
  created_at  timestamp     not null,
  total_cents bigint        not null,
  status_id   bigint        not null,
  ship_by     date,
  primary key (id),
  constraint fk_orders_status foreign key (status_id) references order_status
)',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="install, schema/101-generated.sql:44"
select pg_temp.migace_begin('@install', 'install', '101-generated.sql', 'v1:c6a712e9c926f2a965178a9b32c3bf2ba5dd62496129ca01b08b4dfc0404cfee', 6, 7,
    'create table order_item (
  id          bigint        not null,
  order_id    bigint        not null references orders,
  book_id     bigint        not null references book,
  quantity    integer       not null,
  price_cents integer       not null,
  primary key (id)
)',
    null::text[], null::text[], null::text[], null::text[],
    null, null::text[], null)
;
-- @migace label="install, schema/101-generated.sql:44"
select pg_temp.migace_step('@install', 'install', '101-generated.sql', 'v1:c6a712e9c926f2a965178a9b32c3bf2ba5dd62496129ca01b08b4dfc0404cfee', 6, 7,
    'create table order_item (
  id          bigint        not null,
  order_id    bigint        not null references orders,
  book_id     bigint        not null references book,
  quantity    integer       not null,
  price_cents integer       not null,
  primary key (id)
)',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="install, schema/101-generated.sql:53"
select pg_temp.migace_begin('@install', 'install', '101-generated.sql', 'v1:ce8aa344daf764ac3c0034e08019722e978febdbe03ec311240e08300981fd34', 7, 7,
    'create table review (
  id          bigint         not null,
  book_id     bigint         not null,
  customer_id bigint         not null,
  stars       integer        not null check (stars between 1 and 5),
  review_text varchar(2000),
  created_at  timestamp      not null,
  primary key (id),
  constraint fk_review_book foreign key (book_id) references book,
  constraint fk_review_customer foreign key (customer_id) references customer
)',
    null::text[], null::text[], null::text[], null::text[],
    null, null::text[], null)
;
-- @migace label="install, schema/101-generated.sql:53"
select pg_temp.migace_step('@install', 'install', '101-generated.sql', 'v1:ce8aa344daf764ac3c0034e08019722e978febdbe03ec311240e08300981fd34', 7, 7,
    'create table review (
  id          bigint         not null,
  book_id     bigint         not null,
  customer_id bigint         not null,
  stars       integer        not null check (stars between 1 and 5),
  review_text varchar(2000),
  created_at  timestamp      not null,
  primary key (id),
  constraint fk_review_book foreign key (book_id) references book,
  constraint fk_review_customer foreign key (customer_id) references customer
)',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="install, schema/102-indexes.sql:3"
select pg_temp.migace_begin('@install', 'install', '102-indexes.sql', 'v1:586d93cd1ce70ca9ee97ed75b603de0157a030b77b974dd7373571f2f95da48c', 1, 2,
    'create index ix_orders_customer on orders (customer_id)',
    null::text[], null::text[], null::text[], null::text[],
    null, null::text[], null)
;
-- @migace label="install, schema/102-indexes.sql:3"
select pg_temp.migace_step('@install', 'install', '102-indexes.sql', 'v1:586d93cd1ce70ca9ee97ed75b603de0157a030b77b974dd7373571f2f95da48c', 1, 2,
    'create index ix_orders_customer on orders (customer_id)',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="install, schema/102-indexes.sql:4"
select pg_temp.migace_begin('@install', 'install', '102-indexes.sql', 'v1:21fd67cf61890c5238869c510850097397693d270d642c0cd997f519632a2493', 2, 2,
    'create index ix_review_book on review (book_id)',
    null::text[], null::text[], null::text[], null::text[],
    null, null::text[], null)
;
-- @migace label="install, schema/102-indexes.sql:4"
select pg_temp.migace_step('@install', 'install', '102-indexes.sql', 'v1:21fd67cf61890c5238869c510850097397693d270d642c0cd997f519632a2493', 2, 2,
    'create index ix_review_book on review (book_id)',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="install, schema/103-search.sql:4"
select pg_temp.migace_begin('@install', 'install', '103-search.sql', 'v1:174ac24282c6740463381a328a1dd1048c6b9cfaaa39e9d080466bfa6bdcd6cc', 1, 1,
    'create index ix_book_title_lower on book (lower(title))',
    null::text[], null::text[], null::text[], null::text[],
    null, null::text[], null)
;
-- @migace label="install, schema/103-search.sql:4"
select pg_temp.migace_step('@install', 'install', '103-search.sql', 'v1:174ac24282c6740463381a328a1dd1048c6b9cfaaa39e9d080466bfa6bdcd6cc', 1, 1,
    'create index ix_book_title_lower on book (lower(title))',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="install, schema/130-reference-data.sql:1"
select pg_temp.migace_begin('@install', 'install', '130-reference-data.sql', 'v1:49e9b57c6897090f1b9e7fc480ed3fd9e000abcef3abb1ca2468c9669011b218', 1, 1,
    '-- Rows that a new database needs from the first day. The existing shops got them from the part add-statuses.
insert into order_status (id, code, label) values
  (1, ''OPEN'',      ''Open''),
  (2, ''PAID'',      ''Paid''),
  (3, ''SHIPPED'',   ''Shipped''),
  (4, ''CANCELLED'', ''Cancelled''),
  (5, ''UNKNOWN'',   ''Unknown'')',
    null::text[], null::text[], null::text[], null::text[],
    null, null::text[], null)
;
-- @migace label="install, schema/130-reference-data.sql:1"
select pg_temp.migace_step('@install', 'install', '130-reference-data.sql', 'v1:49e9b57c6897090f1b9e7fc480ed3fd9e000abcef3abb1ca2468c9669011b218', 1, 1,
    '-- Rows that a new database needs from the first day. The existing shops got them from the part add-statuses.
insert into order_status (id, code, label) values
  (1, ''OPEN'',      ''Open''),
  (2, ''PAID'',      ''Paid''),
  (3, ''SHIPPED'',   ''Shipped''),
  (4, ''CANCELLED'', ''Cancelled''),
  (5, ''UNKNOWN'',   ''Unknown'')',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- snippet 20260302-0900-customer-loyalty
--   Every customer gets a loyalty level
select pg_temp.migace_known('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', array['add-column', 'fill-existing', 'make-mandatory']::text[])
;
-- @migace label="20260302-0900-customer-loyalty, part add-column"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260302-0900-customer-loyalty, part add-column"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260302-0900-customer-loyalty, part add-column"
-- part add-column
--   Adds the column loyalty_level, empty.
--   Takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes, for a moment: without a default, or with a constant default, PostgreSQL changes only the catalog. A default that is computed for each row, such as `clock_timestamp()`, rewrites the whole table while the lock is held. After a failure the transaction is rolled back and the table is as before.
select pg_temp.migace_begin('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', 'add-column', 'v1:46ef9d6135ed41c4c238eb2a06c0cc0c6536bc5066fac6747273dfeacc803ede', 1, 1,
    'alter table customer add column loyalty_level varchar(10)',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Adds the column loyalty_level, empty.', 'Takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes, for a moment: without a default, or with a constant default, PostgreSQL changes only the catalog. A default that is computed for each row, such as `clock_timestamp()`, rewrites the whole table while the lock is held. After a failure the transaction is rolled back and the table is as before.']::text[], chr(10)))
;
-- @migace label="20260302-0900-customer-loyalty, part add-column"
select pg_temp.migace_step('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', 'add-column', 'v1:46ef9d6135ed41c4c238eb2a06c0cc0c6536bc5066fac6747273dfeacc803ede', 1, 1,
    'alter table customer add column loyalty_level varchar(10)',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260302-0900-customer-loyalty, part fill-existing"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260302-0900-customer-loyalty, part fill-existing"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260302-0900-customer-loyalty, part fill-existing"
-- part fill-existing
--   Gives every customer the level BRONZE.
--   Changes rows under a ROW EXCLUSIVE lock, which lets others read and write other rows, and locks each row it changes until its transaction commits. It reads the whole table unless an index finds the rows, and writes a new version of every changed row; with `batch` the rows change in portions, each committed on its own. After a failure the statement changed nothing, or with `batch` the portions before the failed one keep their new values.
select pg_temp.migace_begin('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', 'fill-existing', 'v1:1c27a3e76c95b432f00ab60011ab94f0cb1aaa69c14bac8f72ff5ae94ac975c3', 1, 1,
    'update customer set loyalty_level = ''BRONZE''',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Gives every customer the level BRONZE.', 'Changes rows under a ROW EXCLUSIVE lock, which lets others read and write other rows, and locks each row it changes until its transaction commits. It reads the whole table unless an index finds the rows, and writes a new version of every changed row; with `batch` the rows change in portions, each committed on its own. After a failure the statement changed nothing, or with `batch` the portions before the failed one keep their new values.']::text[], chr(10)))
;
-- @migace label="20260302-0900-customer-loyalty, part fill-existing"
select pg_temp.migace_step('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', 'fill-existing', 'v1:1c27a3e76c95b432f00ab60011ab94f0cb1aaa69c14bac8f72ff5ae94ac975c3', 1, 1,
    'update customer set loyalty_level = ''BRONZE''',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260302-0900-customer-loyalty, part make-mandatory"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260302-0900-customer-loyalty, part make-mandatory"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260302-0900-customer-loyalty, part make-mandatory"
-- part make-mandatory
--   Makes loyalty_level mandatory. Fails if a customer has no level; then fill the rows and run again.
--   Makes the column mandatory in four steps: three hold an ACCESS EXCLUSIVE lock on the table for a moment, and the step that reads every row holds only a SHARE UPDATE EXCLUSIVE lock, so the application keeps reading and writing. If a row has no value, the helper constraint `<table>_<column>_not_null` stays behind, not valid; fill the rows and run again. From PostgreSQL 18 a not-null constraint can itself be added as not valid, but this action uses the check constraint on every version.
select pg_temp.migace_begin('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', 'make-mandatory', 'v1:a57b154477dd9d09b8bc0ebc9976050b70e40df10041e64ec5acd570ccdaaf38', 1, 4,
    'alter table customer add constraint customer_loyalty_level_not_null check (loyalty_level is not null) not valid',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Makes loyalty_level mandatory. Fails if a customer has no level; then fill the rows and run again.', 'Makes the column mandatory in four steps: three hold an ACCESS EXCLUSIVE lock on the table for a moment, and the step that reads every row holds only a SHARE UPDATE EXCLUSIVE lock, so the application keeps reading and writing. If a row has no value, the helper constraint `<table>_<column>_not_null` stays behind, not valid; fill the rows and run again. From PostgreSQL 18 a not-null constraint can itself be added as not valid, but this action uses the check constraint on every version.']::text[], chr(10)), array['alter table customer drop constraint if exists customer_loyalty_level_not_null', null, null, null]::text[])
;
-- @migace label="20260302-0900-customer-loyalty, part make-mandatory"
select pg_temp.migace_step('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', 'make-mandatory', 'v1:a57b154477dd9d09b8bc0ebc9976050b70e40df10041e64ec5acd570ccdaaf38', 1, 4,
    'alter table customer add constraint customer_loyalty_level_not_null check (loyalty_level is not null) not valid',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260302-0900-customer-loyalty, part make-mandatory"
select pg_temp.migace_begin('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', 'make-mandatory', 'v1:a57b154477dd9d09b8bc0ebc9976050b70e40df10041e64ec5acd570ccdaaf38', 2, 4,
    'alter table customer validate constraint customer_loyalty_level_not_null',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Makes loyalty_level mandatory. Fails if a customer has no level; then fill the rows and run again.', 'Makes the column mandatory in four steps: three hold an ACCESS EXCLUSIVE lock on the table for a moment, and the step that reads every row holds only a SHARE UPDATE EXCLUSIVE lock, so the application keeps reading and writing. If a row has no value, the helper constraint `<table>_<column>_not_null` stays behind, not valid; fill the rows and run again. From PostgreSQL 18 a not-null constraint can itself be added as not valid, but this action uses the check constraint on every version.']::text[], chr(10)))
;
-- @migace label="20260302-0900-customer-loyalty, part make-mandatory"
select pg_temp.migace_step('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', 'make-mandatory', 'v1:a57b154477dd9d09b8bc0ebc9976050b70e40df10041e64ec5acd570ccdaaf38', 2, 4,
    'alter table customer validate constraint customer_loyalty_level_not_null',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260302-0900-customer-loyalty, part make-mandatory"
select pg_temp.migace_begin('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', 'make-mandatory', 'v1:a57b154477dd9d09b8bc0ebc9976050b70e40df10041e64ec5acd570ccdaaf38', 3, 4,
    'alter table customer alter column loyalty_level set not null',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Makes loyalty_level mandatory. Fails if a customer has no level; then fill the rows and run again.', 'Makes the column mandatory in four steps: three hold an ACCESS EXCLUSIVE lock on the table for a moment, and the step that reads every row holds only a SHARE UPDATE EXCLUSIVE lock, so the application keeps reading and writing. If a row has no value, the helper constraint `<table>_<column>_not_null` stays behind, not valid; fill the rows and run again. From PostgreSQL 18 a not-null constraint can itself be added as not valid, but this action uses the check constraint on every version.']::text[], chr(10)))
;
-- @migace label="20260302-0900-customer-loyalty, part make-mandatory"
select pg_temp.migace_step('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', 'make-mandatory', 'v1:a57b154477dd9d09b8bc0ebc9976050b70e40df10041e64ec5acd570ccdaaf38', 3, 4,
    'alter table customer alter column loyalty_level set not null',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260302-0900-customer-loyalty, part make-mandatory"
select pg_temp.migace_begin('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', 'make-mandatory', 'v1:a57b154477dd9d09b8bc0ebc9976050b70e40df10041e64ec5acd570ccdaaf38', 4, 4,
    'alter table customer drop constraint customer_loyalty_level_not_null',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Makes loyalty_level mandatory. Fails if a customer has no level; then fill the rows and run again.', 'Makes the column mandatory in four steps: three hold an ACCESS EXCLUSIVE lock on the table for a moment, and the step that reads every row holds only a SHARE UPDATE EXCLUSIVE lock, so the application keeps reading and writing. If a row has no value, the helper constraint `<table>_<column>_not_null` stays behind, not valid; fill the rows and run again. From PostgreSQL 18 a not-null constraint can itself be added as not valid, but this action uses the check constraint on every version.']::text[], chr(10)))
;
-- @migace label="20260302-0900-customer-loyalty, part make-mandatory"
select pg_temp.migace_step('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', 'make-mandatory', 'v1:a57b154477dd9d09b8bc0ebc9976050b70e40df10041e64ec5acd570ccdaaf38', 4, 4,
    'alter table customer drop constraint customer_loyalty_level_not_null',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
select pg_temp.migace_snippet('01JF2A6QW3ZK8M4T7R9B5X0C1D', '20260302-0900-customer-loyalty', array['add-column', 'fill-existing', 'make-mandatory']::text[], null)
;
-- snippet 20260309-1400-review-table
--   Customers can review books
select pg_temp.migace_known('01JF4C9S2M7H5K3P8V6N1Y0E4R', '20260309-1400-review-table', array['create-table', 'fk-book', 'fk-customer', 'index-book']::text[])
;
-- @migace label="20260309-1400-review-table, part create-table"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260309-1400-review-table, part create-table"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260309-1400-review-table, part create-table"
-- part create-table
--   Creates the empty table review.
--   Creates a new, empty table; no existing table is locked or read, except for a short lock on a table that a foreign key refers to. After a failure the transaction is rolled back and the table does not exist.
select pg_temp.migace_begin('01JF4C9S2M7H5K3P8V6N1Y0E4R', '20260309-1400-review-table', 'create-table', 'v1:fcd7c809cf3dbcb166fd96c3e71e858789a4c159f6f7c2d5c1e6be0dfc24a1f1', 1, 1,
    'create table review (
    id bigint not null,
    book_id bigint not null,
    customer_id bigint not null,
    stars integer not null check (stars between 1 and 5),
    review_text varchar(2000),
    created_at timestamp not null,
    primary key (id)
)',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Creates the empty table review.', 'Creates a new, empty table; no existing table is locked or read, except for a short lock on a table that a foreign key refers to. After a failure the transaction is rolled back and the table does not exist.']::text[], chr(10)))
;
-- @migace label="20260309-1400-review-table, part create-table"
select pg_temp.migace_step('01JF4C9S2M7H5K3P8V6N1Y0E4R', '20260309-1400-review-table', 'create-table', 'v1:fcd7c809cf3dbcb166fd96c3e71e858789a4c159f6f7c2d5c1e6be0dfc24a1f1', 1, 1,
    'create table review (
    id bigint not null,
    book_id bigint not null,
    customer_id bigint not null,
    stars integer not null check (stars between 1 and 5),
    review_text varchar(2000),
    created_at timestamp not null,
    primary key (id)
)',
    null::text[], null::text[],
    null, array['+review']::text[], null, null, null)
;
-- @migace label="20260309-1400-review-table, part fk-book"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260309-1400-review-table, part fk-book"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260309-1400-review-table, part fk-book"
-- part fk-book
--   Links every review to its book. The table review is new and has few rows, so the check is short.
--   A check or unique constraint takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes, and reads every row while it holds it; a unique constraint builds its index meanwhile. A foreign key takes a SHARE ROW EXCLUSIVE lock on both tables, which blocks writes, and reads every row of the table. After a failure the transaction is rolled back and nothing is left; the actions constraint-add-check and constraint-add-foreign-key check the rows without blocking writes.
select pg_temp.migace_begin('01JF4C9S2M7H5K3P8V6N1Y0E4R', '20260309-1400-review-table', 'fk-book', 'v1:426a7335bcdb53e691a14f3286e4d9967b19e18ce0db61ee2aa23065fe90b4cb', 1, 1,
    'alter table review add constraint fk_review_book foreign key (book_id) references book',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Links every review to its book. The table review is new and has few rows, so the check is short.', 'A check or unique constraint takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes, and reads every row while it holds it; a unique constraint builds its index meanwhile. A foreign key takes a SHARE ROW EXCLUSIVE lock on both tables, which blocks writes, and reads every row of the table. After a failure the transaction is rolled back and nothing is left; the actions constraint-add-check and constraint-add-foreign-key check the rows without blocking writes.']::text[], chr(10)))
;
-- @migace label="20260309-1400-review-table, part fk-book"
select pg_temp.migace_step('01JF4C9S2M7H5K3P8V6N1Y0E4R', '20260309-1400-review-table', 'fk-book', 'v1:426a7335bcdb53e691a14f3286e4d9967b19e18ce0db61ee2aa23065fe90b4cb', 1, 1,
    'alter table review add constraint fk_review_book foreign key (book_id) references book',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260309-1400-review-table, part fk-customer"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260309-1400-review-table, part fk-customer"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260309-1400-review-table, part fk-customer"
-- part fk-customer
--   Links every review to its customer. The table review is new and has few rows, so the check is short.
--   A check or unique constraint takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes, and reads every row while it holds it; a unique constraint builds its index meanwhile. A foreign key takes a SHARE ROW EXCLUSIVE lock on both tables, which blocks writes, and reads every row of the table. After a failure the transaction is rolled back and nothing is left; the actions constraint-add-check and constraint-add-foreign-key check the rows without blocking writes.
select pg_temp.migace_begin('01JF4C9S2M7H5K3P8V6N1Y0E4R', '20260309-1400-review-table', 'fk-customer', 'v1:1b3fe3a75f4fe3571e96f281094d7941e34a2ce72d354b1bd69164fb7c6d19db', 1, 1,
    'alter table review add constraint fk_review_customer foreign key (customer_id) references customer',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Links every review to its customer. The table review is new and has few rows, so the check is short.', 'A check or unique constraint takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes, and reads every row while it holds it; a unique constraint builds its index meanwhile. A foreign key takes a SHARE ROW EXCLUSIVE lock on both tables, which blocks writes, and reads every row of the table. After a failure the transaction is rolled back and nothing is left; the actions constraint-add-check and constraint-add-foreign-key check the rows without blocking writes.']::text[], chr(10)))
;
-- @migace label="20260309-1400-review-table, part fk-customer"
select pg_temp.migace_step('01JF4C9S2M7H5K3P8V6N1Y0E4R', '20260309-1400-review-table', 'fk-customer', 'v1:1b3fe3a75f4fe3571e96f281094d7941e34a2ce72d354b1bd69164fb7c6d19db', 1, 1,
    'alter table review add constraint fk_review_customer foreign key (customer_id) references customer',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260309-1400-review-table, part index-book"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260309-1400-review-table, part index-book"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260309-1400-review-table, part index-book"
-- part index-book
--   Builds the index of the reviews of a book.
--   Without `concurrently`, the index is built under a SHARE lock: the table can be read, but writes wait until the whole table is read and sorted. With `concurrently` writes go on; the table is read twice, and the statement runs outside a transaction. A failed concurrent build leaves an invalid index, which the next run drops before it tries again.
select pg_temp.migace_begin('01JF4C9S2M7H5K3P8V6N1Y0E4R', '20260309-1400-review-table', 'index-book', 'v1:3e42da17ec5e0197b6dff7e9afed933fbc8347797c6faa71f30bd98066a1f1c2', 1, 1,
    'create index ix_review_book on review (book_id)',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Builds the index of the reviews of a book.', 'Without `concurrently`, the index is built under a SHARE lock: the table can be read, but writes wait until the whole table is read and sorted. With `concurrently` writes go on; the table is read twice, and the statement runs outside a transaction. A failed concurrent build leaves an invalid index, which the next run drops before it tries again.']::text[], chr(10)))
;
-- @migace label="20260309-1400-review-table, part index-book"
select pg_temp.migace_step('01JF4C9S2M7H5K3P8V6N1Y0E4R', '20260309-1400-review-table', 'index-book', 'v1:3e42da17ec5e0197b6dff7e9afed933fbc8347797c6faa71f30bd98066a1f1c2', 1, 1,
    'create index ix_review_book on review (book_id)',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
select pg_temp.migace_snippet('01JF4C9S2M7H5K3P8V6N1Y0E4R', '20260309-1400-review-table', array['create-table', 'fk-book', 'fk-customer', 'index-book']::text[], null)
;
-- snippet 20260401-0830-orders-customer-index
--   The order list of a customer loads quickly
select pg_temp.migace_known('01JFM8W1Y3A5C7E9G1J3L5N7Q9', '20260401-0830-orders-customer-index', array['index']::text[])
;
-- @migace label="20260401-0830-orders-customer-index, part index"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260401-0830-orders-customer-index, part index"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260401-0830-orders-customer-index, part index"
-- part index
--   Builds the index of the orders of a customer while orders stays readable and writable.
--   Without `concurrently`, the index is built under a SHARE lock: the table can be read, but writes wait until the whole table is read and sorted. With `concurrently` writes go on; the table is read twice, and the statement runs outside a transaction. A failed concurrent build leaves an invalid index, which the next run drops before it tries again.
select pg_temp.migace_begin('01JFM8W1Y3A5C7E9G1J3L5N7Q9', '20260401-0830-orders-customer-index', 'index', 'v1:09382d5a6d84ee88ce142912f0783f6ddbefc650942de79ac8c3f9df919511c9', 1, 1,
    'create index concurrently ix_orders_customer on orders (customer_id)',
    null::text[], null::text[],
    null::text[], null::text[],
    'drop index if exists ix_orders_customer', null::text[], array_to_string(array['Builds the index of the orders of a customer while orders stays readable and writable.', 'Without `concurrently`, the index is built under a SHARE lock: the table can be read, but writes wait until the whole table is read and sorted. With `concurrently` writes go on; the table is read twice, and the statement runs outside a transaction. A failed concurrent build leaves an invalid index, which the next run drops before it tries again.']::text[], chr(10)), null, true) as migace_guard
\gset
\if :migace_guard
-- @migace label="20260401-0830-orders-customer-index, part index"
create index concurrently ix_orders_customer on orders (customer_id)
;
\endif
select pg_temp.migace_outside_end('01JFM8W1Y3A5C7E9G1J3L5N7Q9', '20260401-0830-orders-customer-index', 'index', 'v1:09382d5a6d84ee88ce142912f0783f6ddbefc650942de79ac8c3f9df919511c9', 1, 1,
    null::text[], null::text[])
;
select pg_temp.migace_snippet('01JFM8W1Y3A5C7E9G1J3L5N7Q9', '20260401-0830-orders-customer-index', array['index']::text[], null)
;
-- snippet 20260518-1000-order-status
--   The order status moves from free text into the table order_status
select pg_temp.migace_known('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', array['create-status-table', 'add-statuses', 'add-status-id', 'link-status', 'default-unknown', 'status-fk', 'status-mandatory']::text[])
;
-- @migace label="20260518-1000-order-status, part create-status-table"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260518-1000-order-status, part create-status-table"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260518-1000-order-status, part create-status-table"
-- part create-status-table
--   Creates the empty table order_status.
--   Creates a new, empty table; no existing table is locked or read, except for a short lock on a table that a foreign key refers to. After a failure the transaction is rolled back and the table does not exist.
select pg_temp.migace_begin('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'create-status-table', 'v1:06fe85072a15b7e15bdc4e92adbaa04735da4cc57f3392b69722242f3d18cc36', 1, 1,
    'create table order_status (
    id bigint not null,
    code varchar(20) not null,
    label varchar(50) not null,
    primary key (id),
    constraint uq_order_status_code unique (code)
)',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Creates the empty table order_status.', 'Creates a new, empty table; no existing table is locked or read, except for a short lock on a table that a foreign key refers to. After a failure the transaction is rolled back and the table does not exist.']::text[], chr(10)))
;
-- @migace label="20260518-1000-order-status, part create-status-table"
select pg_temp.migace_step('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'create-status-table', 'v1:06fe85072a15b7e15bdc4e92adbaa04735da4cc57f3392b69722242f3d18cc36', 1, 1,
    'create table order_status (
    id bigint not null,
    code varchar(20) not null,
    label varchar(50) not null,
    primary key (id),
    constraint uq_order_status_code unique (code)
)',
    null::text[], null::text[],
    null, array['+order_status']::text[], null, null, null)
;
-- @migace label="20260518-1000-order-status, part add-statuses"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260518-1000-order-status, part add-statuses"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260518-1000-order-status, part add-statuses"
-- part add-statuses
--   Inserts the five statuses into order_status.
select pg_temp.migace_begin('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'add-statuses', 'v1:e2211f2711807c75301dd39fdf617336ca5364591f7663afc0dd520c9c5fafc7', 1, 1,
    'insert into order_status (id, code, label) values
    (1, ''OPEN'', ''Open''),
    (2, ''PAID'', ''Paid''),
    (3, ''SHIPPED'', ''Shipped''),
    (4, ''CANCELLED'', ''Cancelled''),
    (5, ''UNKNOWN'', ''Unknown'')',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], 'Inserts the five statuses into order_status.')
;
-- @migace label="20260518-1000-order-status, part add-statuses"
select pg_temp.migace_step('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'add-statuses', 'v1:e2211f2711807c75301dd39fdf617336ca5364591f7663afc0dd520c9c5fafc7', 1, 1,
    'insert into order_status (id, code, label) values
    (1, ''OPEN'', ''Open''),
    (2, ''PAID'', ''Paid''),
    (3, ''SHIPPED'', ''Shipped''),
    (4, ''CANCELLED'', ''Cancelled''),
    (5, ''UNKNOWN'', ''Unknown'')',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260518-1000-order-status, part add-status-id"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260518-1000-order-status, part add-status-id"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260518-1000-order-status, part add-status-id"
-- part add-status-id
--   Adds the column status_id to orders, empty.
--   Takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes, for a moment: without a default, or with a constant default, PostgreSQL changes only the catalog. A default that is computed for each row, such as `clock_timestamp()`, rewrites the whole table while the lock is held. After a failure the transaction is rolled back and the table is as before.
select pg_temp.migace_begin('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'add-status-id', 'v1:cf0b54d570650f5262478046c444ab8169c494aba5c99159afa302534f919d9b', 1, 1,
    'alter table orders add column status_id bigint',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Adds the column status_id to orders, empty.', 'Takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes, for a moment: without a default, or with a constant default, PostgreSQL changes only the catalog. A default that is computed for each row, such as `clock_timestamp()`, rewrites the whole table while the lock is held. After a failure the transaction is rolled back and the table is as before.']::text[], chr(10)))
;
-- @migace label="20260518-1000-order-status, part add-status-id"
select pg_temp.migace_step('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'add-status-id', 'v1:cf0b54d570650f5262478046c444ab8169c494aba5c99159afa302534f919d9b', 1, 1,
    'alter table orders add column status_id bigint',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260518-1000-order-status, part link-status"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260518-1000-order-status, part link-status"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260518-1000-order-status, part link-status"
-- part link-status
--   Sets status_id from the old text status, 20000 orders at a time, each portion committed on its own. After a failure the next run continues with the orders that are left.
--   Changes rows under a ROW EXCLUSIVE lock, which lets others read and write other rows, and locks each row it changes until its transaction commits. It reads the whole table unless an index finds the rows, and writes a new version of every changed row; with `batch` the rows change in portions, each committed on its own. After a failure the statement changed nothing, or with `batch` the portions before the failed one keep their new values.
select pg_temp.migace_begin('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'link-status', 'v1:8586bf7e6c8cb8f0052b9fd0f5565c980d3571d468c6b1e9224ed49ff50cd9e8', 1, 1,
    'update orders o set status_id = (select s.id from order_status s where s.code = upper(trim(o.status))) where o.status_id is null',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Sets status_id from the old text status, 20000 orders at a time, each portion committed on its own. After a failure the next run continues with the orders that are left.', 'Changes rows under a ROW EXCLUSIVE lock, which lets others read and write other rows, and locks each row it changes until its transaction commits. It reads the whole table unless an index finds the rows, and writes a new version of every changed row; with `batch` the rows change in portions, each committed on its own. After a failure the statement changed nothing, or with `batch` the portions before the failed one keep their new values.']::text[], chr(10)))
;
-- @migace label="20260518-1000-order-status, part link-status"
call pg_temp.migace_batch('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'link-status', 'v1:8586bf7e6c8cb8f0052b9fd0f5565c980d3571d468c6b1e9224ed49ff50cd9e8', 1, 1,
    'update orders o set status_id = (select s.id from order_status s where s.code = upper(trim(o.status))) where o.status_id is null',
    'update orders o set status_id = (select s.id from order_status s where s.code = upper(trim(o.status))) where ', ' and (o.status_id is null)',
    'orders', 'id', 'o.id', 20000,
    null::text[], null::text[])
;
-- @migace label="20260518-1000-order-status, part default-unknown"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260518-1000-order-status, part default-unknown"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260518-1000-order-status, part default-unknown"
-- part default-unknown
--   Gives the orders whose status is not known the status UNKNOWN. Fails if more than 1000 orders would change; then look at the old statuses first.
--   Changes rows under a ROW EXCLUSIVE lock, which lets others read and write other rows, and locks each row it changes until its transaction commits. It reads the whole table unless an index finds the rows, and writes a new version of every changed row; with `batch` the rows change in portions, each committed on its own. After a failure the statement changed nothing, or with `batch` the portions before the failed one keep their new values.
select pg_temp.migace_begin('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'default-unknown', 'v1:17a5ddc83b5f4318bb8da3e363e83afbee6940222bee8b02fcaaf6149df60a56', 1, 1,
    'update orders set status_id = (select id from order_status where code = ''UNKNOWN'') where status_id is null',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Gives the orders whose status is not known the status UNKNOWN. Fails if more than 1000 orders would change; then look at the old statuses first.', 'Changes rows under a ROW EXCLUSIVE lock, which lets others read and write other rows, and locks each row it changes until its transaction commits. It reads the whole table unless an index finds the rows, and writes a new version of every changed row; with `batch` the rows change in portions, each committed on its own. After a failure the statement changed nothing, or with `batch` the portions before the failed one keep their new values.']::text[], chr(10)))
;
-- @migace label="20260518-1000-order-status, part default-unknown"
select pg_temp.migace_step('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'default-unknown', 'v1:17a5ddc83b5f4318bb8da3e363e83afbee6940222bee8b02fcaaf6149df60a56', 1, 1,
    'update orders set status_id = (select id from order_status where code = ''UNKNOWN'') where status_id is null',
    array['not exists (select 1 from orders where (orders.status_id is not null) is not true)']::text[], array['all: orders.status_id is not null']::text[],
    null, null::text[], 0, 1000, 'at-least 0, at-most 1000')
;
-- @migace label="20260518-1000-order-status, part status-fk"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260518-1000-order-status, part status-fk"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260518-1000-order-status, part status-fk"
-- part status-fk
--   Links every order to its status. Fails if an order points to no status.
--   Adds the foreign key as not valid under a SHARE ROW EXCLUSIVE lock on both tables, held for a moment, then reads every row under a SHARE UPDATE EXCLUSIVE lock, which lets the application read and write meanwhile. If a row points to nothing, the constraint stays behind, not valid, and checks new and changed rows; correct the rows and run again.
select pg_temp.migace_begin('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'status-fk', 'v1:5ba567981c8f0a05a8cf3c16eae712defd3d002db6206c2dfc5bef29c007682f', 1, 2,
    'do $migace$
begin
    if current_setting(''server_version_num'')::integer < 180000
            and exists (select 1 from pg_class c where c.oid = to_regclass(''orders'') and c.relkind = ''p'') then
        alter table orders add constraint fk_orders_status foreign key (status_id) references order_status;
    else
        alter table orders add constraint fk_orders_status foreign key (status_id) references order_status not valid;
    end if;
end
$migace$',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Links every order to its status. Fails if an order points to no status.', 'Adds the foreign key as not valid under a SHARE ROW EXCLUSIVE lock on both tables, held for a moment, then reads every row under a SHARE UPDATE EXCLUSIVE lock, which lets the application read and write meanwhile. If a row points to nothing, the constraint stays behind, not valid, and checks new and changed rows; correct the rows and run again.']::text[], chr(10)), array['alter table orders drop constraint if exists fk_orders_status', null]::text[])
;
-- @migace label="20260518-1000-order-status, part status-fk"
select pg_temp.migace_step('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'status-fk', 'v1:5ba567981c8f0a05a8cf3c16eae712defd3d002db6206c2dfc5bef29c007682f', 1, 2,
    'do $migace$
begin
    if current_setting(''server_version_num'')::integer < 180000
            and exists (select 1 from pg_class c where c.oid = to_regclass(''orders'') and c.relkind = ''p'') then
        alter table orders add constraint fk_orders_status foreign key (status_id) references order_status;
    else
        alter table orders add constraint fk_orders_status foreign key (status_id) references order_status not valid;
    end if;
end
$migace$',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260518-1000-order-status, part status-fk"
select pg_temp.migace_begin('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'status-fk', 'v1:5ba567981c8f0a05a8cf3c16eae712defd3d002db6206c2dfc5bef29c007682f', 2, 2,
    'alter table orders validate constraint fk_orders_status',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Links every order to its status. Fails if an order points to no status.', 'Adds the foreign key as not valid under a SHARE ROW EXCLUSIVE lock on both tables, held for a moment, then reads every row under a SHARE UPDATE EXCLUSIVE lock, which lets the application read and write meanwhile. If a row points to nothing, the constraint stays behind, not valid, and checks new and changed rows; correct the rows and run again.']::text[], chr(10)))
;
-- @migace label="20260518-1000-order-status, part status-fk"
select pg_temp.migace_step('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'status-fk', 'v1:5ba567981c8f0a05a8cf3c16eae712defd3d002db6206c2dfc5bef29c007682f', 2, 2,
    'alter table orders validate constraint fk_orders_status',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260518-1000-order-status, part status-mandatory"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260518-1000-order-status, part status-mandatory"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260518-1000-order-status, part status-mandatory"
-- part status-mandatory
--   Makes status_id mandatory.
--   Makes the column mandatory in four steps: three hold an ACCESS EXCLUSIVE lock on the table for a moment, and the step that reads every row holds only a SHARE UPDATE EXCLUSIVE lock, so the application keeps reading and writing. If a row has no value, the helper constraint `<table>_<column>_not_null` stays behind, not valid; fill the rows and run again. From PostgreSQL 18 a not-null constraint can itself be added as not valid, but this action uses the check constraint on every version.
select pg_temp.migace_begin('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'status-mandatory', 'v1:6d47f209123e8a25bf676e5e8369b15930f7d7b107f5bbfdfadf51fb0c317d0a', 1, 4,
    'alter table orders add constraint orders_status_id_not_null check (status_id is not null) not valid',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Makes status_id mandatory.', 'Makes the column mandatory in four steps: three hold an ACCESS EXCLUSIVE lock on the table for a moment, and the step that reads every row holds only a SHARE UPDATE EXCLUSIVE lock, so the application keeps reading and writing. If a row has no value, the helper constraint `<table>_<column>_not_null` stays behind, not valid; fill the rows and run again. From PostgreSQL 18 a not-null constraint can itself be added as not valid, but this action uses the check constraint on every version.']::text[], chr(10)), array['alter table orders drop constraint if exists orders_status_id_not_null', null, null, null]::text[])
;
-- @migace label="20260518-1000-order-status, part status-mandatory"
select pg_temp.migace_step('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'status-mandatory', 'v1:6d47f209123e8a25bf676e5e8369b15930f7d7b107f5bbfdfadf51fb0c317d0a', 1, 4,
    'alter table orders add constraint orders_status_id_not_null check (status_id is not null) not valid',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260518-1000-order-status, part status-mandatory"
select pg_temp.migace_begin('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'status-mandatory', 'v1:6d47f209123e8a25bf676e5e8369b15930f7d7b107f5bbfdfadf51fb0c317d0a', 2, 4,
    'alter table orders validate constraint orders_status_id_not_null',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Makes status_id mandatory.', 'Makes the column mandatory in four steps: three hold an ACCESS EXCLUSIVE lock on the table for a moment, and the step that reads every row holds only a SHARE UPDATE EXCLUSIVE lock, so the application keeps reading and writing. If a row has no value, the helper constraint `<table>_<column>_not_null` stays behind, not valid; fill the rows and run again. From PostgreSQL 18 a not-null constraint can itself be added as not valid, but this action uses the check constraint on every version.']::text[], chr(10)))
;
-- @migace label="20260518-1000-order-status, part status-mandatory"
select pg_temp.migace_step('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'status-mandatory', 'v1:6d47f209123e8a25bf676e5e8369b15930f7d7b107f5bbfdfadf51fb0c317d0a', 2, 4,
    'alter table orders validate constraint orders_status_id_not_null',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260518-1000-order-status, part status-mandatory"
select pg_temp.migace_begin('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'status-mandatory', 'v1:6d47f209123e8a25bf676e5e8369b15930f7d7b107f5bbfdfadf51fb0c317d0a', 3, 4,
    'alter table orders alter column status_id set not null',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Makes status_id mandatory.', 'Makes the column mandatory in four steps: three hold an ACCESS EXCLUSIVE lock on the table for a moment, and the step that reads every row holds only a SHARE UPDATE EXCLUSIVE lock, so the application keeps reading and writing. If a row has no value, the helper constraint `<table>_<column>_not_null` stays behind, not valid; fill the rows and run again. From PostgreSQL 18 a not-null constraint can itself be added as not valid, but this action uses the check constraint on every version.']::text[], chr(10)))
;
-- @migace label="20260518-1000-order-status, part status-mandatory"
select pg_temp.migace_step('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'status-mandatory', 'v1:6d47f209123e8a25bf676e5e8369b15930f7d7b107f5bbfdfadf51fb0c317d0a', 3, 4,
    'alter table orders alter column status_id set not null',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260518-1000-order-status, part status-mandatory"
select pg_temp.migace_begin('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'status-mandatory', 'v1:6d47f209123e8a25bf676e5e8369b15930f7d7b107f5bbfdfadf51fb0c317d0a', 4, 4,
    'alter table orders drop constraint orders_status_id_not_null',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Makes status_id mandatory.', 'Makes the column mandatory in four steps: three hold an ACCESS EXCLUSIVE lock on the table for a moment, and the step that reads every row holds only a SHARE UPDATE EXCLUSIVE lock, so the application keeps reading and writing. If a row has no value, the helper constraint `<table>_<column>_not_null` stays behind, not valid; fill the rows and run again. From PostgreSQL 18 a not-null constraint can itself be added as not valid, but this action uses the check constraint on every version.']::text[], chr(10)))
;
-- @migace label="20260518-1000-order-status, part status-mandatory"
select pg_temp.migace_step('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', 'status-mandatory', 'v1:6d47f209123e8a25bf676e5e8369b15930f7d7b107f5bbfdfadf51fb0c317d0a', 4, 4,
    'alter table orders drop constraint orders_status_id_not_null',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
select pg_temp.migace_snippet('01JG1D5R8Y3B6F9J2L4N7Q0T3W', '20260518-1000-order-status', array['create-status-table', 'add-statuses', 'add-status-id', 'link-status', 'default-unknown', 'status-fk', 'status-mandatory']::text[], null)
;
-- snippet 20260525-1100-orders-ship-by
--   Every order gets a ship-by date, three days after its creation
select pg_temp.migace_known('01JG2K8T5W1Z4C7F0H3M6P9S2V', '20260525-1100-orders-ship-by', array['add-column', 'fill-ship-by']::text[])
;
-- @migace label="20260525-1100-orders-ship-by, part add-column"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260525-1100-orders-ship-by, part add-column"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260525-1100-orders-ship-by, part add-column"
-- part add-column
--   Adds the column ship_by to orders, empty.
--   Takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes, for a moment: without a default, or with a constant default, PostgreSQL changes only the catalog. A default that is computed for each row, such as `clock_timestamp()`, rewrites the whole table while the lock is held. After a failure the transaction is rolled back and the table is as before.
select pg_temp.migace_begin('01JG2K8T5W1Z4C7F0H3M6P9S2V', '20260525-1100-orders-ship-by', 'add-column', 'v1:a2ec6b440775e1a479b8abea2917334b27d88602f6a4f2c3af4963e2a01c03ec', 1, 1,
    'alter table orders add column ship_by date',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Adds the column ship_by to orders, empty.', 'Takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes, for a moment: without a default, or with a constant default, PostgreSQL changes only the catalog. A default that is computed for each row, such as `clock_timestamp()`, rewrites the whole table while the lock is held. After a failure the transaction is rolled back and the table is as before.']::text[], chr(10)))
;
-- @migace label="20260525-1100-orders-ship-by, part add-column"
select pg_temp.migace_step('01JG2K8T5W1Z4C7F0H3M6P9S2V', '20260525-1100-orders-ship-by', 'add-column', 'v1:a2ec6b440775e1a479b8abea2917334b27d88602f6a4f2c3af4963e2a01c03ec', 1, 1,
    'alter table orders add column ship_by date',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260525-1100-orders-ship-by, part fill-ship-by"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260525-1100-orders-ship-by, part fill-ship-by"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260525-1100-orders-ship-by, part fill-ship-by"
-- part fill-ship-by
--   Sets ship_by to three days after the order was created, 20000 orders at a time, each portion committed on its own. After a failure the next run continues with the orders that are left.
--   Changes rows under a ROW EXCLUSIVE lock, which lets others read and write other rows, and locks each row it changes until its transaction commits. It reads the whole table unless an index finds the rows, and writes a new version of every changed row; with `batch` the rows change in portions, each committed on its own. After a failure the statement changed nothing, or with `batch` the portions before the failed one keep their new values.
select pg_temp.migace_begin('01JG2K8T5W1Z4C7F0H3M6P9S2V', '20260525-1100-orders-ship-by', 'fill-ship-by', 'v1:2927b2a35c2338d449df4b3190e7d49b315504e9101ce39f35238ac1f677e3b7', 1, 1,
    'update orders set ship_by = cast(created_at as date) + make_interval(days => 3) where ship_by is null',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Sets ship_by to three days after the order was created, 20000 orders at a time, each portion committed on its own. After a failure the next run continues with the orders that are left.', 'Changes rows under a ROW EXCLUSIVE lock, which lets others read and write other rows, and locks each row it changes until its transaction commits. It reads the whole table unless an index finds the rows, and writes a new version of every changed row; with `batch` the rows change in portions, each committed on its own. After a failure the statement changed nothing, or with `batch` the portions before the failed one keep their new values.']::text[], chr(10)))
;
-- @migace label="20260525-1100-orders-ship-by, part fill-ship-by"
call pg_temp.migace_batch('01JG2K8T5W1Z4C7F0H3M6P9S2V', '20260525-1100-orders-ship-by', 'fill-ship-by', 'v1:2927b2a35c2338d449df4b3190e7d49b315504e9101ce39f35238ac1f677e3b7', 1, 1,
    'update orders set ship_by = cast(created_at as date) + make_interval(days => 3) where ship_by is null',
    'update orders set ship_by = cast(created_at as date) + make_interval(days => 3) where ', ' and (ship_by is null)',
    'orders', 'id', 'orders.id', 20000,
    array['not exists (select 1 from orders where (orders.ship_by is not null) is not true)']::text[], array['all: orders.ship_by is not null']::text[])
;
select pg_temp.migace_snippet('01JG2K8T5W1Z4C7F0H3M6P9S2V', '20260525-1100-orders-ship-by', array['add-column', 'fill-ship-by']::text[], null)
;
-- snippet 20260601-0900-book-price-check
--   Book prices can no longer be negative
select pg_temp.migace_known('01JG3A1D4G7K0N3R6U9X2B5E8H', '20260601-0900-book-price-check', array['price-not-negative']::text[])
;
-- @migace label="20260601-0900-book-price-check, part price-not-negative"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260601-0900-book-price-check, part price-not-negative"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260601-0900-book-price-check, part price-not-negative"
-- part price-not-negative
--   Refuses negative prices from now on. Fails, naming the books, if a price is negative already.
--   Adds the constraint as not valid under an ACCESS EXCLUSIVE lock held for a moment, then reads every row under a SHARE UPDATE EXCLUSIVE lock, which lets the application read and write meanwhile. If a row breaks the rule, the constraint stays behind, not valid, and checks new and changed rows; correct the rows and run again.
select pg_temp.migace_begin('01JG3A1D4G7K0N3R6U9X2B5E8H', '20260601-0900-book-price-check', 'price-not-negative', 'v1:472f264847473f421c772964df6ecac4b74b09a27dcfdefeb57513a2274b8d63', 1, 2,
    'alter table book add constraint ck_book_price check (price_cents >= 0) not valid',
    null::text[], null::text[],
    array['not exists (select 1 from book where (book.price_cents < 0))']::text[], array['none: book.price_cents < 0']::text[],
    null, null::text[], array_to_string(array['Refuses negative prices from now on. Fails, naming the books, if a price is negative already.', 'Adds the constraint as not valid under an ACCESS EXCLUSIVE lock held for a moment, then reads every row under a SHARE UPDATE EXCLUSIVE lock, which lets the application read and write meanwhile. If a row breaks the rule, the constraint stays behind, not valid, and checks new and changed rows; correct the rows and run again.']::text[], chr(10)), array['alter table book drop constraint if exists ck_book_price', null]::text[])
;
-- @migace label="20260601-0900-book-price-check, part price-not-negative"
select pg_temp.migace_step('01JG3A1D4G7K0N3R6U9X2B5E8H', '20260601-0900-book-price-check', 'price-not-negative', 'v1:472f264847473f421c772964df6ecac4b74b09a27dcfdefeb57513a2274b8d63', 1, 2,
    'alter table book add constraint ck_book_price check (price_cents >= 0) not valid',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260601-0900-book-price-check, part price-not-negative"
select pg_temp.migace_begin('01JG3A1D4G7K0N3R6U9X2B5E8H', '20260601-0900-book-price-check', 'price-not-negative', 'v1:472f264847473f421c772964df6ecac4b74b09a27dcfdefeb57513a2274b8d63', 2, 2,
    'alter table book validate constraint ck_book_price',
    null::text[], null::text[],
    array['not exists (select 1 from book where (book.price_cents < 0))']::text[], array['none: book.price_cents < 0']::text[],
    null, null::text[], array_to_string(array['Refuses negative prices from now on. Fails, naming the books, if a price is negative already.', 'Adds the constraint as not valid under an ACCESS EXCLUSIVE lock held for a moment, then reads every row under a SHARE UPDATE EXCLUSIVE lock, which lets the application read and write meanwhile. If a row breaks the rule, the constraint stays behind, not valid, and checks new and changed rows; correct the rows and run again.']::text[], chr(10)))
;
-- @migace label="20260601-0900-book-price-check, part price-not-negative"
select pg_temp.migace_step('01JG3A1D4G7K0N3R6U9X2B5E8H', '20260601-0900-book-price-check', 'price-not-negative', 'v1:472f264847473f421c772964df6ecac4b74b09a27dcfdefeb57513a2274b8d63', 2, 2,
    'alter table book validate constraint ck_book_price',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
select pg_temp.migace_snippet('01JG3A1D4G7K0N3R6U9X2B5E8H', '20260601-0900-book-price-check', array['price-not-negative']::text[], null)
;
-- snippet 20260608-1500-book-title-search
--   Find a book by its title, whatever the case of its letters
select pg_temp.migace_known('01JG3N7V4C8Q1S6W9Y2A5E0H3K', '20260608-1500-book-title-search', array['title-lower-index']::text[])
;
-- @migace label="20260608-1500-book-title-search, part title-lower-index"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260608-1500-book-title-search, part title-lower-index"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260608-1500-book-title-search, part title-lower-index"
-- part title-lower-index
--   Builds an index on the lower-case title of book. Blocks writes to book while it is built.
select pg_temp.migace_begin('01JG3N7V4C8Q1S6W9Y2A5E0H3K', '20260608-1500-book-title-search', 'title-lower-index', 'v1:bbf78688dda3995462839f0c421e9e063f327c514fec32c5fa4a9af4e89b4207', 1, 1,
    'create index ix_book_title_lower on book (lower(title))',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], 'Builds an index on the lower-case title of book. Blocks writes to book while it is built.')
;
-- @migace label="20260608-1500-book-title-search, part title-lower-index"
select pg_temp.migace_step('01JG3N7V4C8Q1S6W9Y2A5E0H3K', '20260608-1500-book-title-search', 'title-lower-index', 'v1:bbf78688dda3995462839f0c421e9e063f327c514fec32c5fa4a9af4e89b4207', 1, 1,
    'create index ix_book_title_lower on book (lower(title))',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
select pg_temp.migace_snippet('01JG3N7V4C8Q1S6W9Y2A5E0H3K', '20260608-1500-book-title-search', array['title-lower-index']::text[], null)
;
-- snippet 20260615-0900-order-total-bigint
--   The order total gets a bigger number type
select pg_temp.migace_known('01JG5R2T8V3X6Z9B1D4F7H0K2M', '20260615-0900-order-total-bigint', array['widen-total']::text[])
;
-- @migace label="20260615-0900-order-total-bigint, part widen-total"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260615-0900-order-total-bigint, part widen-total"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260615-0900-order-total-bigint, part widen-total"
-- part widen-total
--   Changes total_cents of orders to bigint. The view v_order_totals is dropped before and created again after.
--   Takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes. A new or dropped default and `drop not null` change only the catalog and hold it for a moment; `set not null` reads every row while it holds it, and a new type rewrites the table and its indexes unless the old values fit as they are, such as a longer `varchar`. After a failure the transaction is rolled back and the column is as before.
select pg_temp.migace_begin('01JG5R2T8V3X6Z9B1D4F7H0K2M', '20260615-0900-order-total-bigint', 'widen-total', 'v1:4650afd17cd9490add7b0ea5ea8c8c5b5ce14dec3e2e53e67191f581fdaa262d', 1, 1,
    'alter table orders alter column total_cents type bigint',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Changes total_cents of orders to bigint. The view v_order_totals is dropped before and created again after.', 'Takes an ACCESS EXCLUSIVE lock on the table, which blocks reads and writes. A new or dropped default and `drop not null` change only the catalog and hold it for a moment; `set not null` reads every row while it holds it, and a new type rewrites the table and its indexes unless the old values fit as they are, such as a longer `varchar`. After a failure the transaction is rolled back and the column is as before.']::text[], chr(10)))
;
-- @migace label="20260615-0900-order-total-bigint, part widen-total"
select pg_temp.migace_step('01JG5R2T8V3X6Z9B1D4F7H0K2M', '20260615-0900-order-total-bigint', 'widen-total', 'v1:4650afd17cd9490add7b0ea5ea8c8c5b5ce14dec3e2e53e67191f581fdaa262d', 1, 1,
    'alter table orders alter column total_cents type bigint',
    null::text[], null::text[],
    null, array['orders.total_cents']::text[], null, null, null)
;
select pg_temp.migace_snippet('01JG5R2T8V3X6Z9B1D4F7H0K2M', '20260615-0900-order-total-bigint', array['widen-total']::text[], null)
;
-- snippet 20260622-0900-repair-order-status
--   Orders wrongly set to UNKNOWN by release 1.2.0 get their real status
select pg_temp.migace_known('01JG8T3B6X9D2F5H7K1M4Q0W8Z', '20260622-0900-repair-order-status', array['relink']::text[])
;
-- @migace label="20260622-0900-repair-order-status, part relink"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260622-0900-repair-order-status, part relink"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260622-0900-repair-order-status, part relink"
-- part relink
--   Corrects the orders that release 1.2.0 set to UNKNOWN although their old status is known. Runs only where link-status ran.
--   Changes rows under a ROW EXCLUSIVE lock, which lets others read and write other rows, and locks each row it changes until its transaction commits. It reads the whole table unless an index finds the rows, and writes a new version of every changed row; with `batch` the rows change in portions, each committed on its own. After a failure the statement changed nothing, or with `batch` the portions before the failed one keep their new values.
select pg_temp.migace_begin('01JG8T3B6X9D2F5H7K1M4Q0W8Z', '20260622-0900-repair-order-status', 'relink', 'v1:7d3bbcfc038262e6a766eabdf67b5b8b320500358002a1caca9dcbeb91f847cd', 1, 1,
    'update orders o set status_id = (select s.id from order_status s where s.code = upper(trim(o.status))) where o.status_id = (select id from order_status where code = ''UNKNOWN'') and exists (select 1 from order_status s where s.code = upper(trim(o.status)))',
    array['pg_temp.migace_ran(''01JG1D5R8Y3B6F9J2L4N7Q0T3W'', array[''link-status''])']::text[], array['ran order-status.link-status']::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Corrects the orders that release 1.2.0 set to UNKNOWN although their old status is known. Runs only where link-status ran.', 'Changes rows under a ROW EXCLUSIVE lock, which lets others read and write other rows, and locks each row it changes until its transaction commits. It reads the whole table unless an index finds the rows, and writes a new version of every changed row; with `batch` the rows change in portions, each committed on its own. After a failure the statement changed nothing, or with `batch` the portions before the failed one keep their new values.']::text[], chr(10)))
;
-- @migace label="20260622-0900-repair-order-status, part relink"
select pg_temp.migace_step('01JG8T3B6X9D2F5H7K1M4Q0W8Z', '20260622-0900-repair-order-status', 'relink', 'v1:7d3bbcfc038262e6a766eabdf67b5b8b320500358002a1caca9dcbeb91f847cd', 1, 1,
    'update orders o set status_id = (select s.id from order_status s where s.code = upper(trim(o.status))) where o.status_id = (select id from order_status where code = ''UNKNOWN'') and exists (select 1 from order_status s where s.code = upper(trim(o.status)))',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
select pg_temp.migace_snippet('01JG8T3B6X9D2F5H7K1M4Q0W8Z', '20260622-0900-repair-order-status', array['relink']::text[], null)
;
-- snippet 20260907-1000-customer-email
--   The e-mail column is renamed from mail to email
select pg_temp.migace_known('01JH5P2R4T6V8X0Z2B4D6F8H0K', '20260907-1000-customer-email', array['rename-mail']::text[])
;
-- @migace label="20260907-1000-customer-email, part rename-mail"
select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text as migace_guard
\gset
\if :migace_guard
-- @migace label="20260907-1000-customer-email, part rename-mail"
do $migace$
declare
    v_left text := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
begin
    -- refusal: another session
    raise exception '%', 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.' || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
end
$migace$
;
\endif
-- @migace label="20260907-1000-customer-email, part rename-mail"
-- part rename-mail
--   Renames the column mail of customer to email.
--   Changes only the catalog, under an ACCESS EXCLUSIVE lock on the table that is held for a moment. An application version that still uses the old name fails from then on, unless the rename runs with the phases start and finish. After a failure nothing is changed.
select pg_temp.migace_begin('01JH5P2R4T6V8X0Z2B4D6F8H0K', '20260907-1000-customer-email', 'rename-mail', 'v1:f59d0d0b409b4c21d801a4a8abdfcd3753f973bccaa25c7ac551d5726bf9a024', 1, 2,
    'alter table customer rename column mail to email',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Renames the column mail of customer to email.', 'Changes only the catalog, under an ACCESS EXCLUSIVE lock on the table that is held for a moment. An application version that still uses the old name fails from then on, unless the rename runs with the phases start and finish. After a failure nothing is changed.']::text[], chr(10)), array['do $migace$
begin
    if exists (select 1 from pg_attribute a where a.attrelid = ''customer''::regclass and a.attname = ''email'' and a.attnum > 0 and not a.attisdropped)
            and not exists (select 1 from pg_attribute a where a.attrelid = ''customer''::regclass and a.attname = ''mail'' and a.attnum > 0 and not a.attisdropped) then
        alter table customer rename column email to mail;
    end if;
end
$migace$', null]::text[])
;
-- @migace label="20260907-1000-customer-email, part rename-mail"
select pg_temp.migace_step('01JH5P2R4T6V8X0Z2B4D6F8H0K', '20260907-1000-customer-email', 'rename-mail', 'v1:f59d0d0b409b4c21d801a4a8abdfcd3753f973bccaa25c7ac551d5726bf9a024', 1, 2,
    'alter table customer rename column mail to email',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
-- @migace label="20260907-1000-customer-email, part rename-mail"
select pg_temp.migace_begin('01JH5P2R4T6V8X0Z2B4D6F8H0K', '20260907-1000-customer-email', 'rename-mail', 'v1:f59d0d0b409b4c21d801a4a8abdfcd3753f973bccaa25c7ac551d5726bf9a024', 2, 2,
    'do $migace$
declare
    v_old record;
    v_described text;
    v_each record;
    v_table regclass := ''customer''::regclass;
    v_same name;
    v_wanted jsonb := ''{}'';
begin
    select a.attnum as number, format_type(a.atttypid, a.atttypmod) as type, a.attidentity <> '''' as identity into v_old
    from pg_attribute a where a.attrelid = ''customer''::regclass and a.attname = ''email'' and a.attnum > 0 and not a.attisdropped;
    execute ''create type pg_temp.migace_described as (described varchar(255))'';
    select format_type(a.atttypid, a.atttypmod) into v_described from pg_attribute a where a.attrelid = ''pg_temp.migace_described''::regclass and a.attname = ''described'';
    drop type pg_temp.migace_described;
    if v_described <> v_old.type then
        raise exception ''column-rename customer.mail to email: "new-column" gives the column the type %, and mail has the type %. A rename copies the values as they are. Give the new column the type of the old one, and change the type in a part of its own.'', v_described, v_old.type;
    end if;
    -- What the column has under another name, the same but for the name, gets the name that the description wants. Nothing is built again for a name.
    -- What the column has and the description does not name goes.
    for v_each in select c.conname from pg_constraint c where c.conrelid = ''customer''::regclass and c.contype in (''u'', ''c'') and v_old.number = any(c.conkey)
            and c.conname <> all(array[]::name[]) order by c.conname loop
        execute format(''alter table %s drop constraint %I'', ''customer''::regclass, v_each.conname);
    end loop;
    for v_each in select i.indexrelid::regclass as index from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = ''customer''::regclass and not i.indisprimary
            and (v_old.number = any(i.indkey) or (coalesce(i.indexprs::text, '''') || coalesce(i.indpred::text, '''')) like ''%:varattno '' || v_old.number || '' %'')
            and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)
            and c.relname <> all(array[]::name[]) order by c.relname loop
        execute format(''drop index %s'', v_each.index);
    end loop;
    -- What the description names and the column lacks is made.
    -- A column of the primary key and an identity column are mandatory whatever is said of them.
    if not v_old.identity and not exists (select 1 from pg_constraint c where c.conrelid = ''customer''::regclass and c.contype = ''p'' and v_old.number = any(c.conkey)) then
        alter table customer alter column email drop not null;
    end if;
end
$migace$',
    null::text[], null::text[],
    null::text[], null::text[],
    null, null::text[], array_to_string(array['Renames the column mail of customer to email.', 'Changes only the catalog, under an ACCESS EXCLUSIVE lock on the table that is held for a moment. An application version that still uses the old name fails from then on, unless the rename runs with the phases start and finish. After a failure nothing is changed.']::text[], chr(10)))
;
-- @migace label="20260907-1000-customer-email, part rename-mail"
select pg_temp.migace_step('01JH5P2R4T6V8X0Z2B4D6F8H0K', '20260907-1000-customer-email', 'rename-mail', 'v1:f59d0d0b409b4c21d801a4a8abdfcd3753f973bccaa25c7ac551d5726bf9a024', 2, 2,
    'do $migace$
declare
    v_old record;
    v_described text;
    v_each record;
    v_table regclass := ''customer''::regclass;
    v_same name;
    v_wanted jsonb := ''{}'';
begin
    select a.attnum as number, format_type(a.atttypid, a.atttypmod) as type, a.attidentity <> '''' as identity into v_old
    from pg_attribute a where a.attrelid = ''customer''::regclass and a.attname = ''email'' and a.attnum > 0 and not a.attisdropped;
    execute ''create type pg_temp.migace_described as (described varchar(255))'';
    select format_type(a.atttypid, a.atttypmod) into v_described from pg_attribute a where a.attrelid = ''pg_temp.migace_described''::regclass and a.attname = ''described'';
    drop type pg_temp.migace_described;
    if v_described <> v_old.type then
        raise exception ''column-rename customer.mail to email: "new-column" gives the column the type %, and mail has the type %. A rename copies the values as they are. Give the new column the type of the old one, and change the type in a part of its own.'', v_described, v_old.type;
    end if;
    -- What the column has under another name, the same but for the name, gets the name that the description wants. Nothing is built again for a name.
    -- What the column has and the description does not name goes.
    for v_each in select c.conname from pg_constraint c where c.conrelid = ''customer''::regclass and c.contype in (''u'', ''c'') and v_old.number = any(c.conkey)
            and c.conname <> all(array[]::name[]) order by c.conname loop
        execute format(''alter table %s drop constraint %I'', ''customer''::regclass, v_each.conname);
    end loop;
    for v_each in select i.indexrelid::regclass as index from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = ''customer''::regclass and not i.indisprimary
            and (v_old.number = any(i.indkey) or (coalesce(i.indexprs::text, '''') || coalesce(i.indpred::text, '''')) like ''%:varattno '' || v_old.number || '' %'')
            and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)
            and c.relname <> all(array[]::name[]) order by c.relname loop
        execute format(''drop index %s'', v_each.index);
    end loop;
    -- What the description names and the column lacks is made.
    -- A column of the primary key and an identity column are mandatory whatever is said of them.
    if not v_old.identity and not exists (select 1 from pg_constraint c where c.conrelid = ''customer''::regclass and c.contype = ''p'' and v_old.number = any(c.conkey)) then
        alter table customer alter column email drop not null;
    end if;
end
$migace$',
    null::text[], null::text[],
    null, null::text[], null, null, null)
;
select pg_temp.migace_snippet('01JH5P2R4T6V8X0Z2B4D6F8H0K', '20260907-1000-customer-email', array['rename-mail']::text[], null)
;
-- @migace label="view v_order_totals"
select pg_temp.migace_object('view', 'v_order_totals', 'v_order_totals', null, 'v1:b96e7210e9ae9f220392021897630ec9185c449642d8010f8c6e32815d2dca72',
    'create view v_order_totals as
  select o.customer_id,
         count(*)           as orders,
         sum(o.total_cents) as total_cents,
         max(o.created_at)  as last_order_at
  from orders o
  group by o.customer_id',
    null,
    null::text[])
;
-- @migace label="view v_top_customers"
select pg_temp.migace_object('view', 'v_top_customers', 'v_top_customers', null, 'v1:8a4e47c59bcac1ce127cdc09f0dcd2fe370781c30778cd650a5e39f68b7b96a1',
    '-- Built on v_order_totals: a change of that view replaces this one in the same transaction.
create view v_top_customers as
  select t.customer_id, c.name, t.total_cents
  from v_order_totals t
  join customer c on c.id = t.customer_id
  where t.total_cents >= 100000',
    null,
    array['comment on view v_top_customers is ''Customers whose orders add up to 1000 or more''']::text[])
;
-- @migace label="function refresh_order_total()"
select pg_temp.migace_object('function', 'refresh_order_total', 'refresh_order_total()', null, 'v1:fbcf82e4d32c5a31a6cded90742d6d9704c39be9ce778030c8def439ca969434',
    '-- The function of the releases up to 1.2.1. It multiplies as integers, and an order of expensive books overflowed.
-- No trigger runs it any more. An existing function is not changed where older versions of the application may still
-- run, and not dropped while a baseline has it: it goes when the baseline of the project has moved past these releases.
create function refresh_order_total() returns trigger
language plpgsql as $$
begin
  update orders o
  set total_cents = (select coalesce(sum(i.quantity * i.price_cents), 0)
                     from order_item i
                     where i.order_id = o.id)
  where o.id = coalesce(new.order_id, old.order_id);
  return null;
end $$',
    '-- The function of the releases up to 1.2.1. It multiplies as integers, and an order of expensive books overflowed.
-- No trigger runs it any more. An existing function is not changed where older versions of the application may still
-- run, and not dropped while a baseline has it: it goes when the baseline of the project has moved past these releases.
create or replace function refresh_order_total() returns trigger
language plpgsql as $$
begin
  update orders o
  set total_cents = (select coalesce(sum(i.quantity * i.price_cents), 0)
                     from order_item i
                     where i.order_id = o.id)
  where o.id = coalesce(new.order_id, old.order_id);
  return null;
end $$',
    null::text[])
;
-- @migace label="function sum_order_total()"
select pg_temp.migace_object('function', 'sum_order_total', 'sum_order_total()', null, 'v1:fdfb749e4c6ad3a69abec451e361c853efcdb97f044969b87845fe628cfc9370',
    '-- The correction, under a new name: it multiplies as bigint.
create function sum_order_total() returns trigger
language plpgsql as $$
begin
  update orders o
  set total_cents = (select coalesce(sum(cast(i.quantity as bigint) * i.price_cents), 0)
                     from order_item i
                     where i.order_id = o.id)
  where o.id = coalesce(new.order_id, old.order_id);
  return null;
end $$',
    '-- The correction, under a new name: it multiplies as bigint.
create or replace function sum_order_total() returns trigger
language plpgsql as $$
begin
  update orders o
  set total_cents = (select coalesce(sum(cast(i.quantity as bigint) * i.price_cents), 0)
                     from order_item i
                     where i.order_id = o.id)
  where o.id = coalesce(new.order_id, old.order_id);
  return null;
end $$',
    null::text[])
;
-- @migace label="trigger trg_order_item_total on order_item"
select pg_temp.migace_object('trigger', 'trg_order_item_total', 'trg_order_item_total on order_item', 'order_item', 'v1:73eb7a697b2d5dc2b09c132827233d8fb10a3f3436e325352b4c7740c3dc7d74',
    'create trigger trg_order_item_total
  after insert or update or delete on order_item
  for each row execute function sum_order_total()',
    null,
    null::text[])
;
-- @migace label="procedure cancel_open_orders(interval)"
select pg_temp.migace_object('procedure', 'cancel_open_orders', 'cancel_open_orders(interval)', null, 'v1:e05215be9dd31afa7d4cc09eede172fb121dcc22a94856fff7f1a6aa0c46d6ba',
    '-- Called by a nightly job of the shop: orders that stay open too long are cancelled.
create procedure cancel_open_orders(older_than interval)
language sql
begin atomic
  update orders
  set status_id = (select id from order_status where code = ''CANCELLED'')
  where status_id = (select id from order_status where code = ''OPEN'')
    and created_at < now() - older_than;
end',
    '-- Called by a nightly job of the shop: orders that stay open too long are cancelled.
create or replace procedure cancel_open_orders(older_than interval)
language sql
begin atomic
  update orders
  set status_id = (select id from order_status where code = ''CANCELLED'')
  where status_id = (select id from order_status where code = ''OPEN'')
    and created_at < now() - older_than;
end',
    null::text[])
;
select pg_temp.migace_objects_end(array['view v_order_totals', 'view v_top_customers', 'function refresh_order_total()', 'function sum_order_total()', 'trigger trg_order_item_total on order_item', 'procedure cancel_open_orders(interval)']::text[])
;
select pg_temp.migace_finish()
;
do $migace$
begin
    if current_setting('migace.failed') <> '' and current_setting('migace.dry_stop') = 'yes' then
        raise notice '%', current_setting('migace.failed');
    elsif current_setting('migace.further') = 'yes' then
        raise exception using message = current_setting('migace.failed'), errcode = 'MA005';
    elsif current_setting('migace.failed') <> '' then
        raise exception '%', current_setting('migace.failed');
    end if;
end
$migace$
;
-- @migace finally
do $migace_in_schema$
begin
    -- Without a run there is no ledger to write to, and its schema is not known: a database that was up to date got no statement.
    if nullif(current_setting('migace.run', true), '') is null or coalesce(current_setting('migace.failed', true), '') <> '' then
        return;
    end if;
    -- A session that is not the one of the run records nothing for it.
    if coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text then
        return;
    end if;
    execute replace($migace_body$do $migace$
declare
    v_run bigint := current_setting('migace.run')::bigint;
    v_try record;
    v_at text;
    v_code text := nullif(current_setting('migace.error_code', true), '');
    v_message text := nullif(current_setting('migace.error_message', true), '');
    v_cleanup text := nullif(current_setting('migace.cleanup', true), '');
    v_gave_up boolean;
    v_older text;
    -- The limit of the wait of the statement, which is still that of the session.
    v_waited text := current_setting('lock_timeout');
begin
    if not exists (select 1 from @migace_schema@.mig_run where id = v_run and outcome = 'running') then
        return;
    end if;
    select p.id, p.snippet_name, p.part, p.step into v_try from @migace_schema@.mig_part_run p
    where p.id = nullif(current_setting('migace.try', true), '')::bigint and p.state = 'started';
    v_at := format('%s, part %s', v_try.snippet_name, v_try.part);
    v_gave_up := v_try.id is not null and v_code = '55P03';
    if v_try.id is not null and v_code is not null then
        -- What the statement left goes with the limit of one wait.
        perform set_config('lock_timeout', coalesce(nullif(current_setting('migace.lock_timeout', true), ''), '500ms'), true);
        if v_cleanup is not null then
            begin
                execute v_cleanup;
            exception when others then
                -- The next run takes it away, before it tries the statement again.
                null;
            end;
        end if;
        if v_gave_up then
            v_older := pg_temp.migace_older();
            v_message := format('no lock within %s. The statement waited for a lock, or for a transaction of this database that began before it%s. Nothing is wrong with the database: start the same run again.',
                v_waited, coalesce('. Open now: ' || v_older, ''));
        end if;
        update @migace_schema@.mig_part_run set state = 'failed', ended_at = clock_timestamp(), error_code = v_code, error_message = v_message where id = v_try.id;
        insert into @migace_schema@.mig_log (run_id, at, event, snippet_name, part, step, message)
        values (v_run, clock_timestamp(), case when v_gave_up then 'gave up at a lock' else 'failed' end, v_try.snippet_name, v_try.part, v_try.step, v_message);
        if not v_gave_up then
            perform pg_temp.migace_undo_before((select p.snippet_uid from @migace_schema@.mig_part_run p where p.id = v_try.id), v_try.snippet_name, v_try.part, v_try.step);
        end if;
    end if;
    update @migace_schema@.mig_run set ended_at = clock_timestamp(), outcome = case when v_gave_up then 'gave up at a lock' else 'failed' end where id = v_run;
    insert into @migace_schema@.mig_log (run_id, at, event, message) values (v_run, clock_timestamp(), 'run ended', case when v_gave_up then 'gave up at a lock' else 'failed' end);
    insert into @migace_schema@.mig_meta (key, value) values ('run', case when v_gave_up then 'no lock' else 'failed' end || coalesce(': ' || v_at, ''))
    on conflict (key) do update set value = excluded.value;
end
$migace$$migace_body$, '@migace_schema@', quote_ident(current_setting('migace.run_schema')));
end
$migace_in_schema$
;
do $migace$
declare
    v_left text;
    v_message text;
    v_lock record;
begin
    -- Only a lock that a run took in this session: one that the session held before belongs to another run.
    if coalesce(current_setting('migace.lock_taken', true), '') = 'yes' and current_setting('migace.session_saved', true) = 'yes' and exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.granted and l.pid = pg_backend_pid()
        and l.classid = 1296648001 and l.objsubid = 1 and l.database = (select oid from pg_database where datname = current_database())) then
        perform set_config('search_path', current_setting('migace.session_search_path'), false),
            set_config('lock_timeout', current_setting('migace.session_lock_timeout'), false),
            set_config('statement_timeout', current_setting('migace.session_statement_timeout'), false),
            set_config('timezone', current_setting('migace.session_time_zone'), false),
            set_config('default_transaction_read_only', current_setting('migace.session_read_only'), false);
        -- Behind the last word that this block can say: the session sends what it sent before.
        if current_setting('migace.session_client_messages', true) in ('warning', 'error') then
            perform set_config('client_min_messages', current_setting('migace.session_client_messages'), false);
        end if;
        begin
            perform set_config('client_connection_check_interval', current_setting('migace.session_client_check'), false);
        exception when others then
            null;
        end;
        -- The lock of the run in its schema, and the lock of a dry run, which is a shared one. A lock of another schema belongs to another run.
        for v_lock in select l.objid, l.mode from pg_locks l where l.locktype = 'advisory' and l.granted and l.pid = pg_backend_pid()
                and l.classid = 1296648001 and l.objsubid = 1 and l.database = (select oid from pg_database where datname = current_database())
                and l.objid = to_regnamespace(quote_ident(nullif(current_setting('migace.run_schema', true), ''))) loop
            if v_lock.mode = 'ExclusiveLock' then
                perform pg_advisory_unlock((1296648001::bigint << 32) | v_lock.objid::bigint);
            else
                perform pg_advisory_unlock_shared((1296648001::bigint << 32) | v_lock.objid::bigint);
            end if;
        end loop;
        perform set_config('migace.lock_taken', '', false);
        return;
    end if;
    if coalesce(current_setting('migace.session_pid', true), '') = pg_backend_pid()::text then
        perform set_config('migace.session_pid', '', false);
        return;
    end if;
    v_left := (select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')) is null or l.objid = to_regnamespace(quote_ident(coalesce(nullif(current_setting('migace.run_schema', true), ''), nullif(current_setting('migace.schema', true), '')))))
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'));
    if v_left is not null then
        v_message := 'The last statements of this run reached another session of the database than the one in which it began: a pooler stands between this run and the server.'
            || case when v_left is null then '' else format(' The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.', v_left) end;
        -- Said as a line of its own too: a runner reports the first error of a run, and this one can come behind another.
        raise notice '%', v_message;
        raise exception using errcode = 'MA007', message = v_message;
    end if;
end
$migace$
;
do $migace$
declare
    v_function regprocedure;
begin
    for v_function in select p.oid::regprocedure from pg_proc p where p.pronamespace = pg_my_temp_schema() and p.proname like 'migace\_%' loop
        execute 'drop routine ' || v_function;
    end loop;
end
$migace$
;
select set_config('standard_conforming_strings', current_setting('migace.session_strings'), false)
where current_setting('migace.session_saved', true) = 'yes'
;
select set_config('migace.' || trim(name), '', false)
from unnest(string_to_array(coalesce(current_setting('migace.parameters', true), ''), ',')) as name where trim(name) ~ '^[A-Za-z_][A-Za-z0-9_]*$'
;
select set_config('migace.' || name, '', false) from unnest(array['schema', 'extra_schemas', 'lock_timeout', 'lock_attempts', 'lock_pause', 'lock_report', 'statement_timeout', 'parameters', 'run_schema', 'session_saved', 'session_search_path', 'session_lock_timeout', 'session_statement_timeout', 'session_client_check', 'session_strings', 'session_escape_warning', 'session_read_only', 'session_time_zone', 'session_client_messages', 'again', 'decide_again', 'dry', 'dry_stop', 'dry_changed', 'dry_said', 'dry_start', 'dry_finish', 'dry_created', 'dry_replaced', 'dry_dropped', 'dry_taken', 'taken_away', 'failed', 'failed_at', 'refused', 'further', 'gave_up', 'other_session', 'lock_taken', 'session_pid', 'lock_since', 'lock_said', 'executed', 'skip', 'run', 'try', 'cleanup', 'error_code', 'error_message', 'undo', 'waited_since', 'replace_objects', 'install', 'dry_run', 'mode', 'views', 'routines', 'part_doc', 'fingerprint']::text[]) as name
;
