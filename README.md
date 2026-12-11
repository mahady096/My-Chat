# MyChat

WhatsApp-inspired private two-person real-time chat starter project.

## Stack
- React + Vite
- Supabase Auth
- Supabase Postgres + Row Level Security
- Supabase Realtime (messages, read receipts, typing/presence broadcast)

> This starter uses Supabase Auth so Supabase RLS can securely identify the signed-in user. Do not put a Supabase service-role key or Firebase private credentials in browser code.

## 1. Create Supabase project
1. Create a project at https://supabase.com.
2. Open **SQL Editor**.
3. Paste and run `supabase/schema.sql`.
4. In **Project Settings → API**, copy the Project URL and anon/publishable key.
5. In **Authentication → URL Configuration**, add your local URL `http://localhost:5173` and your deployed Vercel URL to Site URL / Redirect URLs as appropriate.
6. For quick testing, email confirmation can be disabled in Authentication settings. For production, keep email confirmation enabled and configure SMTP.

## 2. Run locally
```bash
npm install
cp .env.example .env
```
Edit `.env`:
```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY
```
Then:
```bash
npm run dev
```
Open the local URL printed by Vite.

## 3. Test two-person invite flow
1. Create account A using one email address.
2. Create account B in another browser/incognito window using a different email address.
3. From account A, choose **ইনভাইট তৈরি** and copy the code.
4. From account B, choose **কোড ব্যবহার**, paste the code, and accept.
5. Both accounts should now see the private chat.

The database only permits each account to join one two-person conversation in this initial version. Invite codes expire after 24 hours and can be used once.

## 4. Deploy to Vercel
1. Push this folder to a GitHub repository.
2. Import the repository in Vercel.
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under Vercel Project → Settings → Environment Variables.
4. Deploy.
5. Add the Vercel domain to Supabase Authentication URL Configuration.

## Current MVP scope / next development
Text chat, account signup/login, one-time invite codes, RLS-protected conversation access, realtime message updates, basic read receipts, typing broadcast, and online presence are included as a starter.

File upload UI, browser push notifications, end-to-end encryption, message editing/deletion, account recovery UX, rate limiting, abuse reporting, and production-grade presence/read-receipt hardening are not yet implemented. Do not describe this starter as end-to-end encrypted. Before public launch, test RLS thoroughly, configure SMTP, add rate limits and abuse controls, and review database policies.
