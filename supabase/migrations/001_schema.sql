-- ============================================================================
-- 001_schema.sql
-- Christ the Cornerstone Model College — Core PostgreSQL Schema
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Trigger helpers: updated_at & published_at
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = timezone('utc', now());
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_published_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = 'published' AND NEW.published_at IS NULL THEN
    NEW.published_at = timezone('utc', now());
  ELSIF NEW.status = 'draft' THEN
    NEW.published_at = COALESCE(NEW.published_at, NULL);
  END IF;
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. profiles (Administrator profiles & roles)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id          uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email       text NOT NULL UNIQUE,
  full_name   text NOT NULL DEFAULT 'Administrator',
  role        text NOT NULL DEFAULT 'admin' CHECK (role IN ('super_admin', 'admin', 'editor')),
  avatar_url  text,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at  timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_profiles_role_active ON public.profiles (role, is_active);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Prevent non-super_admin users from escalating their own role or active status
CREATE OR REPLACE FUNCTION public.protect_profile_role_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    -- SQL Editor / service_role bypass
    RETURN NEW;
  END IF;

  SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid() AND is_active = true;

  IF caller_role IS DISTINCT FROM 'super_admin' THEN
    NEW.role := OLD.role;
    NEW.is_active := OLD.is_active;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_protect_role ON public.profiles;
CREATE TRIGGER trg_profiles_protect_role
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_role_columns();

-- ----------------------------------------------------------------------------
-- 2. announcements (School announcements and notices)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.announcements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title        text NOT NULL CHECK (char_length(trim(title)) > 0),
  content      text NOT NULL CHECK (char_length(trim(content)) > 0),
  category     text NOT NULL DEFAULT 'general'
                 CHECK (category IN ('general', 'academic', 'admissions', 'urgent', 'holiday')),
  priority     text NOT NULL DEFAULT 'normal'
                 CHECK (priority IN ('normal', 'important', 'urgent')),
  is_pinned    boolean NOT NULL DEFAULT false,
  image_url    text,
  storage_path text,
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at timestamptz,
  expires_at   timestamptz,
  author_id    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at   timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_announcements_public
  ON public.announcements (status, is_pinned DESC, published_at DESC);

DROP TRIGGER IF EXISTS trg_announcements_updated_at ON public.announcements;
CREATE TRIGGER trg_announcements_updated_at
  BEFORE UPDATE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_announcements_published_at ON public.announcements;
CREATE TRIGGER trg_announcements_published_at
  BEFORE INSERT OR UPDATE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.handle_published_at();

-- ----------------------------------------------------------------------------
-- 3. news (News articles and publications)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.news (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title        text NOT NULL CHECK (char_length(trim(title)) > 0),
  slug         text NOT NULL UNIQUE,
  summary      text,
  content      text NOT NULL CHECK (char_length(trim(content)) > 0),
  category     text NOT NULL DEFAULT 'school-life'
                 CHECK (category IN ('school-life', 'academics', 'achievements', 'stem', 'sports', 'community')),
  image_url    text,
  storage_path text,
  is_featured  boolean NOT NULL DEFAULT false,
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at timestamptz,
  author_id    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at   timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_news_public
  ON public.news (status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_news_category
  ON public.news (category, status);

DROP TRIGGER IF EXISTS trg_news_updated_at ON public.news;
CREATE TRIGGER trg_news_updated_at
  BEFORE UPDATE ON public.news
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_news_published_at ON public.news;
CREATE TRIGGER trg_news_published_at
  BEFORE INSERT OR UPDATE ON public.news
  FOR EACH ROW EXECUTE FUNCTION public.handle_published_at();

-- ----------------------------------------------------------------------------
-- 4. events (Upcoming and past school events)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title        text NOT NULL CHECK (char_length(trim(title)) > 0),
  description  text NOT NULL CHECK (char_length(trim(description)) > 0),
  event_date   timestamptz NOT NULL,
  end_date     timestamptz,
  location     text NOT NULL DEFAULT 'Main Campus, New Iyaji Layout, Oyo',
  category     text NOT NULL DEFAULT 'academic'
                 CHECK (category IN ('academic', 'sports', 'cultural', 'spiritual', 'admissions', 'pta')),
  image_url    text,
  storage_path text,
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at timestamptz,
  author_id    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at   timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_event_dates CHECK (end_date IS NULL OR end_date >= event_date)
);

CREATE INDEX IF NOT EXISTS idx_events_public
  ON public.events (status, event_date ASC);

DROP TRIGGER IF EXISTS trg_events_updated_at ON public.events;
CREATE TRIGGER trg_events_updated_at
  BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_events_published_at ON public.events;
CREATE TRIGGER trg_events_published_at
  BEFORE INSERT OR UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.handle_published_at();

-- ----------------------------------------------------------------------------
-- 5. gallery (School photographs and media information)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gallery (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title        text NOT NULL CHECK (char_length(trim(title)) > 0),
  description  text,
  category     text NOT NULL CHECK (category IN ('stem', 'clubs', 'sports', 'arts', 'campus')),
  image_url    text NOT NULL CHECK (char_length(trim(image_url)) > 0),
  storage_path text,
  sort_order   integer NOT NULL DEFAULT 0,
  status       text NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
  published_at timestamptz,
  author_id    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at   timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_gallery_category_public
  ON public.gallery (category, status, sort_order ASC, created_at DESC);

DROP TRIGGER IF EXISTS trg_gallery_updated_at ON public.gallery;
CREATE TRIGGER trg_gallery_updated_at
  BEFORE UPDATE ON public.gallery
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_gallery_published_at ON public.gallery;
CREATE TRIGGER trg_gallery_published_at
  BEFORE INSERT OR UPDATE ON public.gallery
  FOR EACH ROW EXECUTE FUNCTION public.handle_published_at();

-- ----------------------------------------------------------------------------
-- 6. videos (Home page student & showcase videos)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.videos (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title         text NOT NULL CHECK (char_length(trim(title)) > 0),
  description   text,
  video_type    text NOT NULL DEFAULT 'youtube' CHECK (video_type IN ('youtube', 'file')),
  video_url     text NOT NULL CHECK (char_length(trim(video_url)) > 0),
  storage_path  text,
  thumbnail_url text,
  sort_order    integer NOT NULL DEFAULT 0,
  status        text NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
  published_at  timestamptz,
  author_id     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at    timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_videos_public
  ON public.videos (status, sort_order ASC, created_at DESC);

DROP TRIGGER IF EXISTS trg_videos_updated_at ON public.videos;
CREATE TRIGGER trg_videos_updated_at
  BEFORE UPDATE ON public.videos
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_videos_published_at ON public.videos;
CREATE TRIGGER trg_videos_published_at
  BEFORE INSERT OR UPDATE ON public.videos
  FOR EACH ROW EXECUTE FUNCTION public.handle_published_at();

-- ----------------------------------------------------------------------------
-- 7. pages (Editable school website page content, academics & achievements)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pages (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug         text NOT NULL UNIQUE,
  page_group   text NOT NULL DEFAULT 'general'
                 CHECK (page_group IN ('home', 'about', 'academics', 'admissions', 'achievements', 'general')),
  title        text NOT NULL CHECK (char_length(trim(title)) > 0),
  subtitle     text,
  content      text NOT NULL DEFAULT '',
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
  image_url    text,
  storage_path text,
  status       text NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
  published_at timestamptz,
  updated_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at   timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_pages_group_status
  ON public.pages (page_group, status);

DROP TRIGGER IF EXISTS trg_pages_updated_at ON public.pages;
CREATE TRIGGER trg_pages_updated_at
  BEFORE UPDATE ON public.pages
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_pages_published_at ON public.pages;
CREATE TRIGGER trg_pages_published_at
  BEFORE INSERT OR UPDATE ON public.pages
  FOR EACH ROW EXECUTE FUNCTION public.handle_published_at();

-- ----------------------------------------------------------------------------
-- 8. settings (School website settings and general information)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.settings (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key   text NOT NULL UNIQUE,
  setting_value jsonb NOT NULL DEFAULT '{}'::jsonb,
  description   text,
  is_public     boolean NOT NULL DEFAULT true,
  updated_by    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at    timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_settings_public ON public.settings (is_public, setting_key);

DROP TRIGGER IF EXISTS trg_settings_updated_at ON public.settings;
CREATE TRIGGER trg_settings_updated_at
  BEFORE UPDATE ON public.settings
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
