-- Twelve: invitation links. Run this once in the Supabase SQL Editor.

-- Join the jury of a specific room, from an invitation link.
-- Allowed when the room is still waiting for jurors, has a free seat,
-- and the player has not heard that case yet.
create or replace function public.join_room(rid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  uid  uuid := auth.uid();
  p    players;
  r    rooms;
  cur  uuid;
  cst  text;
  n    int;
begin
  if uid is null then raise exception 'Not signed in.'; end if;

  select * into p from players where id = uid for update;
  if not found then raise exception 'Fill in your juror card first.'; end if;

  select s.room_id, o.status into cur, cst
  from seats s join rooms o on o.id = s.room_id
  where s.player_id = uid and not s."left" and o.status <> 'done'
  limit 1;
  if cur = rid then return rid; end if;
  if cst = 'deliberating' then raise exception 'Finish your current case first.'; end if;

  select * into r from rooms where id = rid;
  if not found then raise exception 'This invitation link is not valid.'; end if;
  if r.case_id = any (p.seen) then raise exception 'You have already heard this case.'; end if;

  perform pg_advisory_xact_lock(hashtext('twelve:' || r.case_id));
  select * into r from rooms where id = rid for update;
  if r.status <> 'open' then raise exception 'This jury has already started.'; end if;

  select count(*) into n from seats where room_id = rid and not "left";
  if n >= r.size then raise exception 'This jury is full.'; end if;

  -- Leaves a jury that was still waiting, and finished ones.
  update seats set "left" = true where player_id = uid and not "left";

  insert into seats (room_id, player_id) values (rid, uid)
  on conflict (room_id, player_id) do update
    set "left" = false, vote = null, final = false, joined_at = now();

  if n + 1 >= r.size then
    delete from seats where room_id = rid and "left";
    update rooms set status = 'deliberating', started_at = now() where id = rid;
  end if;

  return rid;
end $$;

revoke execute on function public.join_room(uuid) from public, anon, authenticated;
grant execute on function public.join_room(uuid) to authenticated;
