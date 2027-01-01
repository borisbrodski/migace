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
def using(version, table, column, how): edit(version, f"^(      do: alter table {table} alter column {column} type \\w+)$", "$1 using " + how)
def native(version, table, column, how): edit(version, f"^      do: (alter table {table} alter column {column} type \\w+)$", "      native:\n        postgresql: $1 using " + how)

# The application makes the partitions of these while it runs, so no database that MIG-Ace builds has one, and no test row goes in.
for t in ('alarm_comment', 'audit_log', 'edge_event', 'error_event', 'lc_event', 'notification', 'rule_chain_debug_event', 'rule_node_debug_event', 'stats_event', 'cf_debug_event', 'ts_kv'): ANSWERS.setdefault('*', []).append([f"^  - table: {t}\\n(?:    .*\\n?)+", ""])
ANSWERS['*'].append(["^testdata:\\n(?!  )", ""])

V = '3.6.4'
say(V, ("rename of", "n"))
edit(V, r"set delivery_method = \?", "set delivery_method = 'WEB'")
before(V, 'resource-change-type-data', ('resource-data-is-base64', 'Nothing but base64 is in the column.', "do $$ begin if exists (select 1 from resource where data !~ '^[A-Za-z0-9+/=[:space:]]*$') then raise exception 'a resource is not base64'; end if; end $$", True))
native(V, 'resource', 'data', "decode(data, 'base64')"); using(V, 'user_settings', 'settings', 'cast(settings as jsonb)')
before(V, 'resource-add-column-descriptor', ('resource-fill-etag', 'The sum of the content, as the application writes it.', "update resource set etag = encode(sha256(data), 'hex') where data is not null", True))
before(V, 'widget-type-drop-column-alias', ('widget-type-fill-fqn', 'The full name is the name of the bundle and the old name.', "update widget_type set fqn = concat(bundle_alias, '.', alias)", True))
before(V, 'widget-type-drop-column-bundle-alias', ('widget-type-into-bundles', 'A widget is in the bundle that it named.', "insert into widgets_bundle_widget (widgets_bundle_id, widget_type_id) select wb.id, wt.id from widget_type wt join widgets_bundle wb on wt.bundle_alias = wb.alias and wt.tenant_id = wb.tenant_id on conflict do nothing", True))
snippet(V, 'values-of-3-6', [
    ('alarms-without-a-tenant', 'Removes alarms whose tenant is gone.', "delete from alarm where not exists (select 1 from tenant where tenant.id = alarm.tenant_id)"),
    ('alarm-types-fill', 'The types that there are.', "insert into alarm_types (tenant_id, type) select distinct tenant_id, type from alarm on conflict do nothing", True),
    ('tbel-as-js', 'The state of TBEL starts as that of JavaScript.', "update api_usage_state set tbel_exec = js_exec where tbel_exec is null"),
    ('attribute-nodes', 'The rule nodes that save attributes get their two new settings.', "update rule_node set configuration = (configuration::jsonb || jsonb_build_object('notifyDevice', coalesce(configuration::jsonb ->> 'notifyDevice', '') <> 'false', 'sendAttributesUpdatedNotification', coalesce(configuration::jsonb ->> 'sendAttributesUpdatedNotification', '') = 'true', 'updateAttributesOnlyOnValueChange', false))::varchar, configuration_version = 2 where type = 'org.thingsboard.rule.engine.telemetry.TbMsgAttributesNode'", True)])

json.dump(ANSWERS, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'answers.json'), 'w'), indent=1, ensure_ascii=False)
