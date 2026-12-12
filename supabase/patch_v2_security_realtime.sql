-- Legacy hardening patch. New installs should use schema.sql + upgrade_v3_smooth_chat.sql.

-- 1) A chat member could rewrite ANY column of ANY message. Allow changing only read_at, and only on the other person's messages.
revoke update on public.messages from authenticated;
grant update (read_at) on public.messages to authenticated;
drop policy if exists "recipient can mark message read" on public.messages;
create policy "recipient can mark message read" on public.messages
  for update to authenticated
  using (public.is_conversation_member(conversation_id) and sender_id <> auth.uid())
  with check (public.is_conversation_member(conversation_id) and sender_id <> auth.uid());

-- 2) Faster "latest messages" loading.
create index if not exists messages_conversation_created_idx on public.messages (conversation_id, created_at desc);

-- 3) Signup throttling table (only the Edge Function's service role can touch it; RLS on, no policies).
create table if not exists public.signup_attempts (
  id bigint generated always as identity primary key,
  ip text not null,
  created_at timestamptz not null default now()
);
alter table public.signup_attempts enable row level security;
create index if not exists signup_attempts_ip_idx on public.signup_attempts (ip, created_at);
