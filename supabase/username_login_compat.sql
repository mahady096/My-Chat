-- Run once in Supabase SQL Editor before deploying the updated username-auth function.
-- This keeps a stable username on the profile even after Supabase Auth email verification changes auth.users.email.

alter table public.profiles add column if not exists username text;

-- Backfill usernames from Auth metadata for accounts created by MyChat.
update public.profiles p
set username = lower(trim(u.raw_user_meta_data->>'username'))
from auth.users u
where u.id = p.id
  and p.username is null
  and coalesce(trim(u.raw_user_meta_data->>'username'), '') <> '';

-- Legacy fallback for older temporary accounts that predate username metadata.
update public.profiles p
set username = lower(split_part(u.email, '@', 1))
from auth.users u
where u.id = p.id
  and p.username is null
  and u.email like '%@mychat.invalid';

create unique index if not exists profiles_username_unique_idx
  on public.profiles (username)
  where username is not null;

-- Keep username and display name in profiles for newly created Auth users.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    nullif(lower(trim(new.raw_user_meta_data->>'username')), ''),
    coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1), 'MyChat User')
  )
  on conflict (id) do update
    set username = coalesce(public.profiles.username, excluded.username),
        display_name = coalesce(nullif(public.profiles.display_name, ''), excluded.display_name);
  return new;
end;
$$;

-- Keep the profile username synchronized if an admin changes user metadata.
create or replace function public.sync_profile_username_from_auth()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
  set username = coalesce(username, nullif(lower(trim(new.raw_user_meta_data->>'username')), ''))
  where id = new.id;
  return new;
end;
$$;

drop trigger if exists on_auth_user_metadata_username on auth.users;
create trigger on_auth_user_metadata_username
after update of raw_user_meta_data on auth.users
for each row execute procedure public.sync_profile_username_from_auth();

-- Do not grant public access to profiles beyond the policies already configured by the app.
