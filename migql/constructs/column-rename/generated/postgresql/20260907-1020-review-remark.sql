-- 20260907-1020-review-remark

-- part: rename
-- step 1 of 2
-- undo: do $migace$
-- undo: begin
-- undo:     if exists (select 1 from pg_attribute a where a.attrelid = 'review'::regclass and a.attname = 'remark' and a.attnum > 0 and not a.attisdropped)
-- undo:             and not exists (select 1 from pg_attribute a where a.attrelid = 'review'::regclass and a.attname = 'review_text' and a.attnum > 0 and not a.attisdropped) then
-- undo:         alter table review rename column remark to review_text;
-- undo:     end if;
-- undo: end
-- undo: $migace$
alter table review rename column review_text to remark;
-- step 2 of 2
do $migace$
declare
    v_old record;
    v_described text;
    v_each record;
    v_table regclass := 'review'::regclass;
    v_same name;
    v_wanted jsonb := '{}';
begin
    select a.attnum as number, format_type(a.atttypid, a.atttypmod) as type, a.attidentity <> '' as identity into v_old
    from pg_attribute a where a.attrelid = 'review'::regclass and a.attname = 'remark' and a.attnum > 0 and not a.attisdropped;
    execute 'create type pg_temp.migace_described as (described varchar(2000))';
    select format_type(a.atttypid, a.atttypmod) into v_described from pg_attribute a where a.attrelid = 'pg_temp.migace_described'::regclass and a.attname = 'described';
    drop type pg_temp.migace_described;
    if v_described <> v_old.type then
        raise exception 'column-rename review.review_text to remark: "new-column" gives the column the type %, and review_text has the type %. A rename copies the values as they are. Give the new column the type of the old one, and change the type in a part of its own.', v_described, v_old.type;
    end if;
    execute format('create temporary table %I (like %s)', 'review', v_table);
    if to_regclass('ix_review_remark') is null then
        create index migace_described on review (remark);
        v_wanted := v_wanted || jsonb_build_object('index ix_review_remark', (select i.indisunique::text || substring(pg_get_indexdef(i.indexrelid) from ' USING .*$') from pg_index i where i.indexrelid = 'pg_temp.migace_described'::regclass));
        drop index pg_temp.migace_described;
    end if;
    if to_regclass('ix_review_remark_lower') is null then
        create index migace_described on review (lower(remark)) where stars > 3;
        v_wanted := v_wanted || jsonb_build_object('index ix_review_remark_lower', (select i.indisunique::text || substring(pg_get_indexdef(i.indexrelid) from ' USING .*$') from pg_index i where i.indexrelid = 'pg_temp.migace_described'::regclass));
        drop index pg_temp.migace_described;
    end if;
    if not exists (select 1 from pg_constraint c where c.conrelid = v_table and c.conname = 'ck_review_remark') then
        alter table review add constraint migace_described check (remark <> '-');
        v_wanted := v_wanted || jsonb_build_object('check ck_review_remark', (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid = 'review'::regclass and c.conname = 'migace_described'));
        alter table review drop constraint migace_described;
    end if;
    execute format('drop table pg_temp.%I', 'review');
    -- What the column has under another name, the same but for the name, gets the name that the description wants. Nothing is built again for a name.
    select c.relname into v_same from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = v_table and not i.indisprimary and (v_old.number = any(i.indkey) or (coalesce(i.indexprs::text, '') || coalesce(i.indpred::text, '')) like '%:varattno ' || v_old.number || ' %') and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)
        and c.relname <> all(array['ix_review_remark', 'ix_review_remark_lower']::name[]) and i.indisunique::text || substring(pg_get_indexdef(i.indexrelid) from ' USING .*$') = v_wanted ->> 'index ix_review_remark' order by c.relname limit 1;
    if v_same is not null then
        execute format('alter index %I rename to %I', v_same, 'ix_review_remark');
    end if;
    select c.relname into v_same from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = v_table and not i.indisprimary and (v_old.number = any(i.indkey) or (coalesce(i.indexprs::text, '') || coalesce(i.indpred::text, '')) like '%:varattno ' || v_old.number || ' %') and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)
        and c.relname <> all(array['ix_review_remark', 'ix_review_remark_lower']::name[]) and i.indisunique::text || substring(pg_get_indexdef(i.indexrelid) from ' USING .*$') = v_wanted ->> 'index ix_review_remark_lower' order by c.relname limit 1;
    if v_same is not null then
        execute format('alter index %I rename to %I', v_same, 'ix_review_remark_lower');
    end if;
    select c.conname into v_same from pg_constraint c where c.conrelid = v_table and c.contype = 'c' and v_old.number = any(c.conkey) and c.conname <> all(array['uq_review_book_remark', 'ck_review_remark']::name[])
        and regexp_replace(pg_get_constraintdef(c.oid), ' NOT VALID$', '') = v_wanted ->> 'check ck_review_remark' order by c.conname limit 1;
    if v_same is not null then
        execute format('alter table %s rename constraint %I to %I', v_table, v_same, 'ck_review_remark');
    end if;
    select c.conname into v_same from pg_constraint c where c.conrelid = v_table and c.contype = 'u' and c.conname <> all(array['uq_review_book_remark', 'ck_review_remark']::name[])
        and not exists (select 1 from pg_constraint k where k.conrelid = v_table and k.conname = 'uq_review_book_remark')
        and (select array_agg(a.attname::text order by k.position) from unnest(c.conkey) with ordinality as k (attnum, position) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum)
            = array['book_id', 'remark']::text[] order by c.conname limit 1;
    if v_same is not null then
        execute format('alter table %s rename constraint %I to %I', v_table, v_same, 'uq_review_book_remark');
    end if;
    -- What the column has and the description does not name goes.
    for v_each in select c.conname from pg_constraint c where c.conrelid = 'review'::regclass and c.contype in ('u', 'c') and v_old.number = any(c.conkey)
            and c.conname <> all(array['uq_review_book_remark', 'ck_review_remark']::name[]) order by c.conname loop
        execute format('alter table %s drop constraint %I', 'review'::regclass, v_each.conname);
    end loop;
    for v_each in select i.indexrelid::regclass as index from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = 'review'::regclass and not i.indisprimary
            and (v_old.number = any(i.indkey) or (coalesce(i.indexprs::text, '') || coalesce(i.indpred::text, '')) like '%:varattno ' || v_old.number || ' %')
            and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)
            and c.relname <> all(array['ix_review_remark', 'ix_review_remark_lower']::name[]) order by c.relname loop
        execute format('drop index %s', v_each.index);
    end loop;
    -- What the description names and the column lacks is made.
    if to_regclass('ix_review_remark') is null then
        create index ix_review_remark on review (remark);
    end if;
    if not exists (select 1 from pg_constraint c where c.conrelid = 'review'::regclass and c.conname = 'uq_review_book_remark') then
        alter table review add constraint uq_review_book_remark unique (book_id, remark);
    end if;
    if not exists (select 1 from pg_constraint c where c.conrelid = 'review'::regclass and c.conname = 'ck_review_remark') then
        alter table review add constraint ck_review_remark check (remark <> '-');
    end if;
    if to_regclass('ix_review_remark_lower') is null then
        create index ix_review_remark_lower on review (lower(remark)) where stars > 3;
    end if;
    alter table review alter column remark set default '';
    alter table review alter column remark set not null;
end
$migace$;
