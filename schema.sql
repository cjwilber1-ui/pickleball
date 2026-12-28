-- Court Club database schema for Supabase
-- Run this entire file in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  event_date date not null,
  start_time time not null,
  end_time time not null,
  location text not null check (length(trim(location)) between 1 and 120),
  courts int not null check (courts between 1 and 4),
  creator_name text not null check (length(trim(creator_name)) between 1 and 50),
  organiser_token_hash text not null,
  created_at timestamptz not null default now(),
  constraint valid_event_time check (end_time > start_time)
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  player_name text not null check (length(trim(player_name)) between 1 and 50),
  slot text not null check (slot in ('full','first','second')),
  cancel_token_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.booking_audit (
  id bigint generated always as identity primary key,
  event_id uuid not null references public.events(id) on delete cascade,
  booking_id uuid,
  player_name text not null,
  action text not null check (action in ('joined','self_cancelled','organiser_removed')),
  actor_label text not null,
  created_at timestamptz not null default now()
);

create index if not exists events_date_idx on public.events(event_date, start_time);
create index if not exists bookings_event_idx on public.bookings(event_id);

alter table public.events enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_audit enable row level security;

-- No direct table writes or token reads from the browser.
revoke all on public.events, public.bookings, public.booking_audit from anon, authenticated;
-- Browser clients may read only the safe views below, never token hashes.

create or replace function public.create_event(
  event_date date, start_time time, end_time time, location text,
  courts int, creator_name text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare eid uuid; tok text;
begin
  if event_date < current_date then raise exception 'Choose today or a future date'; end if;
  if end_time <= start_time then raise exception 'End time must be after start time'; end if;
  if courts < 1 or courts > 4 then raise exception 'Choose between 1 and 4 courts'; end if;
  if length(trim(location))=0 or length(trim(creator_name))=0 then raise exception 'Name and location are required'; end if;
  tok := encode(gen_random_bytes(32),'hex');
  insert into events(event_date,start_time,end_time,location,courts,creator_name,organiser_token_hash)
  values(event_date,start_time,end_time,trim(location),courts,trim(creator_name),encode(digest(tok,'sha256'),'hex')) returning id into eid;
  return jsonb_build_object('event_id',eid,'organiser_token',tok);
end $$;

create or replace function public.book_event(
  p_event_id uuid, p_player_name text, p_slot text, p_cancel_token text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare e events%rowtype; n1 int; n2 int; bid uuid;
begin
  select * into e from events where id=p_event_id for update;
  if not found then raise exception 'Event not found'; end if;
  if p_slot not in ('full','first','second') then raise exception 'Invalid booking type'; end if;
  if p_slot <> 'full' and (extract(epoch from (e.end_time-e.start_time))/60 < 120) then raise exception 'Half-session bookings require an event of at least 2 hours'; end if;
  if length(trim(p_player_name))=0 or length(trim(p_player_name))>50 then raise exception 'Enter a valid name'; end if;
  if exists(select 1 from bookings where event_id=p_event_id and lower(trim(player_name))=lower(trim(p_player_name))) then raise exception 'That name is already booked on this event'; end if;
  select count(*) into n1 from bookings where event_id=p_event_id and slot in ('full','first');
  select count(*) into n2 from bookings where event_id=p_event_id and slot in ('full','second');
  if (p_slot in ('full','first') and n1>=e.courts*5) or (p_slot in ('full','second') and n2>=e.courts*5) then raise exception 'No spaces remain for that time'; end if;
  insert into bookings(event_id,player_name,slot,cancel_token_hash)
  values(p_event_id,trim(p_player_name),p_slot,encode(digest(p_cancel_token,'sha256'),'hex')) returning id into bid;
  insert into booking_audit(event_id,booking_id,player_name,action,actor_label)
  values(p_event_id,bid,trim(p_player_name),'joined','Booking holder');
  return jsonb_build_object('booking_id',bid);
end $$;

create or replace function public.remove_booking(
  p_booking_id uuid, p_cancel_token text default null,
  p_organiser_token text default null, p_reason text default null
) returns boolean language plpgsql security definer set search_path=public as $$
declare b bookings%rowtype; e events%rowtype; is_self boolean:=false; is_org boolean:=false;
begin
  select * into b from bookings where id=p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  select * into e from events where id=b.event_id;
  if p_cancel_token is not null then
    is_self := b.cancel_token_hash=encode(digest(p_cancel_token,'sha256'),'hex');
  end if;
  if p_organiser_token is not null then
    is_org := e.organiser_token_hash=encode(digest(p_organiser_token,'sha256'),'hex');
  end if;
  if not is_self and not is_org then raise exception 'You do not have permission to remove this booking'; end if;
  insert into booking_audit(event_id,booking_id,player_name,action,actor_label)
  values(b.event_id,b.id,b.player_name,case when is_self then 'self_cancelled' else 'organiser_removed' end,
    case when is_self then 'Booking holder' else coalesce(e.creator_name,'Event organiser') end);
  delete from bookings where id=b.id;
  return true;
end $$;

create or replace function public.verify_organiser(p_event_id uuid,p_token text)
returns boolean language sql security definer set search_path=public as $$
  select exists(select 1 from events where id=p_event_id and organiser_token_hash=encode(digest(p_token,'sha256'),'hex'));
$$;

grant execute on function public.create_event(date,time,time,text,int,text) to anon, authenticated;
grant execute on function public.book_event(uuid,text,text,text) to anon, authenticated;
grant execute on function public.remove_booking(uuid,text,text,text) to anon, authenticated;
grant execute on function public.verify_organiser(uuid,text) to anon, authenticated;

-- Public read access to event and participant list, but never expose token hashes.
drop policy if exists "Public can read events" on public.events;
create policy "Public can read events" on public.events for select to anon, authenticated using (true);
drop policy if exists "Public can read bookings" on public.bookings;
create policy "Public can read bookings" on public.bookings for select to anon, authenticated using (true);

-- Use a view to prevent browser reads of sensitive token hashes.
create or replace view public.public_events as
 select id,event_date,start_time,end_time,location,courts,creator_name,created_at from public.events;
create or replace view public.public_bookings as
 select id,event_id,player_name,slot,created_at from public.bookings;
grant select on public.public_events, public.public_bookings to anon, authenticated;\nrevoke all on public.events, public.bookings, public.booking_audit from anon, authenticated;
