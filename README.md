# MyChat — Smooth Multi-Friend Chat

React + Vite chat application using Supabase Auth, PostgreSQL RLS, Realtime and private Storage.

## Features in this update

- Username + password signup and login (temporary internal Auth address).
- Multiple separate one-to-one conversations per account.
- Realtime messages, typing indicator, online presence and read receipts.
- Sent / delivered / seen indicators.
- Chat and message search.
- Reply to a message and soft-delete your own message.
- Failed text-message retry.
- Image, video, audio and PDF attachments (up to 25 MB).
- In-app voice recording and sending (browser microphone permission required).
- Profile image upload and last-seen timestamp.
- PWA install support retained.

## Supabase setup

For a brand-new Supabase project:
1. Run `supabase/schema.sql` in SQL Editor.
2. Run `supabase/upgrade_v3_smooth_chat.sql` in SQL Editor.

For an existing project that already has the MyChat schema:
1. Take a database backup first.
2. Run only `supabase/upgrade_v3_smooth_chat.sql` once. It adds columns and policies; it does not delete existing chats or messages.

The migration enables multiple independent conversations, adds message/media fields, configures the private `chat-media` bucket and creates the `signup_attempts` table required by the signup Edge Function.

## Username Auth Edge Function

Deploy `supabase/functions/username-auth/index.ts` as `username-auth`.

Set these Edge Function secrets in Supabase:

- `SERVICE_ROLE_KEY` — Supabase server-side secret/service role key. Never expose this in frontend variables or GitHub.
- `ALLOWED_ORIGINS` — deployed site origin, e.g. `https://your-app.vercel.app`.

The function expects Supabase's `SUPABASE_URL` environment variable, which Supabase provides to Edge Functions.

With Supabase CLI:

```bash
supabase functions deploy username-auth
supabase secrets set SERVICE_ROLE_KEY=YOUR_SECRET_KEY ALLOWED_ORIGINS=https://your-app.vercel.app
```

## Frontend environment

Set in Vercel and local `.env`:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

Use the Supabase publishable key (`sb_publishable_...`) or legacy anon key. Never use a service-role/secret key in a `VITE_` variable.

## Deploy

```bash
npm install
npm run dev
npm run build
```

Push to GitHub and redeploy on Vercel after updating environment variables.

## Email upgrade note

The current email upgrade calls Supabase Auth `updateUser({ email })`. Once the email change is confirmed, Supabase Auth uses the real email as the login identifier; the old `username@mychat.invalid` login alias may no longer work. After email confirmation, test login with the verified email and same password. Preserving both username and email as independent login aliases requires a separate secure account-linking/auth flow and is not claimed as complete here.

## Security and limitations

- This app is not end-to-end encrypted. Messages and media are protected by Supabase Auth, RLS and private Storage policies, but the Supabase project owner/admin can access project data.
- Storage uses a private bucket and signed URLs. Signed media links are time-limited; reopening the chat refreshes them.
- Upload limit is 25 MB per media/file and 5 MB for profile images.
- Voice recording depends on browser support and microphone permission; the site must use HTTPS.
- Test with at least two separate accounts and devices before public release. Verify multi-friend invites, message delivery/read status, media access, profile photo access, reconnect behavior and email confirmation.
