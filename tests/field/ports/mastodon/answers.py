#!/usr/bin/env python3
"""answers.py — what a person writes at each release of Mastodon; writes answers.json beside it for replay.mjs.

  A part is (name, doc, statement); native=True for what MigQL does not have. rows() are the entries of testdata behind the parts of a snippet by hand.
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

# A unique column with "default ''": each made-up row of its table collides with the one before, so it gets a value of its own, in every release.
def unique(table, column): ANSWERS.setdefault('*', []).extend([[f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: \\w+\\n)(?!    row)", f"$1    row: {{ {column}: 'r{{{{n}}}}' }}\n"], [f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: \\w+\\n    row: {{ )(?!.*{column}:)", f"$1{column}: 'r{{{{n}}}}', "]])
for t, c in (('accounts', 'username'), ('admin_server_checks', 'key'), ('canonical_email_blocks', 'canonical_email_hash'), ('custom_emojis', 'shortcode'), ('domain_allows', 'domain'), ('domain_blocks', 'domain'), ('email_domain_blocks', 'domain'), ('fasp_providers', 'base_url'), ('identities', 'uid'), ('invites', 'code'), ('moderation_suggestions', 'target_key'), ('oauth_access_grants', 'token'), ('oauth_access_tokens', 'token'), ('oauth_applications', 'uid'), ('preview_card_providers', 'domain'), ('preview_cards', 'url'), ('relays', 'uri'), ('settings', 'var'), ('site_uploads', 'var'), ('software_deprecations', 'branch'), ('software_updates', 'version'), ('tags', 'name'), ('unavailable_domains', 'domain'), ('username_blocks', 'username'), ('users', 'email'), ('webhooks', 'url')): unique(t, c)

# A type for which MIG-Ace makes no value: the full row names one.
def value(table, column, text): ANSWERS.setdefault('*', []).extend([[f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: all\\n)(?!    row)", f"$1    row: {{ {column}: {text} }}\n"], [f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: all\\n    row: {{ )(?!.*{column}:)", f"$1{column}: {text}, "]])
for t, c in (('users', 'sign_up_ip'), ('session_activations', 'ip'), ('login_activities', 'ip'), ('ip_blocks', 'ip')): value(t, c, "'127.0.0.1'")
value('accounts', 'uri', "'https://r{{n}}.example.com/actor'")
# An optional column with a unique index has the same made-up value in the full row of each release.
for t, c in (('collection_items', 'approval_uri'), ('collection_items', 'uri'), ('collections', 'uri'), ('conversations', 'uri'), ('custom_emoji_categories', 'name'), ('email_subscriptions', 'confirmation_token'), ('keypairs', 'uri'), ('media_attachments', 'shortcode'), ('oauth_access_tokens', 'refresh_token'), ('quotes', 'activity_uri'), ('statuses', 'uri'), ('users', 'confirmation_token'), ('users', 'reset_password_token')): value(t, c, "'r{{n}}'")

# The full row of a table refers to one that has no row in the baseline yet.
def first(version, table, needs, fill='all'): edit(version, f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: {fill}\\n)", needs.replace('$', '$$') + "$1")

# The same for a pair such as (account_id, year), where the account is the first one that there is.
def number(table, column): ANSWERS.setdefault('*', []).extend([[f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: \\w+\\n)(?!    row)", f"$1    row: {{ {column}: {{{{i}}}} }}\n"], [f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: \\w+\\n    row: {{ )(?!.*{column}:)", f"$1{column}: {{{{i}}}}, "]])
for t, c in (('generated_annual_reports', 'year'), ('severed_relationships', 'direction'), ('annual_report_statuses_per_account_counts', 'year')): number(t, c)
for t, c in (('rule_translations', 'language'), ('tag_trends', 'language'), ('email_subscriptions', 'email'), ('fasp_capabilities', 'name'), ('moderation_subscription_advisories', 'target_key')): unique(t, c)
# A reference with a unique index: each row gets a row of the parent of its own, in front of it.
def parent(table, column, of, fill='\\w+'): ANSWERS.setdefault('*', []).append([f"^  - table: {table}\\n    fill: ({fill})\\n(?!    row)", f"  - table: {of}\n    as: {column}_of_{table}_$1\n    fill: required\n  - table: {table}\n    fill: $1\n    row: {{ {column}: {column}_of_{table}_$1.id }}\n"])
for t, c, o in (('quotes', 'status_id', 'statuses'), ('collection_items', 'account_id', 'accounts'), ('relay_preferences', 'account_id', 'accounts'), ('account_reach_filters', 'account_id', 'accounts')): ANSWERS['*'].insert(0, (parent(t, c, o, 'all' if t == 'collection_items' else '\\w+'), ANSWERS['*'].pop())[1])

def several(table, column): ANSWERS.setdefault('*', []).extend([[a, b.replace('{{i}}', "'{{{i}}}'")] for a, b in (lambda before: (number(table, column), ANSWERS['*'][before:], ANSWERS['*'].__delitem__(slice(before, None)))[1])(len(ANSWERS['*']))])

# The other unique indexes, read from the states: a text or a number of its own where the index has one, and else a row of the parent of its own.
def from_the_states():
    import re, glob
    done = {m for e in ANSWERS['*'] for m in re.findall(r"- table: (\w+)\\n", e[0])[:1]}; found = {}
    for file in sorted(glob.glob(os.path.join(os.environ['STATES'], '*.sql'))):
        text = open(file).read(); free = {(t[1], c[1]) for t in re.finditer(r'CREATE TABLE public\.(\w+) \((.*?)\n\);', text, re.S) for c in re.finditer(r'^\s+"?(\w+)"? (?!.*NOT NULL).*', t[2], re.M)}; types = {(t[1], c[1]): c[2] for t in re.finditer(r'CREATE TABLE public\.(\w+) \((.*?)\n\);', text, re.S) for c in re.finditer(r'^\s+"?(\w+)"? ([a-z]+\b(?:[^,\n]*?\[\])?)', t[2], re.M)}
        refs = {(f[1], f[2]): f[3] for f in re.finditer(r'ALTER TABLE ONLY public\.(\w+)\s+ADD CONSTRAINT \w+ FOREIGN KEY \((\w+)\) REFERENCES public\.(\w+)', text)}
        for m in re.finditer(r'CREATE UNIQUE INDEX \w+ ON public\.(\w+) USING btree \((.*?)\)(?: WHERE .*)?;', text):
            columns = [c for c in re.findall(r'\w+', m[2]) if (m[1], c) in types]
            if m[1] in done or not any(t == m[1] for t, _ in types): continue
            own = [(c, types[(m[1], c)]) for c in columns if (m[1], c) not in refs]
            pick = next(((unique, c) for c, t in own if t in ('character', 'text')), None) or next(((number, c) for c, t in own if t in ('integer', 'bigint')), None) or next(((several, c) for c, t in own if t == 'bigint[]'), None)
            if pick: found[(m[1], pick[1])] = (pick[0], None) if (m[1], pick[1]) not in free else ((lambda t, c, w={unique: "'r{{n}}'", number: '{{i}}', several: "'{{{i}}}'"}[pick[0]]: value(t, c, w)), None)
            elif columns and (m[1], columns[0]) in refs: found[(m[1], columns[0])] = ('all' if (m[1], columns[0]) in free else '\\w+', refs[(m[1], columns[0])])
    for (table, column), (way, of) in sorted(found.items()):
        if of: parent(table, column, of, way); ANSWERS['*'].insert(0, ANSWERS['*'].pop())
        else: way(table, column)
from_the_states()

# A new unique index over rows that may be there twice: the oldest of them stays.
def once(version, index, table, *columns): edit(version, f"^(  - [\\w-]*{index.replace('_', '-')}:\\n      doc: Adds the index )", part(f"once-in-{table.replace('_', '-')}", 'Of equal rows the oldest stays.', f"delete from {table} where exists (select 1 from {table} older where {' and '.join(f'older.{c} = {table}.{c}' for c in columns)} and older.id < {table}.id)") + "$1")

# v4.0: the words of a filter move to a table of their own, and the rights of a user to a role.
say('4.0.15', ["rename of", "n"])
before('4.0.15', 'custom-filters-drop-column-whole-word', ('words-of-the-filters', 'The word of a filter moves to the table of its words.', 'insert into custom_filter_keywords (id, custom_filter_id, keyword, whole_word, created_at, updated_at) select id, id, phrase, whole_word, created_at, updated_at from custom_filters'), ('number-of-the-words', 'The next word gets a number behind the copied ones.', "select setval('custom_filter_keywords_id_seq', max(id)::bigint) from custom_filter_keywords having max(id) >= 1", True), ('action-of-the-filters', 'A filter that takes posts away has the action 1.', 'update custom_filters set action = 1 where irreversible = true'))
snippet('4.0.15', 'roles', [('everybody', 'The role of everybody.', "insert into user_roles (id, permissions, created_at, updated_at) values (-99, 65536, current_timestamp, current_timestamp)"), *[(f'role-{n.lower()}', 'A role that comes with the release.', f"insert into user_roles (name, position, highlighted, permissions, created_at, updated_at) values ('{n}', {p}, true, {r}, current_timestamp, current_timestamp)") for n, p, r in (('Moderator', 10, 1308), ('Admin', 100, 983036), ('Owner', 1000, 1))], ('owners', 'An administrator becomes an owner.', "update users set role_id = (select id from user_roles where name = 'Owner') where admin = true"), ('moderators', 'A moderator gets that role.', "update users set role_id = (select id from user_roles where name = 'Moderator') where moderator = true")], row('users', 'required', email="'roles@example.com'"))
snippet('4.0.15', 'invitations', [('who-may-invite', 'The old setting says who may invite; without it only an administrator.', "update user_roles set permissions = permissions & ~65536 where id = -99 and not exists (select 1 from settings where var = 'min_invite_role' and thing_type is null and value like '--- user%')", True), ('moderators-invite', 'The same for a moderator.', "update user_roles set permissions = permissions | 65536 where name = 'Moderator' and exists (select 1 from settings where var = 'min_invite_role' and thing_type is null and value like '--- moderator%')", True), ('badge-of-the-staff', 'A badge that was switched off stays off.', "update user_roles set highlighted = false where name in ('Owner', 'Admin', 'Moderator') and exists (select 1 from settings where var = 'show_staff_badge' and thing_type is null and value like '--- false%')", True)])
WHO = "(select case when a.domain is null then a.username else a.username || '@' || a.domain end from accounts a where a.id = {})"
LOG = {'Account': WHO.format('l.target_id'), 'User': WHO.format('(select u.account_id from users u where u.id = l.target_id)'), 'Report': 'l.target_id::text', 'Status': WHO.format('(select s.account_id from statuses s where s.id = l.target_id)'), 'AccountWarning': WHO.format('(select w.account_id from account_warnings w where w.id = l.target_id)'), 'Appeal': WHO.format('(select w.account_id from appeals w where w.id = l.target_id)'), 'IpBlock': "(select host(ip) || '/' || masklen(ip) from ip_blocks b where b.id = l.target_id)", **{kind: f'(select b.{column} from {table} b where b.id = l.target_id)' for kind, table, column in (('DomainBlock', 'domain_blocks', 'domain'), ('DomainAllow', 'domain_allows', 'domain'), ('EmailDomainBlock', 'email_domain_blocks', 'domain'), ('UnavailableDomain', 'unavailable_domains', 'domain'), ('Announcement', 'announcements', 'text'), ('CustomEmoji', 'custom_emojis', 'shortcode'), ('CanonicalEmailBlock', 'canonical_email_blocks', 'canonical_email_hash'))}}
snippet('4.0.15', 'names-in-the-log', [('name-of-the-target', 'The log of the moderators names its target itself.', "update admin_action_logs l set human_identifier = case target_type\n" + '\n'.join(f"  when '{k}' then {v}" for k, v in LOG.items()) + "\nend, route_param = case target_type when 'User' then (select u.account_id::text from users u where u.id = l.target_id) when 'Appeal' then (select w.account_warning_id::text from appeals w where w.id = l.target_id) end, permalink = case target_type when 'Status' then (select s.uri from statuses s where s.id = l.target_id) end\nwhere human_identifier is null", True)])
once('4.0.15', 'index_featured_tags_on_account_id_and_tag_id', 'featured_tags', 'account_id', 'tag_id')
once('4.0.15', 'index_ip_blocks_on_ip', 'ip_blocks', 'ip')
first('4.0.15', 'users', row('invites', 'required', code="'r{{n}}'"))

# global_follow_recommendations is built on account_summaries: it goes before it and comes back behind it.
def around(version, state):
    text = open(os.path.join(os.environ['STATES'], state + '.sql')).read(); import re
    view = re.search(r"CREATE MATERIALIZED VIEW public\.global_follow_recommendations AS\n(.*?);", text, re.S)[1].replace('public.', ''); native = lambda name, doc, sql: part(name, doc, sql, True)
    edit(version, r"^(  - account-summaries-drop-materialized-view:)$", native('recommendations-go', 'Is built on account_summaries, which changes.', 'drop materialized view global_follow_recommendations').replace('$', '$$') + "$1")
    edit(version, r"\n(?=testdata:\n)", "\n" + (native('recommendations-come-back', 'The same view as before.', 'create materialized view global_follow_recommendations as\n' + view) + native('recommendations-index', 'Its index.', 'create unique index index_global_follow_recommendations_on_account_id on global_follow_recommendations using btree (account_id)')).replace('$', '$$'), 'account-summaries-create-materialized-view')

# A table that goes takes the sequence along that it owns, so the snippet that drops the sequence goes.
def no_drop(version): ANSWERS.setdefault(version, []).insert(0, [r"^(?![\s\S]*\n  - [\w-]+:\n[\s\S]*\n  - )[\s\S]*\n  - (?!encrypted-messages)[\w-]*-id-seq-drop-sequence:[\s\S]*$(?![\s\S])", ""])

# v4.2: what a user wishes moves from rows with YAML to one JSON; SQL reads the two shapes of YAML that Mastodon wrote, a word and a list of words.
WISHES = {'default_privacy': 'default_privacy', 'default_sensitive': 'web.default_sensitive', 'default_language': 'default_language', 'noindex': 'noindex', 'theme': 'theme', 'trends': 'web.trends', 'unfollow_modal': 'web.unfollow_modal', 'boost_modal': 'web.reblog_modal', 'delete_modal': 'web.delete_modal', 'auto_play_gif': 'web.auto_play', 'display_media': 'web.display_media', 'expand_spoilers': 'web.expand_content_warnings', 'reduce_motion': 'web.reduce_motion', 'disable_swiping': 'web.disable_swiping', 'show_application': 'show_application', 'system_font_ui': 'web.use_system_font', 'aggregate_reblogs': 'aggregate_reblogs', 'advanced_layout': 'web.advanced_layout', 'use_blurhash': 'web.use_blurhash', 'use_pending_items': 'web.use_pending_items', 'crop_images': 'web.crop_images', 'always_send_emails': 'always_send_emails'}
UNQUOTED = "trim(both chr(39) || '\"' from {})"
snippet('4.2.29', 'wishes-of-a-user', [('wishes-become-json', 'What a user wishes is in one value now.', "update users u set settings = coalesce((select jsonb_object_agg(name, case when word in ('true', 'false') then word::jsonb else to_jsonb(word) end)::text from (\n  select m.new as name, " + UNQUOTED.format("substring(s.value from '^--- ([^\\n]+)')") + " as word\n  from settings s join (values " + ', '.join(f"('{a}', '{b}')" for a, b in WISHES.items()) + ") m (old, new) on m.old = s.var\n  where s.thing_type = 'User' and s.thing_id = u.id\n  union all\n  select s.var || '.' || case l.pair[1] when 'trending_tag' then 'trends' else l.pair[1] end, " + UNQUOTED.format('l.pair[2]') + "\n  from settings s, regexp_matches(s.value, '^:?(\\w+): (\\S.*)$', 'gn') l (pair)\n  where s.var in ('notification_emails', 'interactions') and l.pair[1] <> 'digest' and s.thing_type = 'User' and s.thing_id = u.id\n) wish where word is not null and word not in ('', 'null', '~')), '{}')", True)], row('users', 'required', email="'wishes@example.com'"))

# v4.3: the tables of the encrypted messages go, and eight others come.
say('4.3.23', ["rename of", "n"])
# A row without the reference that is mandatory now goes, as Mastodon does it, in place of a value for it.
def gone(version): edit(version, r"^(      doc: )Fills the empty rows of the column (\w+)\.(\w+)\.\n      todo: Choose .*\n      do: update \w+ set \w+ = \? where \w+ is null$", "$1Removes the rows of $2 that have no $3.\n      do: delete from $2 where $3 is null")
gone('4.3.23')
POLICY = "insert into notification_policies (account_id, created_at, updated_at, for_not_following, for_not_followers, for_new_accounts, for_private_mentions, for_limited_accounts)\nselect account_id, now(), now(), case when settings::jsonb ->> 'interactions.must_be_following' = 'true' then 1 else 0 end, case when settings::jsonb ->> 'interactions.must_be_follower' = 'true' then 1 else 0 end, 0, case when settings::jsonb ->> 'interactions.must_be_following_dm' = 'true' then 1 else 0 end, 1\nfrom users\nwhere settings like '{%' and (coalesce(settings::jsonb ->> 'interactions.must_be_following_dm', 'false') <> 'true' or settings::jsonb ->> 'interactions.must_be_follower' = 'true' or settings::jsonb ->> 'interactions.must_be_following' = 'true')\non conflict do nothing"
snippet('4.3.23', 'policies', [('policy-of-a-user', 'What a user wants to be told moves out of the settings.', POLICY, True), ('scope-of-an-application', 'The right to read the own account has another name.', "update oauth_applications set scopes = replace(scopes, 'read:me', 'profile') where scopes like '%read:me%'", True), ('scope-of-a-token', 'The same for the keys that were given out.', "update oauth_access_tokens set scopes = replace(scopes, 'read:me', 'profile') where scopes like '%read:me%'", True), ('no-crypto-of-an-application', 'The right of the encrypted messages goes with them.', "update oauth_applications set scopes = trim(replace(scopes, 'crypto', '')) where scopes like '%crypto%'", True), ('no-crypto-of-a-token', 'The same for the keys.', "update oauth_access_tokens set scopes = trim(replace(scopes, 'crypto', '')) where scopes like '%crypto%'", True)])
around('4.3.23', 'v4.3.23'); no_drop('4.3.23')

once('4.3.23', 'index_custom_filter_statuses_on_status_id_and_custom_filter_id', 'custom_filter_statuses', 'status_id', 'custom_filter_id'); once('4.3.23', 'index_webauthn_credentials_on_user_id_and_nickname', 'webauthn_credentials', 'user_id', 'nickname'); once('4.3.23', 'index_account_aliases_on_account_id_and_uri', 'account_aliases', 'account_id', 'uri'); once('4.3.23', 'index_identities_on_uid_and_provider', 'identities', 'uid', 'provider')

# v4.4: rows without an owner go, and the settings of a user that were kept in the table of the settings.
say('4.4.33', ["rename of", "n"])
gone('4.4.33'); no_drop('4.4.33')
edit('4.4.33', r"^(  - settings-drop-index-settings-on-thing-type-and-thing-id-and-var:)$", part('settings-of-a-user-go', 'They are in the users since 4.2, see wishes-become-json.', "delete from settings where thing_type is not null and thing_id is not null") + "$1", 'index_settings_on_var')

# v4.5: three settings of the server and what a user wants of quotes; v4.6: the theme and a right more.
def setting(name, doc, var, old, new, values): return (name, doc, f"insert into settings (var, value, created_at, updated_at) select '{var}', case when value like '--- true%' then '{new[0]}' else '{new[1]}' end, now(), now() from settings where var = '{old}' and value <> ''\non conflict (var) do update set value = excluded.value", True)
yaml = lambda word: f"--- {word}' || chr(10) || '"
NAMES = 'abuse account accounts admin administration administrator admins help helpdesk instance mod moderator moderators mods owner root security server staff support webmaster'.split()
snippet('4.5.26', 'wishes-for-quotes', [('old-accounts-keep-their-address', 'A new account has a number in its address, an old one its name.', 'update accounts set id_scheme = 0', True), ('names-that-nobody-gets', 'The list comes with the release.', "insert into username_blocks (username, normalized_username, exact, created_at, updated_at) values " + ', '.join(f"('{n}', '{n}', {e}, now(), now())" for n, e in [(n, 'true') for n in NAMES] + [('mastodon', 'false'), ('mastadon', 'false')]) + " on conflict do nothing", True), ('no-mail-for-a-quote', 'Who wants no mail for a boost wants none for a quote.', "update users set settings = jsonb_set(settings::jsonb, '{notification_emails.quote}', 'false')::text where settings like '{%' and coalesce(settings::jsonb ->> 'notification_emails.quote', '') = '' and settings::jsonb -> 'notification_emails.reblog' = 'false' and settings::jsonb -> 'notification_emails.mention' = 'false'", True),
    ('nobody-quotes-a-private-post', 'Who writes for the followers is quoted by nobody.', "update users set settings = jsonb_set(settings::jsonb, '{default_quote_policy}', '\"nobody\"')::text where settings like '{%' and settings::jsonb ->> 'default_privacy' = 'private' and settings::jsonb ->> 'default_quote_policy' is distinct from 'nobody'", True),
    ('followers-quote-an-unlisted-post', 'An unlisted post is quoted by followers.', "update users set settings = jsonb_set(settings::jsonb, '{default_quote_policy}', '\"followers\"')::text where settings like '{%' and settings::jsonb ->> 'default_privacy' = 'unlisted' and settings::jsonb ->> 'default_quote_policy' is null", True),
    *[setting(v.replace('_', '-'), 'Follows the old setting of the preview.', v, 'timeline_preview', (yaml('public'), yaml('authenticated')), None) for v in ('local_live_feed_access', 'remote_live_feed_access', 'local_topic_feed_access', 'remote_topic_feed_access')],
    setting('landing-page', 'Follows the old setting of the trends.', 'landing_page', 'trends_as_landing_page', (yaml('trends'), yaml('about')), None)], row('accounts', 'required', username="'after_quotes'"))

# v4.6, as far as SQL reaches: the theme of a user becomes two settings.
snippet('4.6.16', 'themes', [('theme-of-the-server', 'Three themes are settings of the colours now.', "update settings set value = '--- default' || chr(10) where var = 'theme' and trim(both E'\\n' from value) in ('--- mastodon-light', '--- contrast', '--- system')", True),
    ('theme-of-a-user', 'The same for what a user chose.', "update users set settings = (settings::jsonb || case settings::jsonb ->> 'theme' when 'default' then '{\"web.color_scheme\": \"dark\", \"web.contrast\": \"auto\"}'::jsonb when 'contrast' then '{\"web.color_scheme\": \"dark\", \"web.contrast\": \"high\"}' when 'mastodon-light' then '{\"web.color_scheme\": \"light\", \"web.contrast\": \"auto\"}' else '{}' end || '{\"theme\": \"default\"}')::text where settings like '{%' and settings::jsonb ->> 'theme' in ('system', 'default', 'mastodon-light', 'contrast')", True),
    ('right-to-invite', 'Who may invite may also let in.', "update user_roles set permissions = permissions | (1 << 21) where permissions & (1 << 16) = 1 << 16", True)])

# v4.7: the two materialized views become tables, which the application fills; an address that is not there is null, and the unique index asks for it.
# Not here: the private keys go to the keypairs encrypted with a secret of the application. SQL cannot do that.
DROP = "  - global-follow-recommendations-drop-materialized-view:\n      doc: Removes the materialized view global_follow_recommendations.\n      native:\n        postgresql: drop materialized view global_follow_recommendations\n\n"
edit('4.7.10', '^' + DROP, ''); edit('4.7.10', r"^(  - account-summaries-drop-materialized-view:)$", DROP + "$1")
GOING = [(f"{t.replace('_', '-')}-{c.split('_')[0]}-of-an-account-that-goes", 'This key to the account does not cascade.', f"delete from {t} where {c} in (select a.id from accounts a where (a.domain is not null and a.uri is null) or (a.uri is not null and exists (select 1 from accounts older where older.uri = a.uri and older.id < a.id)))") for t, c in (('generated_annual_reports', 'account_id'), ('fasp_follow_recommendations', 'requesting_account_id'), ('fasp_follow_recommendations', 'recommended_account_id'), ('collection_items', 'account_id'), ('collections', 'account_id'))]
before('4.7.10', 'accounts-add-index-accounts-on-uri', ('no-address-is-null', 'An account of this server has no address of its own.', "update accounts set uri = null where uri = ''"), *GOING, ('account-without-an-address', 'An account of another server needs one.', 'delete from accounts where domain is not null and uri is null'), ('address-once', 'Of two accounts with one address the oldest stays.', 'delete from accounts where uri is not null and exists (select 1 from accounts older where older.uri = accounts.uri and older.id < accounts.id)'),
    ('deleted-by-the-user', 'Who deleted the own account is not suspended.', 'update accounts set requested_deletion_at = suspended_at, suspended_at = null, suspension_origin = null where domain is null and suspended_at is not null and not exists (select 1 from users u where u.account_id = accounts.id) and not exists (select 1 from canonical_email_blocks b where b.reference_account_id = accounts.id)'))

# v5.0: a relay belongs to the account with its address, what a provider can do gets a table, and the private key leaves the account, if the application has moved it.
edit('5.0.4', r"^  - relays-fill-account-id:\n(?:      .*\n)+", ''.join(part(*x) for x in [('relay-of-its-account', 'The account has the same inbox.', 'update relays set account_id = (select min(a.id) from accounts a where a.inbox_url = relays.inbox_url)'), ('address-of-a-relay', 'The address is the one of the account.', "update relays set uri = coalesce((select a.uri from accounts a where a.id = relays.account_id), '') where account_id is not null"), ('relay-of-nobody', 'A relay without an account does nothing.', 'delete from relays where account_id is null')]).rstrip('\n') + '\n')
once('5.0.4', 'index_relays_on_uri', 'relays', 'uri')
before('5.0.4', 'fasp-providers-drop-column-capabilities', ('capabilities-get-rows', 'What a provider can do moves out of the JSON.', "insert into fasp_capabilities (fasp_provider_id, name, version, enabled, created_at, updated_at) select p.id, c.value ->> 'id', c.value ->> 'version', coalesce((c.value -> 'enabled')::boolean, false), p.updated_at, p.updated_at from fasp_providers p, jsonb_array_elements(p.capabilities) c", True))
before('5.0.4', 'accounts-drop-column-private-key', ('keys-have-moved', 'The application encrypts the private keys into the keypairs, with 4.7. Nothing goes before that is done.', "do $keys$ begin if exists (select 1 from accounts a where a.domain is null and a.private_key is not null and not exists (select 1 from keypairs k where k.account_id = a.id)) then raise exception 'Private keys are left in accounts: run the migration of the keypairs of Mastodon 4.7 first.'; end if; end $keys$", True))

# the next release goes here

json.dump(ANSWERS, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'answers.json'), 'w'), indent=2, ensure_ascii=False)
