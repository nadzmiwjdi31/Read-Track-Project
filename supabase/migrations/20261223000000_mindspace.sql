-- MINDSPACE schema.
-- Every table is private to its owner through row-level security, and child rows
-- reference their parent by (id, user_id) so one account can never point at another's data.

create schema if not exists extensions;
create extension if not exists vector with schema extensions;

-- ───────────────────────── helpers ─────────────────────────

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- to_tsvector over arrays is only STABLE through array_to_string; generated columns need IMMUTABLE.
create or replace function public.join_text(parts text[]) returns text
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(pg_catalog.array_to_string(parts, ' '), '')
$$;

-- ───────────────────────── tables ─────────────────────────

create table public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  custom_subjects text[] not null default '{}',
  dashboard_widgets jsonb,
  -- Which model produced the stored vectors; vectors from different models are not comparable.
  embedding_model text,
  updated_at timestamptz not null default now()
);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 600),
  authors text[] not null default '{}',
  publisher text,
  -- ISO 8601, possibly partial: '1513', '2020-05', '2020-05-14'. Negative years for BCE.
  publication_date text check (publication_date ~ '^-?\d{1,4}(-\d{2}(-\d{2})?)?$'),
  publication_year int,
  category text not null default 'book' check (category in
    ('book','journal','paper','news','online','policy_brief','report','essay','podcast','video','note')),
  subject text,
  tags text[] not null default '{}',
  status text not null default 'want' check (status in
    ('want','reading','completed','paused','abandoned','reference')),
  progress int not null default 0 check (progress between 0 and 100),
  rating int check (rating between 1 and 5),
  notes text,
  main_arguments text,
  url text,
  isbn text,
  doi text,
  source_region text,
  perspective text,
  started_on date,
  finished_on date,
  cover_url text,
  cover_path text,
  file_path text,
  file_name text,
  file_mime text,
  file_size bigint,
  file_hash text,
  doc_status text not null default 'none' check (doc_status in ('none','processing','ready','no_text','failed')),
  doc_error text,
  doc_pages int,
  doc_chars int,
  embedding extensions.halfvec(384),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  fts tsvector generated always as (
    setweight(to_tsvector('english', title), 'A') ||
    setweight(to_tsvector('english', public.join_text(authors)), 'A') ||
    setweight(to_tsvector('english', public.join_text(tags) || ' ' || coalesce(subject, '') || ' ' || coalesce(publisher, '')), 'B') ||
    setweight(to_tsvector('english', left(coalesce(main_arguments, '') || ' ' || coalesce(notes, ''), 200000)), 'C')
  ) stored,
  unique (id, user_id)
);

create table public.chunks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  item_id uuid not null,
  idx int not null,
  page int,
  locator text,
  content text not null,
  embedding extensions.halfvec(384),
  fts tsvector generated always as (to_tsvector('english', content)) stored,
  unique (item_id, idx),
  foreign key (item_id, user_id) references public.items (id, user_id) on delete cascade
);

create table public.entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null default 'observation' check (kind in
    ('quotation','passage','observation','argument','question','reflection','opinion','research_idea','unfinished','daily')),
  title text,
  body text not null check (length(btrim(body)) > 0),
  open_questions text,
  topic text,
  tags text[] not null default '{}',
  item_id uuid,
  chunk_id uuid references public.chunks on delete set null,
  page_ref text,
  entry_date date not null default current_date,
  resolved boolean not null default false,
  embedding extensions.halfvec(384),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  fts tsvector generated always as (
    setweight(to_tsvector('english', coalesce(title, '') || ' ' || coalesce(topic, '') || ' ' || public.join_text(tags)), 'A') ||
    setweight(to_tsvector('english', left(body || ' ' || coalesce(open_questions, ''), 200000)), 'B')
  ) stored,
  unique (id, user_id),
  foreign key (item_id, user_id) references public.items (id, user_id) on delete set null (item_id)
);

-- Graph vertices that are not already a library item or a personal entry.
create table public.nodes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  type text not null check (type in ('concept','theory','person','event')),
  label text not null check (length(btrim(label)) between 1 and 200),
  label_key text generated always as (lower(btrim(label))) stored,
  description text,
  origin text not null default 'user' check (origin in ('user','ai')),
  embedding extensions.halfvec(384),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  fts tsvector generated always as (to_tsvector('english', label || ' ' || coalesce(description, ''))) stored,
  unique (id, user_id),
  unique (user_id, label_key)
);

create table public.ai_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  task text not null,
  model text not null,
  scope jsonb not null default '{}',
  input_tokens int not null default 0,
  cached_tokens int not null default 0,
  output_tokens int not null default 0,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

-- Stored relationships. `origin` never changes: an AI suggestion the reader accepts
-- stays recorded as an AI suggestion that was confirmed.
create table public.edges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  source_type text not null check (source_type in ('item','entry','node')),
  source_id uuid not null,
  target_type text not null check (target_type in ('item','entry','node')),
  target_id uuid not null,
  relation text not null default 'related to' check (length(relation) between 1 and 200),
  origin text not null default 'user' check (origin in ('user','ai')),
  status text not null default 'confirmed' check (status in ('suggested','confirmed','rejected')),
  strength text check (strength in ('weak','moderate','strong')),
  rationale text,
  evidence jsonb not null default '[]',
  run_id uuid references public.ai_runs on delete set null,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  check (not (source_type = target_type and source_id = target_id)),
  check (origin = 'ai' or status <> 'suggested'),
  unique (user_id, source_type, source_id, target_type, target_id, relation)
);

create table public.analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  item_id uuid not null,
  section text not null check (section in
    ('summary','arguments','concepts','quotations','assumptions','methodology','questions','connections')),
  content jsonb not null,
  coverage jsonb not null default '{}',
  model text not null,
  run_id uuid references public.ai_runs on delete set null,
  created_at timestamptz not null default now(),
  unique (item_id, section),
  foreign key (item_id, user_id) references public.items (id, user_id) on delete cascade
);

create table public.insights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in
    ('weekly','ideology','bias','contradiction','blind_spot','counterargument','profile','evolution','recommendation','development')),
  title text not null,
  body text not null,
  strength text check (strength in ('weak','moderate','strong')),
  topic text,
  payload jsonb not null default '{}',
  evidence jsonb not null default '[]',
  status text not null default 'active' check (status in ('active','dismissed','accepted')),
  user_response text,
  run_id uuid references public.ai_runs on delete set null,
  created_at timestamptz not null default now()
);

create table public.chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  item_id uuid,
  title text not null default 'New conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (item_id, user_id) references public.items (id, user_id) on delete cascade
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  chat_id uuid not null,
  role text not null check (role in ('user','assistant')),
  content text not null,
  citations jsonb not null default '[]',
  scope jsonb not null default '{}',
  created_at timestamptz not null default clock_timestamp(),
  foreign key (chat_id, user_id) references public.chats (id, user_id) on delete cascade
);

create table public.objectives (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 400),
  description text,
  overview text,
  run_id uuid references public.ai_runs on delete set null,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.objective_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  objective_id uuid not null,
  position int not null default 0,
  stage text,
  kind text not null default 'book' check (kind in ('book','article','paper','report','question')),
  title text not null,
  author text,
  year text,
  why text,
  origin text not null default 'user' check (origin in ('user','ai')),
  -- For AI-proposed works: was the title found in a public catalogue?
  verification jsonb,
  item_id uuid,
  done boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (objective_id, user_id) references public.objectives (id, user_id) on delete cascade,
  foreign key (item_id, user_id) references public.items (id, user_id) on delete set null (item_id)
);

-- ───────────────────────── indexes ─────────────────────────

create index items_user_created on public.items (user_id, created_at desc);
create unique index items_user_hash on public.items (user_id, file_hash) where file_hash is not null;
create index items_fts on public.items using gin (fts);
create index chunks_item on public.chunks (item_id, idx);
create index chunks_user on public.chunks (user_id);
create index chunks_pending on public.chunks (user_id, item_id) where embedding is null;
create index chunks_fts on public.chunks using gin (fts);
create index chunks_vec on public.chunks using hnsw (embedding extensions.halfvec_cosine_ops);
create index entries_user_date on public.entries (user_id, entry_date desc);
create index entries_item on public.entries (item_id);
create index entries_chunk on public.entries (chunk_id);
create index entries_fts on public.entries using gin (fts);
create index edges_user on public.edges (user_id, status);
create index edges_source on public.edges (source_id);
create index edges_target on public.edges (target_id);
create index insights_user on public.insights (user_id, kind, status, created_at desc);
create index messages_chat on public.messages (chat_id, created_at);
create index chats_user on public.chats (user_id, updated_at desc);
create index steps_objective on public.objective_steps (objective_id, position);
create index runs_user on public.ai_runs (user_id, created_at desc);

-- ───────────────────────── triggers ─────────────────────────

create trigger items_touch before update on public.items for each row execute function public.touch_updated_at();
create trigger entries_touch before update on public.entries for each row execute function public.touch_updated_at();
create trigger chats_touch before update on public.chats for each row execute function public.touch_updated_at();

-- Edges are polymorphic, so referential integrity is enforced here instead of by foreign keys.
create or replace function public.check_edge_endpoints() returns trigger
language plpgsql set search_path = '' as $$
declare
  t text; i uuid; ok boolean;
begin
  for t, i in values (new.source_type, new.source_id), (new.target_type, new.target_id) loop
    ok := case t
      when 'item'  then exists (select 1 from public.items   where id = i and user_id = new.user_id)
      when 'entry' then exists (select 1 from public.entries where id = i and user_id = new.user_id)
      else              exists (select 1 from public.nodes   where id = i and user_id = new.user_id)
    end;
    if not ok then
      raise foreign_key_violation using message = format('edge endpoint %s %s does not exist', t, i);
    end if;
  end loop;
  return new;
end $$;
create trigger edges_endpoints before insert or update of source_type, source_id, target_type, target_id
  on public.edges for each row execute function public.check_edge_endpoints();

create or replace function public.drop_edges_of() returns trigger
language plpgsql set search_path = '' as $$
begin
  delete from public.edges
   where user_id = old.user_id
     and ((source_type = tg_argv[0] and source_id = old.id) or (target_type = tg_argv[0] and target_id = old.id));
  return old;
end $$;
create trigger items_edges   after delete on public.items   for each row execute function public.drop_edges_of('item');
create trigger entries_edges after delete on public.entries for each row execute function public.drop_edges_of('entry');
create trigger nodes_edges   after delete on public.nodes   for each row execute function public.drop_edges_of('node');

-- ───────────────────────── row-level security ─────────────────────────

do $$
declare t text;
begin
  foreach t in array array['user_settings','items','chunks','entries','nodes','ai_runs','edges','analyses',
                           'insights','chats','messages','objectives','objective_steps'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "owner only" on public.%I for all to authenticated
                      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- ───────────────────────── hybrid search ─────────────────────────
-- Merges two rankings, by meaning (vectors) and by words, with reciprocal rank fusion.
-- Runs as the caller, so row-level security applies to every row it can see.

-- Share of the given words (0 to 1) that a record contains.
create or replace function public.word_cover(doc tsvector, words tsquery[]) returns real
language sql immutable parallel safe set search_path = '' as $$
  select case when pg_catalog.cardinality(words) = 0 then 0
    else (select count(*) from unnest(words) w where doc @@ w)::real / pg_catalog.cardinality(words) end
$$;

create or replace function public.search_knowledge(
  q text,
  qvec text default null,              -- '[0.1,0.2,…]' or null for keyword-only search
  kinds text[] default array['item','chunk','entry','node'],
  f_subject text default null,
  f_author text default null,
  f_category text default null,
  f_from date default null,
  f_to date default null,
  f_item uuid default null,
  max_results int default 40
) returns table (
  ref_type text, ref_id uuid, item_id uuid, title text, authors text[], category text, subject text,
  entry_kind text, body text, page int, locator text, dated date, is_demo boolean,
  similarity real, keyword real, score real
)
language plpgsql stable security invoker set search_path = public, extensions as $$
declare
  tsq tsquery;
  words tsquery[];
  v halfvec(384) := case when qvec is null then null else qvec::halfvec(384) end;
  pool int := greatest(max_results * 2, 60);
  on_items boolean := f_subject is not null or f_category is not null or f_author is not null or f_item is not null;
begin
  -- Natural-language questions rarely contain every word of a relevant passage: match on any
  -- meaningful word, and weigh a match by the share of the question's words it contains.
  tsq := nullif(replace(plainto_tsquery('english', coalesce(q, ''))::text, '&', '|'), '')::tsquery;
  words := array(select quote_literal(w)::tsquery from unnest(tsvector_to_array(to_tsvector('english', coalesce(q, '')))) w);
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);

  return query
  with
  it as (
    select i.* from items i
    where (f_subject is null or i.subject = f_subject)
      and (f_category is null or i.category = f_category)
      and (f_author is null or exists (select 1 from unnest(i.authors) a where lower(a) = lower(f_author)))
      and (f_item is null or i.id = f_item)
  ),
  -- Passages can number in the hundreds of thousands, so candidates come from the two indexes.
  c_ids as (
    (select c.id from chunks c
      where v is not null and 'chunk' = any(kinds) and c.embedding is not null and (not on_items or c.item_id in (select it.id from it))
      order by c.embedding <=> v limit pool)
    union
    (select c.id from chunks c
      where tsq is not null and 'chunk' = any(kinds) and c.fts @@ tsq and (not on_items or c.item_id in (select it.id from it))
      order by word_cover(c.fts, words) desc, ts_rank_cd(c.fts, tsq, 1) desc limit pool)
  ),
  found as (
    select 'chunk'::text rt, c.id rid, i.id iid, i.title t, i.authors au, i.category cat, i.subject subj, null::text ek,
           c.content b, c.page pg, c.locator loc, i.created_at::date d, i.is_demo dm, c.embedding em, c.fts f
    from c_ids join chunks c on c.id = c_ids.id join items i on i.id = c.item_id
    union all
    select 'entry', e.id, e.item_id, coalesce(e.title, i.title), i.authors, i.category, i.subject, e.kind,
           e.body || coalesce(E'\n\nOpen questions: ' || nullif(e.open_questions, ''), ''), null, e.page_ref, e.entry_date, e.is_demo, e.embedding, e.fts
    from entries e left join items i on i.id = e.item_id
    where 'entry' = any(kinds) and (not on_items or e.item_id in (select it.id from it))
    union all
    select 'item', it.id, it.id, it.title, it.authors, it.category, it.subject, null,
           coalesce(nullif(it.main_arguments, ''), nullif(it.notes, ''), ''), null, null, it.created_at::date, it.is_demo, it.embedding, it.fts
    from it where 'item' = any(kinds)
    union all
    select 'node', n.id, null, n.label, null, n.type, null, null, coalesce(n.description, ''), null, null, n.created_at::date, n.is_demo, n.embedding, n.fts
    from nodes n where 'node' = any(kinds) and not on_items and f_from is null and f_to is null
  ),
  scored as (
    select f.*, case when v is null or f.em is null then null else (1 - (f.em <=> v))::real end sm,
           word_cover(f.f, words) kw, case when tsq is null then 0 else ts_rank_cd(f.f, tsq, 1) end kr
    from found f
    where (f_from is null or f.d >= f_from) and (f_to is null or f.d <= f_to)
  ),
  -- Ranked together, not per type, so a weak note cannot tie with a strong passage.
  ranked as (
    select s.*, row_number() over (order by s.sm desc nulls last) rv, row_number() over (order by s.kw desc, s.kr desc) rk
    from scored s
    where s.sm is not null or s.kw > 0
  )
  select r.rt, r.rid, r.iid, r.t, r.au, r.cat, r.subj, r.ek, r.b, r.pg, r.loc, r.d, r.dm, r.sm, r.kw,
         (case when r.sm is null then 0 else 1.0 / (20 + r.rv) end + r.kw / (20 + r.rk))::real sc
  from ranked r
  order by sc desc
  limit max_results;
end $$;

revoke all on function public.search_knowledge, public.word_cover from public, anon;
grant execute on function public.search_knowledge, public.word_cover to authenticated;

-- ───────────────────────── storage ─────────────────────────
-- One private bucket. Files live under '<user id>/…' and only that user can reach them.

insert into storage.buckets (id, name, public) values ('documents', 'documents', false)
on conflict (id) do nothing;

create policy "documents: owner only" on storage.objects for all to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
