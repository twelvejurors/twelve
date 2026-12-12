-- Twelve: schema, row level security and server logic.
-- Run this whole file once in the Supabase SQL Editor.

-- ---------------------------------------------------------------- tables

create table public.players (
  id      uuid primary key references auth.users (id) on delete cascade,
  name    text not null check (char_length(name) between 1 and 24 and name = btrim(name)),
  ig      text check (ig ~ '^[A-Za-z0-9._]{1,30}$'),
  x       text check (x  ~ '^[A-Za-z0-9._]{1,30}$'),
  sc      text check (sc ~ '^[A-Za-z0-9._]{1,30}$'),
  tt      text check (tt ~ '^[A-Za-z0-9._]{1,30}$'),
  record  int not null default 0,
  best    int not null default 0,
  played  int not null default 0,
  seen    text[] not null default '{}',
  created_at timestamptz not null default now(),
  constraint players_one_social check (ig is not null or x is not null or sc is not null)
);

create table public.cases (
  id   text primary key,
  data jsonb not null
);

create table public.answers (
  case_id     text primary key references public.cases (id) on delete cascade,
  verdict     text not null check (verdict in ('guilty', 'not_guilty')),
  explanation text not null default ''
);

create table public.rooms (
  id         uuid primary key default gen_random_uuid(),
  case_id    text not null references public.cases (id) on delete cascade,
  size       int  not null check (size between 1 and 12),
  status     text not null default 'open' check (status in ('open', 'deliberating', 'done')),
  correct    boolean,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  closed_at  timestamptz
);
create index rooms_open_idx on public.rooms (case_id, created_at) where status = 'open';

create table public.seats (
  room_id   uuid not null references public.rooms (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  vote      text check (vote in ('guilty', 'not_guilty')),
  final     boolean not null default false,
  scored    boolean not null default false,
  "left"    boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (room_id, player_id)
);
create index seats_player_idx on public.seats (player_id) where not "left";

create table public.messages (
  id         bigint generated always as identity primary key,
  room_id    uuid not null references public.rooms (id) on delete cascade,
  player_id  uuid not null references public.players (id) on delete cascade,
  text       text not null check (char_length(text) between 1 and 500),
  created_at timestamptz not null default now()
);
create index messages_room_idx on public.messages (room_id, created_at);

create table public.settings (
  id        int primary key default 1 check (id = 1),
  jury_size int not null default 12 check (jury_size between 1 and 12)
);
insert into public.settings (id, jury_size) values (1, 12);

-- ------------------------------------------------- privileges and RLS

alter table public.players  enable row level security;
alter table public.cases    enable row level security;
alter table public.answers  enable row level security;
alter table public.rooms    enable row level security;
alter table public.seats    enable row level security;
alter table public.messages enable row level security;
alter table public.settings enable row level security;

revoke all on public.players, public.cases, public.answers, public.rooms,
              public.seats, public.messages, public.settings
  from anon, authenticated;

grant select on public.players, public.cases, public.rooms, public.seats,
                public.messages, public.settings
  to anon, authenticated;

-- Column-level grants: these are the only columns a browser can ever write.
grant update (name, ig, x, sc, tt)       on public.players  to authenticated;
grant update (vote, final, "left")       on public.seats    to authenticated;
grant insert (room_id, player_id, text)  on public.messages to authenticated;

create policy players_read on public.players for select using (true);
create policy players_edit on public.players for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy cases_read on public.cases for select using (true);

-- answers: RLS on, no policy, no grant. Only the service role and the
-- SECURITY DEFINER functions below can read it.

create policy rooms_read on public.rooms for select using (true);

create policy seats_read on public.seats for select using (true);
create policy seats_edit on public.seats for update to authenticated
  using (player_id = (select auth.uid())) with check (player_id = (select auth.uid()));

create policy messages_read on public.messages for select using (true);
create policy messages_write on public.messages for insert to authenticated
  with check (
    player_id = (select auth.uid())
    and exists (
      select 1 from public.seats s
      where s.room_id = messages.room_id
        and s.player_id = (select auth.uid())
        and not s."left"
    )
  );

create policy settings_read on public.settings for select using (true);

-- ------------------------------------------------------- juror card

create or replace function public.clean_handle(h text) returns text
language sql immutable as $$
  select nullif(regexp_replace(btrim(coalesce(h, '')), '^@', ''), '')
$$;

create or replace function public.save_card(
  p_name text, p_ig text default null, p_x text default null,
  p_sc text default null, p_tt text default null
) returns public.players
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  row public.players;
begin
  if uid is null then raise exception 'Not signed in.'; end if;
  insert into players (id, name, ig, x, sc, tt)
  values (uid, btrim(coalesce(p_name, '')), clean_handle(p_ig), clean_handle(p_x),
          clean_handle(p_sc), clean_handle(p_tt))
  on conflict (id) do update
    set name = excluded.name, ig = excluded.ig, x = excluded.x,
        sc = excluded.sc, tt = excluded.tt
  returning * into row;
  return row;
end $$;

-- ------------------------------------------------------ taking a seat

create or replace function public.join_next_case() returns uuid
language plpgsql security definer set search_path = public as $$
declare
  uid   uuid := auth.uid();
  p     players;
  cid   text;
  rid   uuid;
  rsize int;
  n     int;
begin
  if uid is null then raise exception 'Not signed in.'; end if;

  -- Locks the player row: two clicks from the same player run one at a time.
  select * into p from players where id = uid for update;
  if not found then raise exception 'Fill in your juror card first.'; end if;

  -- Already seated on a case that is still running: stay there.
  select s.room_id into rid
  from seats s join rooms r on r.id = s.room_id
  where s.player_id = uid and not s."left" and r.status <> 'done'
  limit 1;
  if rid is not null then return rid; end if;

  update seats set "left" = true where player_id = uid and not "left";

  select c.id into cid from cases c
  where c.id <> all (p.seen)
  order by c.id limit 1;
  if cid is null then return null; end if;   -- every case has been heard

  -- One joiner at a time per case, so a room can never be over-filled.
  perform pg_advisory_xact_lock(hashtext('twelve:' || cid));

  select r.id, r.size into rid, rsize
  from rooms r
  where r.case_id = cid and r.status = 'open'
    and (select count(*) from seats s where s.room_id = r.id and not s."left") < r.size
  order by r.created_at
  limit 1
  for update;

  if rid is null then
    select jury_size into rsize from settings where id = 1;
    insert into rooms (case_id, size) values (cid, coalesce(rsize, 12))
    returning id, size into rid, rsize;
  end if;

  insert into seats (room_id, player_id) values (rid, uid)
  on conflict (room_id, player_id) do update
    set "left" = false, vote = null, final = false, joined_at = now();

  select count(*) into n from seats where room_id = rid and not "left";
  if n >= rsize then
    delete from seats where room_id = rid and "left";
    update rooms set status = 'deliberating', started_at = now() where id = rid;
  end if;

  return rid;
end $$;

-- --------------------------------------------------------- the verdict

-- Closes a room when every seat is final and all votes are equal.
create or replace function public.check_room(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r      rooms;
  total  int;
  finals int;
  kinds  int;
  v      text;
  ok     boolean;
begin
  -- Row lock: two jurors locking at the same instant are handled in turn,
  -- and the second one sees the first one's committed seat.
  select * into r from rooms where id = rid for update;
  if not found or r.status <> 'deliberating' then return; end if;

  select count(*), count(*) filter (where final and vote is not null),
         count(distinct vote), min(vote)
    into total, finals, kinds, v
  from seats where room_id = rid;

  if total = 0 or finals < total or kinds <> 1 then return; end if;  -- not unanimous yet

  select (a.verdict = v) into ok from answers a where a.case_id = r.case_id;
  if ok is null then raise exception 'This case has no answer on file. Run the seed.'; end if;

  update rooms set status = 'done', correct = ok, closed_at = now() where id = rid;

  update players p
  set record = case when ok then p.record + 1 else 0 end,
      best   = greatest(p.best, case when ok then p.record + 1 else 0 end),
      played = p.played + 1,
      seen   = case when r.case_id = any (p.seen) then p.seen
                    else array_append(p.seen, r.case_id) end
  where p.id in (select player_id from seats where room_id = rid);

  update seats set scored = true where room_id = rid;
end $$;

-- Rules for what a browser may do to its own seat.
-- Skipped for the server functions above and for the service role.
create or replace function public.seats_guard() returns trigger
language plpgsql set search_path = public as $$
declare st text;
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;

  select status into st from rooms where id = new.room_id;

  if old."left" and not new."left" then
    raise exception 'Take a seat again to rejoin.';
  end if;

  if st = 'done' then
    if new.vote is distinct from old.vote or new.final <> old.final then
      raise exception 'This case is closed.';
    end if;
  elsif st = 'open' then
    if new.final then raise exception 'The jury is not complete yet.'; end if;
    if new."left" then new.vote := null; end if;
  else  -- deliberating
    if new."left" then raise exception 'You cannot leave during deliberation.'; end if;
    if new.final and new.vote is null then raise exception 'Vote before locking.'; end if;
    if old.final and new.final and new.vote is distinct from old.vote then
      raise exception 'Unlock before changing your vote.';
    end if;
  end if;
  return new;
end $$;

create or replace function public.seats_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    perform check_room(old.room_id);
    return old;
  end if;
  if new.final then perform check_room(new.room_id); end if;
  return new;
end $$;

create trigger seats_guard_trg before update on public.seats
  for each row execute function public.seats_guard();
create trigger seats_after_update_trg after update on public.seats
  for each row execute function public.seats_after();
create trigger seats_after_delete_trg after delete on public.seats
  for each row execute function public.seats_after();

-- -------------------------------------------------------------- admin

create or replace function public.admin_set_jury_size(n int) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if n is null or n < 1 or n > 12 then raise exception 'Jury size must be 1 to 12.'; end if;
  update settings set jury_size = n where id = 1;
  -- Rooms still waiting follow the new size; start them if already full.
  for r in
    select o.id, (select count(*) from seats s where s.room_id = o.id and not s."left") as active
    from rooms o where o.status = 'open' for update
  loop
    if r.active >= n then
      delete from seats where room_id = r.id and "left";
      update rooms set size = r.active, status = 'deliberating', started_at = now() where id = r.id;
    else
      update rooms set size = n where id = r.id;
    end if;
  end loop;
end $$;

create or replace function public.admin_case_stats()
returns table (case_id text, juries bigint, correct bigint)
language sql security definer set search_path = public as $$
  select case_id, count(*), count(*) filter (where correct)
  from rooms where status = 'done' group by case_id
$$;

revoke execute on function
  public.save_card(text, text, text, text, text),
  public.join_next_case(),
  public.check_room(uuid),
  public.seats_guard(),
  public.seats_after(),
  public.admin_set_jury_size(int),
  public.admin_case_stats()
  from public, anon, authenticated;

grant execute on function public.save_card(text, text, text, text, text) to authenticated;
grant execute on function public.join_next_case() to authenticated;
grant execute on function public.admin_set_jury_size(int), public.admin_case_stats() to service_role;

-- ----------------------------------------------------------- realtime

alter publication supabase_realtime add table public.rooms, public.seats, public.messages;
