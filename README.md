# MyChat — Multi-Friend + Temporary Username Accounts

React + Vite chat app using Supabase Auth, Postgres RLS, and Realtime.

## Temporary account flow
- Sign up with a unique username, display name, and password (no email required).
- Sign in on another device with the same username and password.
- From **Settings**, add a real email address. Supabase sends a verification message.
- After confirming the email, sign in with that email and the same password. Existing user ID, friends, and chats remain the same.

Temporary usernames are converted to an internal Supabase Auth email (`username@mychat.invalid`). This is an internal login identifier only; it is not a mailbox. Once a real email is verified, the real email becomes the Supabase Auth login. The app accepts either username (before conversion) or email (after conversion).

## 1. Supabase database
If setting up a new project:
1. Run `supabase/schema.sql` in Supabase SQL Editor.
2. Run `supabase/multi_friend_migration.sql` to allow each user to have multiple separate one-to-one chats.

If the existing project already has the schema and Multi-Friend migration, do not rerun the base schema unnecessarily.

## 2. Deploy the username account Edge Function
The browser must never receive the Supabase service-role key. The Edge Function uses it only on the server to create an Auth user with a confirmed internal login identifier.

With Supabase CLI:
```bash
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
supabase functions deploy username-auth
```
`SUPABASE_URL` is supplied automatically in the Supabase Edge Function environment. If it is not present in your project, set it as an Edge Function secret too.

Function source:
`supabase/functions/username-auth/index.ts`

You can also create an Edge Function named `username-auth` in the Supabase Dashboard and paste the contents of that file. Add `SUPABASE_SERVICE_ROLE_KEY` in the project's Edge Function secrets.

## 3. Frontend environment
`.env.example` contains only public browser settings:
```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY
```
Set the same two variables in Vercel. Never add the service-role key to `.env`, Vercel frontend variables, or GitHub.

## 4. Email confirmation
In Supabase **Authentication → URL Configuration**, set the deployed Vercel URL as the Site URL and add it to Redirect URLs. Configure SMTP for reliable email delivery. Email confirmation should be enabled for the real email upgrade flow.

## 5. Deploy frontend
```bash
npm install
npm run dev
```
Push the project to GitHub and deploy it on Vercel. Add the two public environment variables in Vercel and redeploy after changes.

## Important security / rollout notes
- The internal username login is intended for early/private testing. Before public launch, add signup rate limiting, abuse controls, and a username recovery flow.
- Usernames are unique and restricted to 3–24 lowercase English letters, digits, and underscore.
- The real email is verified through Supabase Auth. The user's Auth ID is unchanged, so existing profiles, memberships, and messages stay associated with the same account.
- Never expose the service-role key in client code.
- Review RLS policies and test with two or more accounts before inviting real users.
- This app is not end-to-end encrypted.
