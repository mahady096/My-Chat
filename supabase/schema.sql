-- MyChat database schema. Run this whole file in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'MyChat User',
  avatar_url text,
  avatar_path text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.chat_invites (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  accepted_by uuid references public.profiles(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  expires_at timestamptz not null default now() + interval '24 hours',
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 10000),
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  read_at timestamptz,
  media_path text,
  media_type text,
  file_name text,
  reply_to uuid references public.messages(id) on delete set null,
  deleted_at timestamptz
);

create index if not exists messages_conversation_created_idx
  on public.messages(conversation_id, created_at);
create index if not exists members_user_idx on public.conversation_members(user_id);

-- Create a profile automatically whenever a new Supabase Auth user signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles(id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email,'@',1), 'MyChat User'))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Invite creator: returns an 8-character, one-time code, valid for 24 hours.
create or replace function public.create_chat_invite()
returns text language plpgsql security definer set search_path = public
as $$
declare v_code text;
begin
  if auth.uid() is null then raise exception 'Please log in first'; end if;
  loop
    v_code := upper(substr(encode(extensions.gen_random_bytes(8), 'hex'), 1, 8));
    exit when not exists(select 1 from public.chat_invites where code = v_code);
  end loop;
  insert into public.chat_invites(code, inviter_id) values(v_code, auth.uid());
  return v_code;
end;
$$;

create or replace function public.accept_chat_invite(p_code text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_invite public.chat_invites%rowtype; v_conversation uuid;
begin
  if auth.uid() is null then raise exception 'Please log in first'; end if;
  select * into v_invite from public.chat_invites
  where code = upper(trim(p_code)) and accepted_by is null and expires_at > now()
  for update;
  if not found then raise exception 'Invalid, expired, or already used invite code'; end if;
  if v_invite.inviter_id = auth.uid() then raise exception 'You cannot accept your own invite'; end if;
  insert into public.conversations default values returning id into v_conversation;
  insert into public.conversation_members(conversation_id,user_id)
    values(v_conversation,v_invite.inviter_id),(v_conversation,auth.uid());
  update public.chat_invites set accepted_by=auth.uid(), conversation_id=v_conversation, accepted_at=now()
    where id=v_invite.id;
  return v_conversation;
end;
$$;

-- SECURITY DEFINER helpers avoid recursive RLS checks on membership tables.
create or replace function public.is_conversation_member(p_conversation_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists(
    select 1 from public.conversation_members
    where conversation_id=p_conversation_id and user_id=auth.uid()
  );
$$;

create or replace function public.shares_chat_with(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists(
    select 1
    from public.conversation_members mine
    join public.conversation_members theirs on mine.conversation_id=theirs.conversation_id
    where mine.user_id=auth.uid() and theirs.user_id=p_user_id
  );
$$;

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.chat_invites enable row level security;
alter table public.messages enable row level security;

-- Profiles are visible only to users who share a conversation, plus self.
create policy "profile self or chat partner can read" on public.profiles
for select to authenticated using (
  id = auth.uid() or public.shares_chat_with(id)
);
create policy "user can create own profile" on public.profiles
for insert to authenticated with check (id=auth.uid());
create policy "user can update own profile" on public.profiles
for update to authenticated using (id=auth.uid()) with check (id=auth.uid());

create policy "members can read their conversations" on public.conversations
for select to authenticated using (
  public.is_conversation_member(id)
);
create policy "members can read membership" on public.conversation_members
for select to authenticated using (
  public.is_conversation_member(conversation_id)
);

-- Invite owner can see their own invite; invite acceptance is only through the RPC.
create policy "inviter can read own invites" on public.chat_invites
for select to authenticated using (inviter_id=auth.uid());
create policy "members can read chat messages" on public.messages
for select to authenticated using (
  public.is_conversation_member(conversation_id)
);
create policy "members can send messages as self" on public.messages
for insert to authenticated with check (
  sender_id=auth.uid() and public.is_conversation_member(conversation_id)
);
create policy "recipient can mark message read" on public.messages
for update to authenticated using (
  public.is_conversation_member(conversation_id) and sender_id <> auth.uid()
) with check (
  public.is_conversation_member(conversation_id) and sender_id <> auth.uid()
);
create policy "sender can soft delete own message" on public.messages
for update to authenticated using (
  public.is_conversation_member(conversation_id) and sender_id = auth.uid()
) with check (
  public.is_conversation_member(conversation_id) and sender_id = auth.uid() and deleted_at is not null
);

grant usage on schema public to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select on public.conversations, public.conversation_members, public.chat_invites to authenticated;
grant select, insert on public.messages to authenticated;
grant update (read_at, delivered_at, deleted_at) on public.messages to authenticated;
grant execute on function public.is_conversation_member(uuid) to authenticated;
grant execute on function public.shares_chat_with(uuid) to authenticated;
grant execute on function public.create_chat_invite() to authenticated;
grant execute on function public.accept_chat_invite(text) to authenticated;

-- Enable Realtime for live messages and read receipts.
do $$ begin
  alter publication supabase_realtime add table public.messages;
  alter publication supabase_realtime add table public.profiles;
exception when duplicate_object then null;
when undefined_object then null;
end $$;
