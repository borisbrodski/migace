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

# A text that holds JSON gets some in the full test row.
def value(table, column, text): ANSWERS.setdefault('*', []).extend([[f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: all\\n)(?!    row)", f"$1    row: {{ {column}: {text} }}\n"], [f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: all\\n    row: {{ )(?!.*{column}:)", f"$1{column}: {text}, "]])
for t, c in (('tb_user', 'additional_info'), ('oauth2_registration', 'additional_info'), ('oauth2_client', 'additional_info'), ('mobile_app_settings', 'android_config'), ('mobile_app_settings', 'ios_config'), ('calculated_field', 'configuration')): value(t, c, "'{}'")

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
    ('alarm-types-fill', 'The types that there are.', "insert into alarm_types (tenant_id, type) select distinct tenant_id, type from alarm where tenant_id is not null and type is not null on conflict do nothing", True),
    ('tbel-as-js', 'The state of TBEL starts as that of JavaScript.', "update api_usage_state set tbel_exec = js_exec where tbel_exec is null"),
    ('attribute-nodes', 'The rule nodes that save attributes get their two new settings.', "update rule_node set configuration = (configuration::jsonb || jsonb_build_object('notifyDevice', coalesce(configuration::jsonb ->> 'notifyDevice', '') <> 'false', 'sendAttributesUpdatedNotification', coalesce(configuration::jsonb ->> 'sendAttributesUpdatedNotification', '') = 'true', 'updateAttributesOnlyOnValueChange', false))::varchar, configuration_version = 2 where type = 'org.thingsboard.rule.engine.telemetry.TbMsgAttributesNode'", True)])

V = '3.7'
say(V)
before(V, 'attribute-kv-drop-attribute-kv-pkey',
    ('attribute-keys-into-the-dictionary', 'Every key of an attribute gets its number.', "insert into key_dictionary (key) select distinct attribute_key from attribute_kv on conflict do nothing", True),
    ('attribute-key-as-its-number', 'The key gives way to its number, still as a text.', "update attribute_kv set attribute_type = case attribute_type when 'CLIENT_SCOPE' then '1' when 'SERVER_SCOPE' then '2' when 'SHARED_SCOPE' then '3' else '0' end, attribute_key = d.key_id::text from key_dictionary d where d.key = attribute_kv.attribute_key", True))
# Two views read the table, and only a part in MigQL takes them out of the way: so the numbers are written as texts first.
using(V, 'attribute_kv', 'attribute_type', 'cast(attribute_type as integer)'); using(V, 'attribute_kv', 'attribute_key', 'cast(attribute_key as integer)')
before(V, 'customer-add-customer-title-unq-key',
    ('customer-public', 'The customer for what everybody may see.', "update customer set is_public = case when title = 'Public' then true else false end", True),
    ('customer-titles', 'Each further customer of one title gets a number behind it, or the key where that title is taken.', "update customer c set title = case when exists (select 1 from customer o where o.tenant_id = c.tenant_id and o.title = c.title || ' ' || d.n) then c.title || '_' || c.id else c.title || ' ' || d.n end from (select id, row_number() over (partition by tenant_id, title order by created_time, id) as n from customer where tenant_id is not null and title is not null) d where d.id = c.id and d.n > 1", True))
LIMITS = [(f'transportGateway{g}{k}RateLimit', f'transportDevice{k}RateLimit') for k in ('Msg', 'TelemetryMsg', 'TelemetryDataPoints') for g in ('', 'Device')]
snippet(V, 'values-of-3-7', [
    ('queues-into-queue-stats', 'The numbers of a queue hung at an asset whose name is queue_service.', "insert into queue_stats (id, created_time, tenant_id, queue_name, service_id) select id, created_time, tenant_id, split_part(name, '_', 1), substring(name from position('_' in name) + 1) from asset where type = 'TbServiceQueue' and name like '%\\_%' and tenant_id is not null", True),
    ('assets-of-queues-go', 'They are in queue_stats now.', "delete from asset where type = 'TbServiceQueue'"),
    ('asset-profiles-of-queues-go', 'They have no asset any more.', "delete from asset_profile where name = 'TbServiceQueue'"),
    ('executions-per-message', 'The limit was without a meaning at 0.', "update tenant_profile set profile_data = jsonb_set(profile_data, '{configuration,maxRuleNodeExecutionsPerMessage}', '1000') where profile_data -> 'configuration' is not null and coalesce(profile_data #>> '{configuration,maxRuleNodeExecutionsPerMessage}', '0') = '0'", True),
    ('limits-of-a-gateway', 'A gateway starts with the limits of a device.', "update tenant_profile set profile_data = jsonb_set(profile_data, '{configuration}', jsonb_strip_nulls(jsonb_build_object(" + ', '.join(f"'{g}', profile_data #> '{{configuration,{d}}}'" for g, d in LIMITS) + ")) || jsonb_strip_nulls(profile_data -> 'configuration')) where profile_data -> 'configuration' is not null", True)])

V = '3.8.1'
# Three tables get other names, and mig make pairs each with a wrong one: so the renames come first, by hand.
ANSWERS[V + '-'] = [['tables-of-the-logins-elsewhere', ''.join(part(f"{a}-is-{b}".replace('_', '-'), f'The table {a} is {b} now.', f"alter table {a} rename to {b}", True) for a, b in (('oauth2_mobile', 'mobile_app'), ('oauth2_domain', 'domain'), ('oauth2_registration', 'oauth2_client')))]]
say(V, ("domain.domain_name to (domain.)?name", "y"), ("rename of", "n"))
SYSTEM = "'13814000-1dd2-11b2-8080-808080808080'"
edit(V, r"^  - [a-z-]+-version-seq-start-behind-the-rows:\n(?:    .*\n?)+\n*", "")          # a counter of changes, no key: the rows start with the version 0 and 1
edit(V, r"set tenant_id = \?", "set tenant_id = " + SYSTEM)
edit(V, r"^      do: update oauth2_client set title = \? where title is null$", "      native:\n        postgresql: update oauth2_client set title = coalesce(nullif(additional_info, '')::jsonb ->> 'providerName', login_button_label, client_id, id::text) where title is null")
edit(V, r"^      todo: Copy the rows first if their values move\. oauth2_params .*\n", "")
before(V, 'mobile-app-add-mobile-app-pkg-name-key', ('mobile-app-once', 'One application for each package, the oldest stays.', "delete from mobile_app where exists (select 1 from mobile_app older where older.pkg_name = mobile_app.pkg_name and (older.created_time, older.id) < (mobile_app.created_time, mobile_app.id))", True))
before(V, 'mobile-app-drop-column-oauth2-params-id',
    ('domain-once', 'One domain for each name, the oldest stays.', "delete from domain where exists (select 1 from domain older where older.domain_name = domain.domain_name and (older.created_time, older.id) < (domain.created_time, domain.id))", True),
    ('domain-switches', 'What was switched on for all of them is a switch of each now.', "update domain set oauth2_enabled = p.enabled, edge_enabled = p.edge_enabled from oauth2_params p where p.id = domain.oauth2_params_id", True),
    ('mobile-app-switches', 'The same for the applications.', "update mobile_app set oauth2_enabled = p.enabled, tenant_id = " + SYSTEM + " from oauth2_params p where p.id = mobile_app.oauth2_params_id", True),
    ('clients-of-a-domain', 'Each domain keeps the services that it had.', "insert into domain_oauth2_client (domain_id, oauth2_client_id) select d.id, c.id from domain d join oauth2_client c on c.oauth2_params_id = d.oauth2_params_id where c.platforms is null or c.platforms in ('', 'WEB')", True),
    ('clients-of-an-application', 'And each application.', "insert into mobile_app_oauth2_client (mobile_app_id, oauth2_client_id) select m.id, c.id from mobile_app m join oauth2_client c on c.oauth2_params_id = m.oauth2_params_id where c.platforms is null or c.platforms in ('', 'ANDROID', 'IOS')", True))
snippet(V, 'values-of-3-8', [
    ('images-are-images', 'The kind of a picture is a column now.', "update resource set resource_sub_type = 'IMAGE' where resource_type = 'IMAGE'"),
    ('invitations-end', 'An invitation that is open ends in a day.', "update user_credentials set activate_token_exp_time = (extract(epoch from now()) * 1000)::bigint + 86400000 where activate_token is not null and activate_token_exp_time is null", True),
    ('resets-end', 'The same for a new password.', "update user_credentials set reset_token_exp_time = (extract(epoch from now()) * 1000)::bigint + 86400000 where reset_token is not null and reset_token_exp_time is null", True),
    ('hours-of-the-links', 'How long such links hold.', "update admin_settings set json_value = (json_value::jsonb || '{\"userActivationTokenTtl\": 24, \"passwordResetTokenTtl\": 24}')::varchar where key = 'securitySettings'", True),
    ('profile-nodes', 'A node that does not keep the state of its rules does not fetch it either.', "update rule_node set configuration = case when configuration::jsonb ->> 'persistAlarmRulesState' = 'false' then (configuration::jsonb || '{\"fetchAlarmRulesStateOnStart\": \"false\"}')::varchar else configuration end, configuration_version = 1 where type = 'org.thingsboard.rule.engine.profile.TbDeviceProfileNode' and configuration_version < 1", True)])

V = '3.9.1'
ANSWERS[V + '-'] = [['settings-of-the-qr-code', part('settings-of-the-qr-code', 'The table held the settings of the QR code and is called so now.', 'alter table mobile_app_settings rename to qr_code_settings', True)]]
say(V, ("mobile_app_oauth2_client to mobile_app_bundle_oauth2_client|mobile_app_id to ", "y"), ("rename of", "n"))
edit(V, r"set product = \?", "set product = 'CE'")
edit(V, r"^      todo: Copy the rows first if their values move\. mobile_app loses .*\n", "")
# The bundle takes the key of its application, so the rows that named the application name the bundle already.
before(V, 'mobile-app-bundle-oauth2-client-add-fk-domain',
    ('applications-are-for-android', 'What there was is the application for Android, and a draft.', "update mobile_app set platform_type = 'ANDROID', status = 'DRAFT' where platform_type is null", True),
    ('applications-for-ios', 'Each has a twin for iOS.', "insert into mobile_app (id, created_time, tenant_id, pkg_name, app_secret, platform_type, status) select gen_random_uuid(), created_time, tenant_id, pkg_name, app_secret, 'IOS', status from mobile_app where platform_type = 'ANDROID' and pkg_name is not null", True),
    ('applications-in-a-bundle', 'And both are in a bundle, which has the switch now.', "insert into mobile_app_bundle (id, created_time, tenant_id, title, android_app_id, ios_app_id, oauth2_enabled) select a.id, a.created_time, a.tenant_id, left(a.pkg_name, 239) || ' (autogenerated)', a.id, i.id, a.oauth2_enabled from mobile_app a left join mobile_app i on i.pkg_name = a.pkg_name and i.platform_type = 'IOS' where a.platform_type = 'ANDROID'", True))
before(V, 'qr-code-settings-drop-column-android-config',
    ('qr-code-android-application', 'The application that the QR code names is there, as a draft if it is new.', "insert into mobile_app (id, created_time, tenant_id, pkg_name, platform_type, status) select gen_random_uuid(), (extract(epoch from now()) * 1000)::bigint, q.tenant_id, q.android_config::jsonb ->> 'appPackage', 'ANDROID', 'DRAFT' from qr_code_settings q where q.android_config::jsonb ->> 'appPackage' is not null on conflict (pkg_name, platform_type) do nothing", True),
    ('qr-code-ios-application', 'The same for iOS, without the team in front of the name.', "insert into mobile_app (id, created_time, tenant_id, pkg_name, platform_type, status) select gen_random_uuid(), (extract(epoch from now()) * 1000)::bigint, q.tenant_id, substring(q.ios_config::jsonb ->> 'appId' from position('.' in q.ios_config::jsonb ->> 'appId') + 1), 'IOS', 'DRAFT' from qr_code_settings q where q.ios_config::jsonb ->> 'appId' is not null on conflict (pkg_name, platform_type) do nothing", True),
    ('qr-code-android-shop', 'What the shop of Android needs goes to the application.', "update mobile_app m set store_info = (q.android_config::jsonb - 'appPackage' - 'enabled')::text from qr_code_settings q where m.platform_type = 'ANDROID' and m.pkg_name = q.android_config::jsonb ->> 'appPackage'", True),
    ('qr-code-ios-shop', 'And that of iOS.', "update mobile_app m set store_info = (q.ios_config::jsonb - 'enabled')::text from qr_code_settings q where m.platform_type = 'IOS' and m.pkg_name = substring(q.ios_config::jsonb ->> 'appId' from position('.' in q.ios_config::jsonb ->> 'appId') + 1)", True),
    ('qr-code-bundle', 'An application of the QR code without a bundle gets one, with the one for iOS if that has none either.', "insert into mobile_app_bundle (id, created_time, tenant_id, title, android_app_id, ios_app_id) select a.id, a.created_time, a.tenant_id, left(a.pkg_name, 239) || ' (autogenerated)', a.id, (select i.id from mobile_app i where i.platform_type = 'IOS' and i.pkg_name = substring(q.ios_config::jsonb ->> 'appId' from position('.' in q.ios_config::jsonb ->> 'appId') + 1) and not exists (select 1 from mobile_app_bundle b where b.ios_app_id = i.id)) from qr_code_settings q join mobile_app a on a.platform_type = 'ANDROID' and a.pkg_name = q.android_config::jsonb ->> 'appPackage' where not exists (select 1 from mobile_app_bundle b where b.android_app_id = a.id)", True),
    ('qr-code-switches', 'The two switches and the bundle are columns now.', "update qr_code_settings q set android_enabled = (android_config::jsonb ->> 'enabled')::boolean, ios_enabled = (ios_config::jsonb ->> 'enabled')::boolean, mobile_app_bundle_id = (select b.id from mobile_app_bundle b join mobile_app a on a.id = b.android_app_id where a.pkg_name = q.android_config::jsonb ->> 'appPackage')", True))
before(V, 'rule-node-drop-column-debug-mode', ('rule-node-debug-settings', 'Who debugs goes on for a quarter of an hour.', "update rule_node set debug_settings = '{\"failuresEnabled\": true, \"allEnabledUntil\": ' || ((extract(epoch from now()) + 900) * 1000)::bigint || '}' where debug_mode", True))
# Each application is in one bundle only, and those that are there have theirs: the full test row brings two of its own.
edit(V, r"^  - table: mobile_app_bundle\n    fill: all\n(?:    row: .*\n)?", "  - table: mobile_app\n    as: for_android\n    fill: required\n  - table: mobile_app\n    as: for_ios\n    fill: required\n  - table: mobile_app_bundle\n    fill: all\n    row: { android_app_id: for_android.id, ios_app_id: for_ios.id }\n")
snippet(V, 'values-of-3-9', [
    ('last-logins', 'The last login and the failed ones stood in the notes of a person.', "update user_credentials c set last_login_ts = (u.additional_info::jsonb ->> 'lastLoginTs')::bigint, failed_login_attempts = (u.additional_info::jsonb ->> 'failedLoginAttempts')::integer from tb_user u where u.id = c.user_id and c.last_login_ts is null and u.additional_info::jsonb ->> 'lastLoginTs' is not null", True),
    ('notes-without-logins', 'They leave the notes.', "update tb_user set additional_info = (additional_info::jsonb - 'lastLoginTs' - 'failedLoginAttempts' - 'userCredentialsEnabled')::text where jsonb_typeof(additional_info::jsonb) = 'object'", True),
    ('modules-are-extensions', 'The kind of a module in JavaScript.', "update resource set resource_sub_type = 'EXTENSION' where resource_type = 'JS_MODULE' and resource_sub_type is null")])

V = '4.0.2'
say(V, ("rename of", "n"))
# A new table that is partitioned: mig make writes an ordinary one.
edit(V, r"^      do: \|\n        create table cf_debug_event \(\n((?:          .*\n)+)        \)$", "      native:\n        postgresql: |\n          create table cf_debug_event (\n$1          ) partition by range (ts)\n\n  - cf-debug-event-rows-without-a-partition:\n      doc: The partition for the rows that no other one takes.\n      native:\n        postgresql: create table cf_debug_event_rest partition of cf_debug_event default")
NODE = 'org.thingsboard.rule.engine.telemetry.TbMsg'
ADVANCED = '{"type": "ADVANCED", "timeseries": {"type": "ON_EVERY_MESSAGE"}, "latest": {"type": "SKIP"}, "webSockets": {"type": "ON_EVERY_MESSAGE"}, "calculatedFields": {"type": "ON_EVERY_MESSAGE"}}'
snippet(V, 'values-of-4-0', [
    ('nodes-that-save-numbers', 'What a node does with a number is a setting of three strategies now.', "update rule_node set configuration = ((configuration::jsonb - 'skipLatestPersistence') || jsonb_build_object('processingSettings', case when configuration::jsonb ->> 'skipLatestPersistence' = 'true' then '" + ADVANCED + "'::jsonb else '{\"type\": \"ON_EVERY_MESSAGE\"}'::jsonb end))::text, configuration_version = 1 where type = '" + NODE + "TimeseriesNode' and configuration_version = 0", True),
    ('nodes-that-save-attributes', 'The same for attributes.', "update rule_node set configuration = (configuration::jsonb || '{\"processingSettings\": {\"type\": \"ON_EVERY_MESSAGE\"}}')::text, configuration_version = 3 where type = '" + NODE + "AttributesNode' and configuration_version = 2", True),
    ('limits-of-calculated-fields', 'The limits of the new fields, where a profile has none.', "update tenant_profile set profile_data = jsonb_set(profile_data, '{configuration}', '{\"maxCalculatedFieldsPerEntity\": 5, \"maxArgumentsPerCF\": 10, \"maxDataPointsPerRollingArg\": 1000, \"maxStateSizeInKBytes\": 32, \"maxSingleValueArgumentSizeInKBytes\": 2}' || (profile_data -> 'configuration')) where profile_data -> 'configuration' is not null", True),
    ('minutes-of-debugging', 'How long a node may debug.', "update tenant_profile set profile_data = jsonb_set(profile_data, '{configuration,maxDebugModeDurationMinutes}', '15') where profile_data -> 'configuration' is not null and coalesce((profile_data #>> '{configuration,maxDebugModeDurationMinutes}')::integer, 0) = 0", True)])

V = '4.1'
say(V, ("rename of", "n"))
CASSANDRA = ['cassandraReadQueryTenantCoreRateLimits', 'cassandraWriteQueryTenantCoreRateLimits', 'cassandraReadQueryTenantRuleEngineRateLimits', 'cassandraWriteQueryTenantRuleEngineRateLimits']
snippet(V, 'values-of-4-1', [
    ('one-limit-becomes-four', 'Reading and writing have limits of their own.', "update tenant_profile set profile_data = jsonb_set(profile_data, '{configuration}', ((profile_data -> 'configuration') - 'cassandraQueryTenantRateLimitsConfiguration') || jsonb_build_object(" + ', '.join(f"'{c}', profile_data #> '{{configuration,cassandraQueryTenantRateLimitsConfiguration}}'" for c in CASSANDRA) + ")) where profile_data -> 'configuration' ? 'cassandraQueryTenantRateLimitsConfiguration'", True),
    ('rules-for-that-limit', 'And a rule that told of the one tells of all.', "update notification_rule set trigger_config = replace(trigger_config, '\"CASSANDRA_QUERIES\"', '" + ','.join(f'\"CASSANDRA_{a}_QUERIES_{b}\"' for b in ('CORE', 'RULE_ENGINE', 'MONOLITH') for a in ('WRITE', 'READ')) + "') where trigger_type = 'RATE_LIMITS'", True),
    ('chains-that-use-a-chain', 'A chain that hands over to another one is related to it.', "insert into relation (from_id, from_type, to_id, to_type, relation_type_group, relation_type) select distinct rule_chain_id, 'RULE_CHAIN', (configuration::jsonb ->> 'ruleChainId')::uuid, 'RULE_CHAIN', 'COMMON', 'Uses' from rule_node where type = 'org.thingsboard.rule.engine.flow.TbRuleChainInputNode' and configuration::jsonb ->> 'ruleChainId' is not null and rule_chain_id is not null on conflict do nothing", True)])

V = '4.2.2.9'
say(V, ("rename of", "n"))

V = '4.3.1.9'
say(V, ("rename of", "n"))
NEW = {'minAllowedScheduledUpdateIntervalInSecForCF': 10, 'maxRelationLevelPerCfArgument': 2, 'maxRelatedEntitiesToReturnPerCfArgument': 100, 'minAllowedDeduplicationIntervalInSecForCF': 10, 'minAllowedAggregationIntervalInSecForCF': 60, 'intermediateAggregationIntervalInSecForCF': 300, 'cfReevaluationCheckInterval': 60, 'alarmsReevaluationInterval': 60}
snippet(V, 'values-of-4-3', [
    ('more-limits-of-calculated-fields', 'Eight new limits, where a profile has none.', "update tenant_profile set profile_data = jsonb_set(profile_data, '{configuration}', '" + json.dumps(NEW) + "' || jsonb_strip_nulls(profile_data -> 'configuration')) where profile_data -> 'configuration' is not null", True),
    ('output-to-the-chain', 'The result of a field goes through the rule chain, as it did.', "update calculated_field set configuration = jsonb_set(configuration::jsonb, '{output,strategy}', '{\"type\": \"RULE_CHAIN\"}') where configuration::jsonb -> 'output' is not null and configuration::jsonb #> '{output,strategy}' is null", True)])
for v in ('4.0.2', '4.1', '4.2.2.9', '4.3.1.9'): without_rest(v)

# The own upgrade of ThingsBoard adds this column with "default false"; the schema for a new database has no default, so the plan cannot know that the old rows need a value.
snippet('3.7', 'nothing-goes-to-the-edges', [('nothing-goes-to-the-edges', 'What is there is not sent to the edges, as before.', 'update oauth2_params set edge_enabled = false where edge_enabled is null')], row('oauth2_params', 'required'))

# ThingsBoard reads in this row which version the database has.
for v, number in (('3.6.4', 3006004), ('3.7', 3007000), ('3.8.1', 3008001), ('3.9.1', 3009001), ('4.0.2', 4000002), ('4.1', 4001000), ('4.2.2.9', 4002002009), ('4.3.1.9', 4003001009)): snippet(v, 'version-' + v.replace('.', '-'), [('version-' + v.replace('.', '-'), 'The version of the database as ThingsBoard reads it.', f'update tb_schema_settings set schema_version = {number} where schema_version = (select max(schema_version) from tb_schema_settings)')])

# The rows that mig baseline makes up hold words where the application writes base64 and JSON; --rows does not replace them, so the file of the baseline is edited.
ANSWERS['baseline'] = [["^(INSERT INTO public\\.tb_user VALUES .*)'additional_info[a-z_]*\\d*'", "$1'{}'"], ["^(INSERT INTO public\\.resource VALUES .*)'data[a-z]*\\d*'", "$1'aGFsbG8='"], ["^(INSERT INTO public\\.user_settings VALUES .*)'settings[a-z]*\\d*'", "$1'{}'"], ["^(INSERT INTO public\\.oauth2_registration VALUES .*)'additional_info[a-z_]*\\d*'", "$1'{\"providerName\":\"Books\"}'"]]

json.dump(ANSWERS, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'answers.json'), 'w'), indent=1, ensure_ascii=False)
