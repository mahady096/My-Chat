# MyChat আপডেট — সেটআপ নির্দেশনা

## এই আপডেটে কী আছে
- ইমেইল ছাড়াই নাম/ইউজারনেম ও পাসওয়ার্ড দিয়ে অস্থায়ী অ্যাকাউন্ট।
- অন্য ডিভাইসে একই ইউজারনেম ও পাসওয়ার্ড দিয়ে লগইন।
- Settings থেকে ইমেইল যোগ করে Supabase verification।
- ইমেইল নিশ্চিত হওয়ার পর একই অ্যাকাউন্টে ইমেইল + আগের পাসওয়ার্ড দিয়ে লগইন।
- আগের profile ID, বন্ধু এবং মেসেজ অপরিবর্তিত থাকে।
- Multi-Friend migration আগের মতোই রাখা হয়েছে।

## Supabase-এ একবার যা করতে হবে
1. এই ZIP-এর `supabase/functions/username-auth/index.ts` ফাইলের কোড দিয়ে Supabase Dashboard → Edge Functions-এ `username-auth` নামে Function তৈরি/আপডেট করো।
2. Supabase Project Settings → Edge Functions → Secrets-এ `SUPABASE_SERVICE_ROLE_KEY` নামে Secret যোগ করো। Value হবে Project Settings → API থেকে পাওয়া `service_role` secret key।
3. `service_role` key কখনো GitHub, `.env`, Vercel frontend environment বা React কোডে দেবে না।
4. `supabase/config.toml`-এ `username-auth` Function-এর `verify_jwt = false` সেটিং আছে। CLI দিয়ে deploy করলে এই config ব্যবহার হবে।
5. Authentication → URL Configuration-এ Vercel URL Site URL এবং Redirect URL হিসেবে যোগ করো।
6. Settings থেকে ইমেইল verify করতে Supabase Auth email confirmation চালু ও SMTP ঠিকভাবে configure করো।

## GitHub / Vercel
1. ZIP extract করে আগের MyChat GitHub repository-তে ফাইলগুলো আপডেট করো।
2. `.env.example` নয়, Vercel-এর Environment Variables-এ আগের public `VITE_SUPABASE_URL` এবং `VITE_SUPABASE_ANON_KEY` রাখবে।
3. `service_role` key Vercel frontend environment-এ যোগ করবে না।
4. Vercel-এ নতুন deployment করো।

## অ্যাকাউন্ট ব্যবহার
- Sign Up-এ প্রদর্শনের নাম, ইউনিক ইউজারনেম এবং পাসওয়ার্ড দিতে হবে।
- ইউজারনেম ৩-২৪ অক্ষরের ইংরেজি ছোট হাতের অক্ষর, সংখ্যা বা underscore (`_`) দিয়ে হবে।
- অস্থায়ী অ্যাকাউন্টে লগইন হবে ইউজারনেম + পাসওয়ার্ড দিয়ে।
- ইমেইল verify করার পর লগইন হবে ইমেইল + একই পাসওয়ার্ড দিয়ে।

নোট: এটি প্রাথমিক/ব্যক্তিগত পরীক্ষার জন্য। পাবলিকভাবে চালুর আগে signup rate-limit, account recovery এবং abuse protection যোগ করা প্রয়োজন।


## v2 আপডেট (রিয়েল-টাইম, ইনস্টল বাটন, নিরাপত্তা)
1. Supabase SQL Editor-এ `supabase/patch_v2_security_realtime.sql` একবার চালান (অন্যের মেসেজ বদলানোর ফাঁক বন্ধ + সাইন-আপ সীমার টেবিল)।
2. `supabase/functions/username-auth/index.ts` (এখন শুধু সাইন-আপ) আবার ডিপ্লয় করুন, Verify JWT বন্ধ। Secrets: `SERVICE_ROLE_KEY` আর `ALLOWED_ORIGINS` = আপনার সাইটের ঠিকানা (যেমন `https://mychat.example.com`)।
3. লগইন এখন সরাসরি অ্যাপ থেকে হয়: নাম অথবা ইমেইল + পাসওয়ার্ড। ইমেইল যোগ করার পর ইমেইল দিয়ে লগইন করতে হবে।
4. ইমেইল যোগ কাজ করতে: Supabase-এ নিজের SMTP (যেমন Resend/Brevo) দিন, আর Auth সেটিংসে "Secure email change" বন্ধ করুন (নইলে পুরনো `.invalid` ঠিকানা থেকে কনফার্ম লাগবে)।
5. ইনস্টল বাটন কাজ করতে সাইট HTTPS-এ থাকতে হবে। Chrome/Edge/Android-এ "📲 অ্যাপ ইনস্টল করুন" বাটন আসে; iPhone-এ Share > Add to Home Screen।
