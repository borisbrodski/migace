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
def edit(version, pattern, text): ANSWERS.setdefault(version, []).append([pattern, text])
def say(version, *pairs): ANSWERS[version + '?'] = [list(p) for p in pairs] + [["\\[[yY]/[nN]\\]", "y"]]
def before(version, old, *parts): edit(version, f"^(  - {old}:)$", ''.join(part(*p) for p in parts).replace('$', '$$') + "$1")
def row(table, fill, **values): return f"  - table: {table}\n    fill: {fill}\n" + (("    row: { " + ', '.join(f"{k}: {v}" for k, v in values.items()) + " }\n") if values else '')

# A unique column with "default ''": each made-up row of its table collides with the one before, so it gets a value of its own, in every release.
def unique(table, column): ANSWERS.setdefault('*', []).extend([[f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: \\w+\\n)(?!    row)", f"$1    row: {{ {column}: 'r{{{{n}}}}' }}\n"], [f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: \\w+\\n    row: {{ )(?!.*{column}:)", f"$1{column}: 'r{{{{n}}}}', "]])
for t, c in (('accounts', 'username'), ('admin_server_checks', 'key'), ('canonical_email_blocks', 'canonical_email_hash'), ('custom_emojis', 'shortcode'), ('domain_allows', 'domain'), ('domain_blocks', 'domain'), ('email_domain_blocks', 'domain'), ('fasp_providers', 'base_url'), ('identities', 'uid'), ('invites', 'code'), ('moderation_suggestions', 'target_key'), ('oauth_access_grants', 'token'), ('oauth_access_tokens', 'token'), ('oauth_applications', 'uid'), ('preview_card_providers', 'domain'), ('preview_cards', 'url'), ('relays', 'uri'), ('settings', 'var'), ('site_uploads', 'var'), ('software_deprecations', 'branch'), ('software_updates', 'version'), ('tags', 'name'), ('unavailable_domains', 'domain'), ('username_blocks', 'username'), ('users', 'email'), ('webhooks', 'url')): unique(t, c)

# A type for which MIG-Ace makes no value: the full row names one.
def value(table, column, text): ANSWERS.setdefault('*', []).extend([[f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: all\\n)(?!    row)", f"$1    row: {{ {column}: {text} }}\n"], [f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: all\\n    row: {{ )(?!.*{column}:)", f"$1{column}: {text}, "]])
for t, c in (('users', 'sign_up_ip'), ('session_activations', 'ip'), ('login_activities', 'ip'), ('ip_blocks', 'ip')): value(t, c, "'127.0.0.1'")
# An optional column with a unique index has the same made-up value in the full row of each release.
for t, c in (('collection_items', 'approval_uri'), ('collection_items', 'uri'), ('collections', 'uri'), ('conversations', 'uri'), ('custom_emoji_categories', 'name'), ('email_subscriptions', 'confirmation_token'), ('keypairs', 'uri'), ('media_attachments', 'shortcode'), ('oauth_access_tokens', 'refresh_token'), ('quotes', 'activity_uri'), ('statuses', 'uri'), ('users', 'confirmation_token'), ('users', 'reset_password_token')): value(t, c, "'r{{n}}'")

# The full row of a table refers to one that has no row in the baseline yet.
def first(version, table, needs, fill='all'): edit(version, f"^(  - table: {table}\\n(?:    as: \\w+\\n)?    fill: {fill}\\n)", needs.replace('$', '$$') + "$1")

# v4.0: the words of a filter move to a table of their own, and the rights of a user to a role.
say('4.0.15', ["rename of admin_action_logs.recorded_changes", "n"])
before('4.0.15', 'custom-filters-drop-column-whole-word', ('words-of-the-filters', 'The word of a filter moves to the table of its words.', 'insert into custom_filter_keywords (id, custom_filter_id, keyword, whole_word, created_at, updated_at) select id, id, phrase, whole_word, created_at, updated_at from custom_filters'), ('number-of-the-words', 'The next word gets a number behind the copied ones.', "select setval('custom_filter_keywords_id_seq', max(id)::bigint) from custom_filter_keywords having max(id) >= 1", True), ('action-of-the-filters', 'A filter that takes posts away has the action 1.', 'update custom_filters set action = 1 where irreversible = true'))
snippet('4.0.15', 'roles', [('everybody', 'The role of everybody.', "insert into user_roles (id, permissions, created_at, updated_at) values (-99, 65536, current_timestamp, current_timestamp)"), *[(f'role-{n.lower()}', 'A role that comes with the release.', f"insert into user_roles (name, position, highlighted, permissions, created_at, updated_at) values ('{n}', {p}, true, {r}, current_timestamp, current_timestamp)") for n, p, r in (('Moderator', 10, 1308), ('Admin', 100, 983036), ('Owner', 1000, 1))], ('owners', 'An administrator becomes an owner.', "update users set role_id = (select id from user_roles where name = 'Owner') where admin = true"), ('moderators', 'A moderator gets that role.', "update users set role_id = (select id from user_roles where name = 'Moderator') where moderator = true")], row('users', 'required'))
first('4.0.15', 'users', row('invites', 'required', code="'r{{n}}'"))

# the next release goes here

json.dump(ANSWERS, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'answers.json'), 'w'), indent=2, ensure_ascii=False)
