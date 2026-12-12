-- MyChat upgrade migration (run once in Supabase SQL Editor).
-- Safe for existing users/chats/messages: adds columns and policies; does not drop chat data.

alter table public.profiles add column if not exists avatar_path text;
alter table public.profiles add column if not exists last_seen_at timestamptz;
alter table public.messages add column if not exists delivered_at timestamptz;
alter table public.messages add column if not exists media_path text;
alter table public.messages add column if not exists media_type text;
alter table public.messages add column if not exists file_name text;
alter table public.messages add column if not exists reply_to uuid references public.messages(id) on delete set null;
alter table public.messages add column if not exists deleted_at timestamptz;

create index if not exists messages_conversation_created_desc_idx
  on public.messages(conversation_id, created_at desc);
create index if not exists conversation_members_user_id_idx
  on public.conversation_members(user_id);


create table if not exists public.signup_attempts (
  id bigint generated always as identity primary key,
  ip text not null,
  created_at timestamptz not null default now()
);
alter table public.signup_attempts enable row level security;
create index if not exists signup_attempts_ip_idx on public.signup_attempts(ip, created_at);

-- Multiple independent one-to-one conversations are now allowed.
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

grant execute on function public.create_chat_invite() to authenticated;
grant execute on function public.accept_chat_invite(text) to authenticated;

-- Restrict message edits to recipient read receipts and sender soft-delete only.
revoke update on public.messages from authenticated;
grant update (read_at, delivered_at, deleted_at) on public.messages to authenticated;
drop policy if exists "recipient can mark message read" on public.messages;
drop policy if exists "sender can soft delete own message" on public.messages;
create policy "recipient can mark message read" on public.messages
  for update to authenticated
  using (public.is_conversation_member(conversation_id) and sender_id <> auth.uid())
  with check (public.is_conversation_member(conversation_id) and sender_id <> auth.uid());
create policy "sender can soft delete own message" on public.messages
  for update to authenticated
  using (public.is_conversation_member(conversation_id) and sender_id = auth.uid())
  with check (public.is_conversation_member(conversation_id) and sender_id = auth.uid() and deleted_at is not null);

-- Private media bucket. Files are accessible only to conversation members or avatar owner.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-media', 'chat-media', false, 26214400,
  array['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif','video/mp4','video/webm','video/quicktime','video/3gpp','audio/webm','audio/ogg','audio/mpeg','audio/mp4','audio/aac','application/pdf'])
on conflict (id) do update set public=false, file_size_limit=26214400;

drop policy if exists "chat media members can read" on storage.objects;
drop policy if exists "chat media members can upload" on storage.objects;
drop policy if exists "chat media owners can delete" on storage.objects;
create policy "chat media members can read" on storage.objects
for select to authenticated using (
  bucket_id = 'chat-media' and (
    (storage.foldername(name))[1] = 'avatars' and ((storage.foldername(name))[2] = auth.uid()::text or public.shares_chat_with(((storage.foldername(name))[2])::uuid))
    or
    (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid)
  )
);
create policy "chat media members can upload" on storage.objects
for insert to authenticated with check (
  bucket_id = 'chat-media' and (
    ((storage.foldername(name))[1] = 'avatars' and (storage.foldername(name))[2] = auth.uid()::text)
    or
    ((storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      and (storage.foldername(name))[2] = auth.uid()::text
      and public.is_conversation_member(((storage.foldername(name))[1])::uuid))
  )
);
create policy "chat media owners can delete" on storage.objects
for delete to authenticated using (
  bucket_id = 'chat-media' and (
    ((storage.foldername(name))[1] = 'avatars' and (storage.foldername(name))[2] = auth.uid()::text)
    or
    ((storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      and (storage.foldername(name))[2] = auth.uid()::text
      and public.is_conversation_member(((storage.foldername(name))[1])::uuid))
  )
);

-- Make new message columns available to logged-in clients.
grant select, insert on public.messages to authenticated;
revoke update on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, avatar_url, avatar_path, last_seen_at) on public.profiles to authenticated;

-- Publish profile last-seen changes for live status refresh.
do $$ begin
  alter publication supabase_realtime add table public.profiles;
exception when duplicate_object then null; when undefined_object then null; end $$;
