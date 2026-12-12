# MyChat উন্নত সংস্করণ — সেটআপ

## ১) গুরুত্বপূর্ণ: Supabase SQL Migration

আগের ব্যবহারকারীর অ্যাকাউন্ট, চ্যাট বা মেসেজ মুছবে না। Supabase Dashboard → SQL Editor → New query খুলে `supabase/upgrade_v3_smooth_chat.sql`-এর সম্পূর্ণ SQL একবার চালাও। এটি Multi-Friend chat, media storage bucket, reply ও delete কলাম এবং সীমিত RLS policy যোগ করে।

## ২) Edge Function Secret

Supabase → Edge Functions → Secrets-এ এই নাম ব্যবহার করো:

- `SERVICE_ROLE_KEY` = Supabase Secret key (`sb_secret_...` / service role secret)
- `ALLOWED_ORIGINS` = `https://my-chat-cyan-eight.vercel.app` (তোমার বর্তমান Vercel domain আলাদা হলে সেটি বসাও)

কোনো Secret key Vercel-এর `VITE_` variable-এ বা GitHub-এ দেবে না।

## ৩) Edge Function deploy

`supabase/functions/username-auth/index.ts` ফাইলের কোড Supabase Edge Function `username-auth`-এ deploy করো। Supabase CLI ব্যবহার করলে:

```bash
supabase functions deploy username-auth
```

## ৪) Vercel Environment Variables

- `VITE_SUPABASE_URL` = Supabase Project URL
- `VITE_SUPABASE_ANON_KEY` = Supabase Publishable key (`sb_publishable_...`)
- `VITE_ENABLE_EMAIL` = `true` (এই সংস্করণের কোডে এটি ব্যবহার করা হয় না; চাইলে বাদ দিতে পারো)

Environment Variables পরিবর্তনের পর Redeploy করো।

## ৫) নতুন ফিচার

- আলাদা বন্ধুদের সঙ্গে আলাদা one-to-one chat (Multi-Friend)
- Chat list ও message search
- Optimistic text send, failed message retry
- Reply to message ও নিজের message soft-delete
- Private storage-এ ছবি, ভিডিও, অডিও/PDF attachment
- ভয়েস রেকর্ড করে পাঠানো (HTTPS ও microphone permission দরকার)
- প্রোফাইল ছবির আপলোড (private storage)
- Typing indicator, presence/online, read receipt, reconnect-এ message refresh

## ৬) সীমাবদ্ধতা ও পরীক্ষা

- এটি end-to-end encrypted নয়; Supabase project ও database access policy-র ওপর নির্ভর করে। তাই UI-তে E2E encryption দাবি করা যাবে না।
- Media file size limit 25 MB; profile image 5 MB.
- ভয়েস রেকর্ডিং browser/device support-এর ওপর নির্ভরশীল।
- Supabase Auth-এর ইমেইল পরিবর্তন সম্পন্ন হলে `@mychat.invalid` username alias বদলে যেতে পারে; তাই email upgrade-এর পর username দিয়ে login পুনরায় পরীক্ষা করো। স্থায়ী username + verified email একসঙ্গে নিশ্চিত করতে আলাদা verified-email linking flow দরকার।
- Email verification, media permissions, read receipts, multi-device login, PWA install এবং network reconnect—দুটি আলাদা account/device দিয়ে বাস্তবে পরীক্ষা করো।
- SQL migration চালানোর আগে Supabase database backup নেওয়া উত্তম।

## Verified Email-এর পরও Username Login

1. Supabase SQL Editor-এ `supabase/username_login_compat.sql` একবার Run করুন।
2. Edge Function `username-auth` পুনরায় Deploy করুন।
3. Edge Function Secrets-এ `SERVICE_ROLE_KEY` থাকতে হবে। Supabase `apikey` request header থেকেই Publishable/Anon key নেওয়া হবে। `ALLOWED_ORIGINS`-এ আপনার Vercel domain দিন।
4. App-এ Username + Password দিয়ে লগইন করুন। ইমেইল ভেরিফাই করে Auth email বদলালেও `profiles.username` অপরিবর্তিত থাকবে, তাই Username Login কাজ করবে। Verified Email দিয়েও Login করা যাবে।

**নিরাপত্তা:** `SERVICE_ROLE_KEY` কখনো Vercel-এর `VITE_` ভেরিয়েবল, frontend code বা GitHub-এ রাখবেন না; এটি শুধু Supabase Edge Function Secret-এ থাকবে।


## সমস্যা হলে: ফাংশনের স্বাস্থ্য-পরীক্ষা
ব্রাউজারে `https://<আপনার-প্রজেক্ট>.supabase.co/functions/v1/username-auth` খুলুন। `allowed_origins` তালিকায় আপনার সাইটের ঠিকানা (`https://my-chat-cyan-eight.vercel.app`) আছে কি না, আর `profiles_username_column` ও `signup_attempts_table` `true` কি না দেখুন। `false` হলে সংশ্লিষ্ট SQL (`username_login_compat.sql`, `patch_v2_security_realtime.sql`) চালান।
