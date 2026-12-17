# AKR Lifestyle — ফ্রিতে লাইভ করার গাইড (ধাপে ধাপে)

এই গাইড অনুসরণ করলে সাইটটা ইন্টারনেটে লাইভ হবে, যেকোনো জায়গা থেকে কাস্টমার ঢুকতে পারবে, আর আপনি
Admin প্যানেল থেকে প্রোডাক্ট/ছবি/ব্যানার আপডেট করলে সাথে সাথে লাইভ সাইটে দেখা যাবে — নতুন করে deploy
করতে হবে না।

---

## ০. পুরো সেটআপটা কেমন হবে

| কাজ | সার্ভিস | ফ্রিতে কতটুকু |
|---|---|---|
| ওয়েবসাইট চালানো (Next.js) | **Netlify** (Free plan) | মাসে ৩০০ ক্রেডিট; ফ্রি প্ল্যানে ব্যবসায়িক (commercial) সাইট চালানো যায় |
| ডাটাবেস (PostgreSQL) | **Neon** (আপনার অ্যাকাউন্ট আগে থেকেই আছে) | ১ GB স্টোরেজ, মাসে ১০০ CU-hour |
| প্রোডাক্ট/ব্যানারের ছবি | **Cloudflare R2** | ১০ GB, ডাউনলোড (egress) ফ্রি |
| ১৫–৬০ মিনিট পরপর মেইনটেন্যান্স | **cron-job.org** | ফ্রি |
| ইমেইল (অর্ডার কনফার্মেশন, পাসওয়ার্ড রিসেট) | **Gmail SMTP** (App Password) | দিনে ~৫০০ ইমেইল |
| ডোমেইন | `আপনার-নাম.netlify.app` | ফ্রি (নিজের `.com` চাইলে বছরে ~১২০০–১৫০০ টাকা) |

কেন এভাবে:
- আপনার প্রজেক্টে ছবি এখন `storage/uploads` ফোল্ডারে (লোকাল ডিস্কে) সেভ হয়। Netlify/Vercel-এর মতো সার্ভারে
  লোকাল ডিস্ক টেকে না — প্রতিবার রিস্টার্টে মুছে যায়। তাই ছবি রাখতে হবে S3-টাইপ স্টোরেজে। আপনার কোডে
  এটা আগে থেকেই বানানো আছে (`STORAGE_PROVIDER=s3`), শুধু সেটিং বসাতে হবে।
- ডাটাবেস ইতিমধ্যে PostgreSQL + Prisma, তাই Neon সরাসরি চলবে (`pg_trgm` এক্সটেনশনও Neon সাপোর্ট করে)।

> **Vercel কেন প্রথম পছন্দ না?** Vercel-এ Next.js সবচেয়ে সহজে চলে, কিন্তু তাদের ফ্রি (Hobby) প্ল্যান শুধু
> ব্যক্তিগত/অ-বাণিজ্যিক কাজের জন্য। অনলাইন শপ = বাণিজ্যিক, তাই নিয়ম অনুযায়ী Pro ($20/মাস) লাগবে।
> টেস্ট করার জন্য Vercel ব্যবহার করতে পারেন — নিচে "পরিশিষ্ট খ" দেখুন।

---

## ধাপ ১ — কোডে ছোট দুটি পরিবর্তন (একবারই)

**(ক) `prisma/schema.prisma`** — Netlify-র সার্ভারে Prisma চালানোর জন্য:

```prisma
generator client {
  provider        = "prisma-client-js"
  previewFeatures = ["postgresqlExtensions"]
  binaryTargets   = ["native", "rhel-openssl-3.0.x"]
}
```

**(খ) `package.json`** → `"scripts"`-এর ভেতরে এই লাইন যোগ করুন (deploy-এর সময় Prisma Client তৈরি হবে):

```json
"postinstall": "prisma generate",
```

তারপর কমিট করে GitHub-এ পুশ করুন:

```powershell
git add prisma/schema.prisma package.json
```
```powershell
git commit -m "Prepare for Netlify deploy"
```
```powershell
git push
```

> `.env` ফাইল কখনো GitHub-এ যাবে না (`.gitignore`-এ আছে) — ঠিক আছে, এভাবেই রাখবেন।

---

## ধাপ ২ — ডাটাবেস (Neon)

1. <https://console.neon.tech> এ লগইন করুন।
2. **নতুন প্রজেক্ট** বানান (প্রোডাকশনের জন্য আলাদা রাখা ভালো), নাম `akr-lifestyle-prod`।
   - **Region:** ধাপ ৪-এ Netlify-র ফাংশন যে রিজিয়নে চলবে, ডাটাবেসও সেই রিজিয়নে রাখুন। Netlify-তে
     Singapore বেছে নিতে পারলে Neon-এ **AWS Asia Pacific (Singapore)**; না পারলে দুটোই **AWS US East (Ohio)**।
     (সার্ভার আর ডাটাবেস দূরে থাকলে প্রতিটা পেজ অনেক স্লো হবে।)
3. প্রজেক্টের **Connect** বাটন থেকে দুটো connection string কপি করে নোটপ্যাডে রাখুন:
   - **Pooled** (হোস্টনেমে `-pooler` আছে) → এটা Netlify-তে `DATABASE_URL` হবে।
   - **Direct** ("Connection pooling" টগল বন্ধ করলে যেটা আসে, `-pooler` নেই) → শুধু আপনার PC থেকে
     migration চালানোর জন্য।
4. **Settings → Compute**: সর্বনিম্ন 0.25 CU, সর্বোচ্চ 0.5 CU দিন (ফ্রি ঘণ্টা বাঁচবে)।

### টেবিল বানানো + Admin তৈরি (আপনার PC থেকে, একবার)

প্রজেক্ট ফোল্ডারে PowerShell খুলে (Direct URL ব্যবহার করবেন):

```powershell
$env:DATABASE_URL = "এখানে-Direct-connection-string"
```
```powershell
npx prisma migrate deploy
```
```powershell
$env:ADMIN_EMAIL = "আপনার-ইমেইল"; $env:ADMIN_PASSWORD = "কমপক্ষে-১২-অক্ষরের-শক্ত-পাসওয়ার্ড"; $env:ADMIN_NAME = "AKR Admin"
```
```powershell
npm run admin:create
```

কাজ শেষে এই PowerShell উইন্ডো বন্ধ করে দিন (env মুছে যাবে, আপনার লোকাল `.env` অপরিবর্তিত থাকবে)।

> **ডেমো সিড চালাবেন না** (`npm run db:seed`) — ওটা লাইভ ডাটাবেসে স্যাম্পল প্রোডাক্ট ঢুকিয়ে দেয়।
> লোকালের পুরনো ডাটা (৪৮টা প্রোডাক্ট, ছবি) নিতে চাইলে "পরিশিষ্ট ক" দেখুন।

---

## ধাপ ৩ — ছবির স্টোরেজ (Cloudflare R2)

1. <https://dash.cloudflare.com> এ ফ্রি অ্যাকাউন্ট খুলুন → বাম মেনু **R2 Object Storage**।
   (Cloudflare কার্ড/PayPal চাইতে পারে; ১০ GB পর্যন্ত টাকা কাটবে না। কার্ড দিতে না চাইলে নিচের বিকল্প দেখুন।)
2. **Create bucket** → নাম `akr-media`, Location: Automatic।
3. বাকেট খুলে **Settings → Public access → R2.dev subdomain → Allow**। একটা URL পাবেন, যেমন
   `https://pub-xxxxxxxx.r2.dev` → এটাই `S3_PUBLIC_URL`।
   (পরে নিজের ডোমেইন Cloudflare-এ থাকলে **Custom Domain** যোগ করে `https://cdn.আপনার-ডোমেইন.com` দিতে পারবেন — এটাই প্রোডাকশনের জন্য ভালো।)
4. R2-এর মূল পেজে **Account details**-এ **S3 API** URL দেখবেন:
   `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` → এটা `S3_ENDPOINT`।
5. **Manage API Tokens → Create API token** → Permission: **Object Read & Write**, শুধু `akr-media`
   বাকেট → তৈরি করুন। **Access Key ID** আর **Secret Access Key** কপি করুন (Secret পরে আর দেখাবে না)।

**বিকল্প (কার্ড ছাড়া): Supabase Storage** — <https://supabase.com> এ প্রজেক্ট বানিয়ে Storage-এ public বাকেট
`akr-media` তৈরি করুন, **Storage → S3 Connection** থেকে key নিন। সেটিং:
`S3_ENDPOINT=https://<project-ref>.supabase.co/storage/v1/s3`, `S3_REGION=<প্রজেক্টের রিজিয়ন>`,
`S3_FORCE_PATH_STYLE=true`, `S3_PUBLIC_URL=https://<project-ref>.supabase.co/storage/v1/object/public/akr-media`।
(ফ্রিতে ১ GB।)

---

## ধাপ ৪ — ওয়েবসাইট লাইভ করা (Netlify)

1. <https://app.netlify.com> এ **GitHub দিয়ে** সাইন আপ করুন।
2. **Add new project → Import an existing project → GitHub** → `akr-lifestyle` রিপো বেছে নিন।
3. Netlify নিজেই Next.js চিনে নেবে। Build command `npm run build` থাকবে — বদলাবেন না।
4. **Deploy করার আগে** "Add environment variables" এ নিচের সবগুলো বসান (বা প্রথম deploy ফেইল হলে
   **Project configuration → Environment variables** এ বসিয়ে **Trigger deploy** দিন)।
5. **Project configuration → Change project name** দিয়ে নাম দিন, যেমন `akr-lifestyle` →
   সাইট হবে `https://akr-lifestyle.netlify.app`।
6. **Project configuration → Build & deploy → Functions → Region** থাকলে Neon-এর রিজিয়নের সাথে মিলিয়ে দিন।

### Environment variables (Netlify-তে বসাবেন)

র‍্যান্ডম সিক্রেট বানাতে (দুইবার চালিয়ে দুটো আলাদা মান নিন):

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

| নাম | মান |
|---|---|
| `NODE_VERSION` | `22` |
| `DATABASE_URL` | Neon-এর **Pooled** connection string |
| `NEXT_PUBLIC_SITE_URL` | `https://akr-lifestyle.netlify.app` (আপনার আসল সাইট URL, শেষে `/` ছাড়া) |
| `BETTER_AUTH_URL` | উপরেরটার মতোই একই URL |
| `BETTER_AUTH_SECRET` | র‍্যান্ডম সিক্রেট #১ |
| `CRON_SECRET` | র‍্যান্ডম সিক্রেট #২ |
| `AUTH_REQUIRE_EMAIL_VERIFICATION` | `false` (ইমেইল ঠিকমতো চললে পরে `true`) |
| `STORAGE_PROVIDER` | `s3` |
| `S3_ENDPOINT` | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `S3_REGION` | `auto` |
| `S3_BUCKET` | `akr-media` |
| `S3_ACCESS_KEY_ID` | R2 token-এর Access Key ID |
| `S3_SECRET_ACCESS_KEY` | R2 token-এর Secret |
| `S3_PUBLIC_URL` | `https://pub-xxxxxxxx.r2.dev` |
| `S3_FORCE_PATH_STYLE` | `false` |
| `EMAIL_PROVIDER` | `smtp` (ধাপ ৬ করার আগ পর্যন্ত `console`) |
| `EMAIL_FROM` | `AKR Lifestyle <আপনার-gmail@gmail.com>` |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `465` |
| `SMTP_SECURE` | `true` |
| `SMTP_USER` | আপনার Gmail |
| `SMTP_PASSWORD` | Gmail App Password (ধাপ ৬) |
| `STORE_NOTIFICATION_EMAIL` | নতুন অর্ডারের নোটিফিকেশন যে ইমেইলে যাবে |
| `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWORD` | এখন খালি রাখুন (শুধু ক্যাশ অন ডেলিভারি চলবে); মার্চেন্ট অ্যাকাউন্ট হলে বসাবেন, তখন `SSLCOMMERZ_SANDBOX=false` |
| `GOOGLE_GENERATIVE_AI_API_KEY` | ঐচ্ছিক — ShopBuddy AI চাইলে Google AI Studio থেকে ফ্রি key |

> ⚠️ `NEXT_PUBLIC_SITE_URL` বদলালে আবার deploy করতে হবে (build-এর সময় কোডে বসে যায়)।
> ⚠️ লোকাল `.env`-এর `ADMIN_PASSWORD`, `TEST_DATABASE_URL` Netlify-তে দেবেন না।

---

## ধাপ ৫ — মেইনটেন্যান্স ক্রন (cron-job.org)

এটা মেয়াদোত্তীর্ণ unpaid অর্ডার বাতিল করে স্টক ফেরত দেয়, পুরনো কার্ট/সেশন পরিষ্কার করে।

1. <https://cron-job.org> এ ফ্রি অ্যাকাউন্ট → **Create cronjob**।
2. URL: `https://akr-lifestyle.netlify.app/api/cron/maintenance`
3. Schedule: **প্রতি ৬০ মিনিট** (SSLCommerz চালু করলে ৩০ মিনিট)। খুব ঘন ঘন দিলে Neon-এর ফ্রি
   compute-hour দ্রুত শেষ হবে।
4. **Advanced → Headers** এ যোগ করুন: `Authorization` = `Bearer <আপনার CRON_SECRET>`
5. সেভ করে **Test run** দিন — উত্তর `{"expiredOrders":...}` এলে ঠিক আছে; `Unauthorized` এলে হেডার ভুল।

---

## ধাপ ৬ — ইমেইল (Gmail App Password)

1. Google Account → **Security → 2-Step Verification** চালু করুন।
2. <https://myaccount.google.com/apppasswords> → নাম `AKR Lifestyle` → ১৬ অক্ষরের পাসওয়ার্ড পাবেন।
3. সেটা Netlify-তে `SMTP_PASSWORD`-এ বসান, `EMAIL_PROVIDER=smtp` করুন → **Deploys → Trigger deploy**।

---

## ধাপ ৭ — লাইভ সাইট চেক করা

1. `https://akr-lifestyle.netlify.app/api/health` খুলুন — OK দেখাতে হবে।
2. `/login` এ ধাপ ২-এর Admin ইমেইল/পাসওয়ার্ড দিয়ে ঢুকুন → `/admin`।
3. Admin থেকে সাজান:
   - **Settings**: দোকানের নাম, ফোন, ঠিকানা, পলিসি।
   - **Delivery**: ডেলিভারি জোন (ঢাকার ভেতরে/বাইরে, চার্জ) — না থাকলে চেকআউট হবে না।
   - **Categories → Brands → Products**: ছবি আপলোড করে দেখুন R2 বাকেটে ফাইল আসছে কিনা।
   - **Banners**: হোমপেজ স্লাইডার।
4. মোবাইল থেকে (অন্য নেটওয়ার্কে) সাইট খুলে একটা টেস্ট অর্ডার দিন, তারপর Admin → Orders-এ দেখুন।

> **ছবি আপলোড টিপ:** কোড ৫ MB পর্যন্ত নেয়, কিন্তু Netlify/Vercel-এর ফাংশন বড় রিকোয়েস্ট (~৪.৫ MB+)
> আটকে দিতে পারে। আপলোডের আগে ছবি ৩–৪ MB-এর নিচে রাখুন (যেমন squoosh.app দিয়ে কমিয়ে)।

---

## ধাপ ৮ — এরপর আপডেট কিভাবে করবেন

| কী বদলাবেন | কিভাবে | deploy লাগবে? |
|---|---|---|
| প্রোডাক্ট, দাম, স্টক, ছবি, ব্যানার, কুপন, সেটিংস | Admin প্যানেল থেকে | **না** — সাথে সাথে লাইভ (কিছু ক্যাশ সর্বোচ্চ ৫ মিনিট) |
| ডিজাইন বা কোড | PC-তে বদলে `git push` | হ্যাঁ — Netlify নিজে থেকে নতুন build করবে |
| ডাটাবেস স্কিমা (`prisma/migrations` নতুন) | পুশের আগে ধাপ ২-এর মতো Direct URL দিয়ে `npx prisma migrate deploy` | হ্যাঁ |

> Netlify ফ্রি প্ল্যানে প্রতিটা production deploy-এ ক্রেডিট খরচ হয়। ছোট ছোট পরিবর্তন জমিয়ে একবারে পুশ করুন।

---

## ফ্রি প্ল্যানের সীমা — যেগুলোর দিকে নজর রাখবেন

- **Netlify:** মাসে ৩০০ ক্রেডিট (deploy, ট্রাফিক, ফাংশন — সবকিছুতে খরচ হয়)। শেষ হলে **পরের মাস পর্যন্ত সাইট বন্ধ** থাকে।
  Dashboard → Usage মাঝে মাঝে দেখবেন। ৭০–৮০% পার হলে আপগ্রেড বা অন্য প্ল্যান ভাবুন।
- **Neon:** মাসে ১০০ CU-hour, ১ GB। ৫ মিনিট কেউ না এলে ডাটাবেস ঘুমায়, পরের ভিজিটে ~১ সেকেন্ড দেরিতে জাগে
  (স্বাভাবিক)। নিয়মিত ভালো ট্রাফিক হলে ঘণ্টা ফুরাতে পারে — তখন Neon-এর পেইড প্ল্যান (ব্যবহার অনুযায়ী) নিতে হবে।
- **R2:** ১০ GB ছবি — হাজার হাজার প্রোডাক্টের জন্য যথেষ্ট।
- **ব্যাকআপ:** ফ্রি প্ল্যানে লম্বা ব্যাকআপ নেই। সপ্তাহে একবার PC থেকে `pg_dump` নিন (`docs/DEPLOYMENT.md` → Backups)।

ব্যবসা বাড়লে সবচেয়ে কম খরচের আপগ্রেড: একটা ছোট VPS (মাসে ~$4–6) — `docs/DEPLOYMENT.md` অনুযায়ী
প্রজেক্ট ওভাবেই চলে।

---

## পরিশিষ্ট ক — লোকালের পুরনো ডাটা ও ছবি লাইভে নেওয়া (ঐচ্ছিক)

লোকাল ডাটাবেসে এখন ৪৮টা প্রোডাক্ট, ৩৩টা ক্যাটাগরি, ৭টা অর্ডার আছে এবং `storage/uploads`-এ ~২৬ MB ছবি।
এগুলো যদি টেস্ট/ডেমো হয়, **নতুন করে শুরু করাই ভালো** (উপরের ধাপগুলো)। আসল ডাটা হলে লাগবে:

1. লোকাল DB → `pg_dump`, তারপর Neon-এ `pg_restore`।
2. `storage/uploads`-এর সব ফাইল একই ফোল্ডার-কাঠামোয় R2 বাকেটে আপলোড (rclone দিয়ে)।
3. ডাটাবেসে ছবির লিংক `/media/...` থেকে `S3_PUBLIC_URL/...` এ বদলানো (কয়েকটা টেবিলে)।

এটা হাতে করা ঝামেলার — দরকার হলে এর জন্য একটা স্ক্রিপ্ট বানিয়ে দেওয়া যাবে।

## পরিশিষ্ট খ — Vercel দিয়ে (টেস্ট/ডেমোর জন্য)

ধাপ ১(খ), ২, ৩, ৫, ৬ একই। ধাপ ৪-এর বদলে <https://vercel.com> এ GitHub দিয়ে Import করুন, একই env বসান
(`NODE_VERSION` লাগবে না), **Settings → Functions → Region** Neon-এর সাথে মিলিয়ে দিন।
Vercel-এর ফ্রি cron দিনে একবারের বেশি চলে না, তাই cron-job.org-ই ব্যবহার করুন।
মনে রাখবেন: Vercel Hobby বাণিজ্যিক সাইটের জন্য অনুমোদিত নয়।
