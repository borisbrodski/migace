#!/usr/bin/env python3
"""answers.py — what a person writes at each release of ThingsBoard; writes answers.json beside it for replay.mjs.

  A part is (name, doc, statement); native=True for what MigQL does not have. rows are the entries of testdata behind the parts of a snippet by hand.
"""
import json, os
ANSWERS = {}
def part(name, doc, do, native=False):
    if native: return f"  - {name}:\n      doc: {doc}\n      native:\n        postgresql: |\n          " + do.replace('\n', '\n          ') + "\n\n"
    return f"  - {name}:\n      doc: {doc}\n      do: |\n        " + do.replace('\n', '\n        ') + "\n\n"
def snippet(version, name, parts, rows=''): ANSWERS.setdefault(version + '+', []).append([name, ''.join(part(*p) if isinstance(p, tuple) else p for p in parts) + ('testdata:\n' + rows if rows else '')])
def edit(version, pattern, text, where=None): ANSWERS.setdefault(version, []).append([pattern, text] + ([where] if where else []))
def say(version, *pairs): ANSWERS[version + '?'] = [list(p) for p in pairs] + [["\\[[yY]/[nN]\\]", "y"]]
def before(version, old, *parts): edit(version, f"^(  - {old}:)$", ''.join(part(*p) for p in parts).replace('$', '$$') + "$1")
def row(table, fill, **values): return f"  - table: {table}\n    fill: {fill}\n" + (("    row: { " + ', '.join(f"{k}: {v}" for k, v in values.items()) + " }\n") if values else '')
def using(version, table, column, how): edit(version, f"^(      do: alter table {table} alter column {column} type \\w+)$", "$1 using " + how)
def native(version, table, column, how): edit(version, f"^      do: (alter table {table} alter column {column} type \\w+)$", "      native:\n        postgresql: $1 using " + how)

# The application makes the partitions of these while it runs, so no database that MIG-Ace builds has one, and no test row goes in. With 3.6.4 each gets a default partition, and what mig make writes for that one later goes.
PARTITIONED = ('alarm_comment', 'audit_log', 'edge_event', 'error_event', 'lc_event', 'notification', 'rule_chain_debug_event', 'rule_node_debug_event', 'stats_event', 'cf_debug_event', 'ts_kv')
def rest(t): return t + ('_indefinite' if t == 'ts_kv' else '_rest')
def without_rest(version): [edit(version, r"^[\s\S]*$", "", f"- {rest(t).replace('_', '-')}-") for t in PARTITIONED]

V = '3.6.4'
say(V, ("rename of", "n"))
# The first snippet makes the ten partitions, each with its two test rows, and the snippets that mig make wrote for them go.
OLD = [t for t in PARTITIONED if t != 'cf_debug_event']
edit(V, r"^parts:\n  - alarm-comment-rest-partition:[\s\S]*$", ("parts:\n" + ''.join(part(rest(t).replace('_', '-'), 'The partition for the rows that no other one takes.', f"create table if not exists {rest(t)} partition of {t} default", True) for t in OLD) + "testdata:\n" + ''.join(row(t, 'all') + row(t, 'required') for t in OLD)).replace('$', '$$'))
for t in OLD[1:]: edit(V, r"^[\s\S]*$", "", f"- {rest(t).replace('_', '-')}-partition:")
edit(V, r"set delivery_method = \?", "set delivery_method = 'WEB'")
native(V, 'resource', 'data', "decode(data, 'base64')"); using(V, 'user_settings', 'settings', 'cast(settings as jsonb)')
before(V, 'resource-add-column-descriptor', ('resource-fill-etag', 'The sum of the content, as the application writes it.', "update resource set etag = encode(sha256(data), 'hex') where data is not null", True))
before(V, 'widget-type-drop-column-alias', ('widget-type-fill-fqn', 'The full name is the name of the bundle and the old name.', "update widget_type set fqn = concat(bundle_alias, '.', alias)", True))
before(V, 'widget-type-drop-column-bundle-alias', ('widget-type-into-bundles', 'A widget is in the bundle that it named.', "insert into widgets_bundle_widget (widgets_bundle_id, widget_type_id) select wb.id, wt.id from widget_type wt join widgets_bundle wb on wt.bundle_alias = wb.alias and wt.tenant_id = wb.tenant_id on conflict do nothing", True))
snippet(V, 'values-of-3-6', [
    ('alarms-without-a-tenant', 'Removes alarms whose tenant is gone.', "delete from alarm where tenant_id is not null and not exists (select 1 from tenant where tenant.id = alarm.tenant_id)"),
    ('alarm-types-fill', 'The types that there are.', "insert into alarm_types (tenant_id, type) select distinct tenant_id, type from alarm on conflict do nothing", True),
    ('tbel-as-js', 'The state of TBEL starts as that of JavaScript.', "update api_usage_state set tbel_exec = js_exec where tbel_exec is null"),
    ('attribute-nodes', 'The rule nodes that save attributes get their two new settings.', "update rule_node set configuration = (configuration::jsonb || jsonb_build_object('notifyDevice', coalesce(configuration::jsonb ->> 'notifyDevice', '') <> 'false', 'sendAttributesUpdatedNotification', coalesce(configuration::jsonb ->> 'sendAttributesUpdatedNotification', '') = 'true', 'updateAttributesOnlyOnValueChange', false))::varchar, configuration_version = 2 where type = 'org.thingsboard.rule.engine.telemetry.TbMsgAttributesNode'", True)])

# The rows that mig baseline makes up hold words where the application writes base64 and JSON; --rows does not replace them, so the file of the baseline is edited.
ANSWERS['baseline'] = [["^(INSERT INTO public\\.resource VALUES .*)'data[a-z]*\\d*'", "$1'aGFsbG8='"], ["^(INSERT INTO public\\.user_settings VALUES .*)'settings[a-z]*\\d*'", "$1'{}'"]]

json.dump(ANSWERS, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'answers.json'), 'w'), indent=1, ensure_ascii=False)
