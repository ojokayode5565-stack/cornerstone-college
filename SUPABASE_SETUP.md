# Supabase Setup & Deployment Guide

Follow these steps to connect **Christ the Cornerstone Model College** to your Supabase project.

## 1. Create a Supabase Project
1. Sign in to [Supabase](https://supabase.com) and create a new project.
2. Open **Project Settings → API** and copy:
   - **Project URL** (`SUPABASE_URL`)
   - **anon / public key** (`SUPABASE_ANON_KEY`)

> **Security Note:** Never put your `service_role` key in any frontend HTML/JS file or commit `.env` to Git.

## 2. Run SQL Migrations
In your Supabase Dashboard, open **SQL Editor** and run the four migration files in order:

1. `supabase/migrations/001_schema.sql` — Creates `profiles`, `announcements`, `news`, `events`, `gallery`, `videos`, `pages`, `settings`, indexes, and triggers.
2. `supabase/migrations/002_rls_policies.sql` — Enables Row-Level Security (RLS) and role-based policies (`super_admin`, `admin`, `editor`) plus public read-only policies for published content.
3. `supabase/migrations/003_storage_buckets.sql` — Creates `gallery-images`, `news-images`, `event-images`, and `site-media` storage buckets with admin-only upload/update/delete policies.
4. `supabase/migrations/004_realtime_and_seed.sql` — Enables Supabase Realtime for public tables and seeds initial published website content.

## 3. Create the First Authorised Administrator
Public administrator self-registration is intentionally disabled. To authorize your first administrator:

1. In Supabase Dashboard, go to **Authentication → Users → Add user → Create new user**.
2. Enter the administrator's email and a strong password, and check **Auto Confirm User**.
3. Copy the new user's **User UID**, then run this SQL in **SQL Editor**:

```sql
INSERT INTO public.profiles (id, email, full_name, role, is_active)
VALUES (
  'PASTE-USER-UUID-HERE',
  'admin@cornerstonecollege.com',
  'School Administrator',
  'super_admin',
  true
)
ON CONFLICT (id) DO UPDATE SET
  role = EXCLUDED.role,
  is_active = true;
```

4. In **Authentication → URL Configuration**, add your site URLs to **Redirect URLs** (for example `http://localhost:3000/admin-login.html` and your production GitHub Pages URL `https://<username>.github.io/<repo>/admin-login.html`) so password reset links work smoothly.

## 4. Configure Environment Variables Locally
1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Fill in `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `.env`.
3. Generate the public client config file (`assets/js/env.js`):
   ```bash
   npm run build:config
   ```
4. Start a local web server and open `http://localhost:3000`:
   ```bash
   npm start
   ```

## 5. GitHub Pages Deployment
In your GitHub repository **Settings → Secrets and variables → Actions → Variables**, add:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

The workflow `.github/workflows/static.yml` automatically runs `node scripts/build-config.mjs` during deployment when those variables are set.
