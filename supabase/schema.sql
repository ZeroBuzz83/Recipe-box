-- Recipe box: tables and privacy rules. Run once on an empty Supabase project.
-- Then add yourself: insert into public.members values ('you@example.com', true, now(), 60);

-- recipe_box_schema
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- who may use the app while it is invite-only
create table public.members (
  email text primary key check (email = lower(email) and length(email) <= 254),
  is_admin boolean not null default false,
  added_at timestamptz not null default now()
);
create table private.settings (id boolean primary key default true check (id), open_to_all boolean not null default false);
insert into private.settings default values;

create function private.is_member() returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    (select open_to_all from private.settings)
    or exists (select 1 from public.members m where m.email = lower(auth.jwt() ->> 'email')))
$$;
create function private.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from public.members m where m.is_admin and m.email = lower(auth.jwt() ->> 'email'))
$$;
revoke all on function private.is_member(), private.is_admin() from public;
grant execute on function private.is_member(), private.is_admin() to authenticated;

create table public.books (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(title) between 1 and 60),
  created_at timestamptz not null default now()
);

create function private.recipe_photos(d jsonb) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(p), '{}') from (
    select d ->> 'photo' as p
    union all
    select x.value from jsonb_array_elements(case when jsonb_typeof(d -> 'steps') = 'array' then d -> 'steps' else '[]' end) s,
      jsonb_array_elements_text(case when jsonb_typeof(s.value -> 'ph') = 'array' then s.value -> 'ph' else '[]' end) x
  ) q where p <> ''
$$;
grant execute on function private.recipe_photos(jsonb) to authenticated;

create table public.recipes (
  id text primary key check (id ~ '^r[a-z0-9]{5,20}$'),
  owner uuid not null default auth.uid() references public.books(user_id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 200000),
  published boolean not null default false,
  photos text[] generated always as (private.recipe_photos(data)) stored,
  updated_at timestamptz not null default now()
);
create index recipes_owner on public.recipes(owner);
create index recipes_published on public.recipes(owner) where published;
create index recipes_photos on public.recipes using gin(photos) where published;

-- menu, cooking progress, own ingredient weights
create table public.user_state (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key text not null check (key ~ '^[a-zA-Z0-9-]{1,40}$'),
  value jsonb not null check (octet_length(value::text) <= 200000),
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.members enable row level security;
alter table public.books enable row level security;
alter table public.recipes enable row level security;
alter table public.user_state enable row level security;
alter table private.settings enable row level security;

revoke all on public.members, public.books, public.recipes, public.user_state from anon, authenticated;
grant select, insert, delete on public.members to authenticated;
grant select, insert, update, delete on public.books, public.recipes, public.user_state to authenticated;

create policy "see own membership, admins see all" on public.members for select to authenticated
  using (email = lower((select auth.jwt()) ->> 'email') or (select private.is_admin()));
create policy "admins invite" on public.members for insert to authenticated with check ((select private.is_admin()) and not is_admin);
create policy "admins remove" on public.members for delete to authenticated using ((select private.is_admin()) and not is_admin);

create policy "members read books" on public.books for select to authenticated using ((select private.is_member()));
create policy "create own book" on public.books for insert to authenticated with check (user_id = (select auth.uid()) and (select private.is_member()));
create policy "rename own book" on public.books for update to authenticated using (user_id = (select auth.uid()) and (select private.is_member())) with check (user_id = (select auth.uid()));
create policy "delete own book" on public.books for delete to authenticated using (user_id = (select auth.uid()));

create policy "read own or published" on public.recipes for select to authenticated using ((select private.is_member()) and (published or owner = (select auth.uid())));
create policy "add own" on public.recipes for insert to authenticated with check (owner = (select auth.uid()) and (select private.is_member()));
create policy "change own" on public.recipes for update to authenticated using (owner = (select auth.uid()) and (select private.is_member())) with check (owner = (select auth.uid()));
create policy "delete own" on public.recipes for delete to authenticated using (owner = (select auth.uid()));

create policy "own state" on public.user_state for all to authenticated using (user_id = (select auth.uid()) and (select private.is_member())) with check (user_id = (select auth.uid()) and (select private.is_member()));

-- photos: private bucket, path is <user id>/<name>.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('photos', 'photos', false, 5242880, array['image/jpeg']);

create function private.photo_published(n text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.recipes r where r.published and r.photos @> array[n] and r.owner::text = split_part(n, '/', 1))
$$;
revoke all on function private.photo_published(text) from public;
grant execute on function private.photo_published(text) to authenticated;

create policy "see own or published photos" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (select private.is_member()) and ((storage.foldername(name))[1] = (select auth.uid())::text or private.photo_published(name)));
create policy "add own photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (select private.is_member()) and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "delete own photos" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- my_access
create function public.my_access() returns json language sql stable security invoker set search_path = '' as $$
  select json_build_object('member', private.is_member(), 'admin', private.is_admin())
$$;
revoke all on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated;

-- photo_reading_limits
-- readings per calendar month (UTC). 0 = photo reading is off for that person.
alter table public.members add column scan_limit int not null default 0 check (scan_limit between 0 and 200);
update public.members set scan_limit = 60 where is_admin;
alter table private.settings add column scan_total int not null default 100 check (scan_total >= 0);

create table private.scans (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
create index scans_at on private.scans(at);
create index scans_user on private.scans(user_id, at);
alter table private.scans enable row level security;

create function private.scans_left(p_user uuid, p_email text) returns int language sql stable security definer set search_path = '' as $$
  select greatest(0, least(
    coalesce((select scan_limit from public.members where email = lower(p_email)), 0)
      - (select count(*) from private.scans where user_id = p_user and at >= date_trunc('month', now(), 'UTC')),
    (select scan_total from private.settings) - (select count(*) from private.scans where at >= date_trunc('month', now(), 'UTC'))
  ))::int
$$;
revoke all on function private.scans_left(uuid, text) from public;

-- Only the read-recipe function (service_role) may take or give back a reading.
create function public.claim_scan(p_user uuid, p_email text) returns bigint language plpgsql security definer set search_path = '' as $$
declare r bigint;
begin
  perform pg_advisory_xact_lock(724001);
  if private.scans_left(p_user, p_email) < 1 then return null; end if;
  insert into private.scans(user_id) values (p_user) returning id into r;
  return r;
end $$;
create function public.release_scan(p_id bigint) returns void language sql security definer set search_path = '' as $$ delete from private.scans where id = p_id $$;
revoke all on function public.claim_scan(uuid, text), public.release_scan(bigint) from public, anon, authenticated;
grant execute on function public.claim_scan(uuid, text), public.release_scan(bigint) to service_role;

create function private.my_scans_left() returns int language sql stable security definer set search_path = '' as $$
  select private.scans_left(auth.uid(), auth.jwt() ->> 'email')
$$;
revoke all on function private.my_scans_left() from public;
grant execute on function private.my_scans_left() to authenticated;
create or replace function public.my_access() returns json language sql stable security invoker set search_path = '' as $$
  select json_build_object('member', private.is_member(), 'admin', private.is_admin(), 'scans', private.my_scans_left())
$$;

grant update (scan_limit) on public.members to authenticated;
create policy "admins set limits" on public.members for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- my_access_scan_on
create or replace function public.my_access() returns json language sql stable security invoker set search_path = '' as $$
  select json_build_object('member', private.is_member(), 'admin', private.is_admin(), 'scans', private.my_scans_left(),
    'scan_on', exists (select 1 from public.members m where m.email = lower(auth.jwt() ->> 'email') and m.scan_limit > 0))
$$;
