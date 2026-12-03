-- ============================================================================
-- 002_rls_policies.sql
-- Row-Level Security (RLS) & Role-Based Access Control (RBAC)
-- ============================================================================

-- Helper functions executed with definer rights to check admin roles safely
CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND is_active = true
      AND role IN ('super_admin', 'admin', 'editor')
  );
$$;

CREATE OR REPLACE FUNCTION public.has_admin_role(allowed_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND is_active = true
      AND role = ANY(allowed_roles)
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_admin() TO anon, authenticated;

REVOKE ALL ON FUNCTION public.has_admin_role(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_admin_role(text[]) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- Enable RLS on all tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.news          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gallery       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.videos        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pages         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings      ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 1. profiles policies (NO public read access)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins can read own profile" ON public.profiles;
CREATE POLICY "Admins can read own profile"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.has_admin_role(ARRAY['super_admin']));

DROP POLICY IF EXISTS "Admins can update own profile details" ON public.profiles;
CREATE POLICY "Admins can update own profile details"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR public.has_admin_role(ARRAY['super_admin']))
  WITH CHECK (id = auth.uid() OR public.has_admin_role(ARRAY['super_admin']));

DROP POLICY IF EXISTS "Super admins can insert profiles" ON public.profiles;
CREATE POLICY "Super admins can insert profiles"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (public.has_admin_role(ARRAY['super_admin']));

DROP POLICY IF EXISTS "Super admins can delete profiles" ON public.profiles;
CREATE POLICY "Super admins can delete profiles"
  ON public.profiles FOR DELETE
  TO authenticated
  USING (public.has_admin_role(ARRAY['super_admin']) AND id <> auth.uid());

-- ----------------------------------------------------------------------------
-- 2. announcements policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view published announcements" ON public.announcements;
CREATE POLICY "Public can view published announcements"
  ON public.announcements FOR SELECT
  TO anon, authenticated
  USING (
    status = 'published'
    AND (expires_at IS NULL OR expires_at > timezone('utc', now()))
  );

DROP POLICY IF EXISTS "Admins can view all announcements" ON public.announcements;
CREATE POLICY "Admins can view all announcements"
  ON public.announcements FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can insert announcements" ON public.announcements;
CREATE POLICY "Admins can insert announcements"
  ON public.announcements FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can update announcements" ON public.announcements;
CREATE POLICY "Admins can update announcements"
  ON public.announcements FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can delete announcements" ON public.announcements;
CREATE POLICY "Admins can delete announcements"
  ON public.announcements FOR DELETE
  TO authenticated
  USING (
    public.has_admin_role(ARRAY['super_admin', 'admin'])
    OR (public.is_active_admin() AND author_id = auth.uid())
  );

-- ----------------------------------------------------------------------------
-- 3. news policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view published news" ON public.news;
CREATE POLICY "Public can view published news"
  ON public.news FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

DROP POLICY IF EXISTS "Admins can view all news" ON public.news;
CREATE POLICY "Admins can view all news"
  ON public.news FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can insert news" ON public.news;
CREATE POLICY "Admins can insert news"
  ON public.news FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can update news" ON public.news;
CREATE POLICY "Admins can update news"
  ON public.news FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can delete news" ON public.news;
CREATE POLICY "Admins can delete news"
  ON public.news FOR DELETE
  TO authenticated
  USING (
    public.has_admin_role(ARRAY['super_admin', 'admin'])
    OR (public.is_active_admin() AND author_id = auth.uid())
  );

-- ----------------------------------------------------------------------------
-- 4. events policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view published events" ON public.events;
CREATE POLICY "Public can view published events"
  ON public.events FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

DROP POLICY IF EXISTS "Admins can view all events" ON public.events;
CREATE POLICY "Admins can view all events"
  ON public.events FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can insert events" ON public.events;
CREATE POLICY "Admins can insert events"
  ON public.events FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can update events" ON public.events;
CREATE POLICY "Admins can update events"
  ON public.events FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can delete events" ON public.events;
CREATE POLICY "Admins can delete events"
  ON public.events FOR DELETE
  TO authenticated
  USING (
    public.has_admin_role(ARRAY['super_admin', 'admin'])
    OR (public.is_active_admin() AND author_id = auth.uid())
  );

-- ----------------------------------------------------------------------------
-- 5. gallery policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view published gallery" ON public.gallery;
CREATE POLICY "Public can view published gallery"
  ON public.gallery FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

DROP POLICY IF EXISTS "Admins can view all gallery" ON public.gallery;
CREATE POLICY "Admins can view all gallery"
  ON public.gallery FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can insert gallery" ON public.gallery;
CREATE POLICY "Admins can insert gallery"
  ON public.gallery FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can update gallery" ON public.gallery;
CREATE POLICY "Admins can update gallery"
  ON public.gallery FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can delete gallery" ON public.gallery;
CREATE POLICY "Admins can delete gallery"
  ON public.gallery FOR DELETE
  TO authenticated
  USING (
    public.has_admin_role(ARRAY['super_admin', 'admin'])
    OR (public.is_active_admin() AND author_id = auth.uid())
  );

-- ----------------------------------------------------------------------------
-- 6. videos policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view published videos" ON public.videos;
CREATE POLICY "Public can view published videos"
  ON public.videos FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

DROP POLICY IF EXISTS "Admins can view all videos" ON public.videos;
CREATE POLICY "Admins can view all videos"
  ON public.videos FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can insert videos" ON public.videos;
CREATE POLICY "Admins can insert videos"
  ON public.videos FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can update videos" ON public.videos;
CREATE POLICY "Admins can update videos"
  ON public.videos FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can delete videos" ON public.videos;
CREATE POLICY "Admins can delete videos"
  ON public.videos FOR DELETE
  TO authenticated
  USING (
    public.has_admin_role(ARRAY['super_admin', 'admin'])
    OR (public.is_active_admin() AND author_id = auth.uid())
  );

-- ----------------------------------------------------------------------------
-- 7. pages policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view published pages" ON public.pages;
CREATE POLICY "Public can view published pages"
  ON public.pages FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

DROP POLICY IF EXISTS "Admins can view all pages" ON public.pages;
CREATE POLICY "Admins can view all pages"
  ON public.pages FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can insert pages" ON public.pages;
CREATE POLICY "Admins can insert pages"
  ON public.pages FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can update pages" ON public.pages;
CREATE POLICY "Admins can update pages"
  ON public.pages FOR UPDATE
  TO authenticated
  USING (public.is_active_admin())
  WITH CHECK (public.is_active_admin());

DROP POLICY IF EXISTS "Admins can delete pages" ON public.pages;
CREATE POLICY "Admins can delete pages"
  ON public.pages FOR DELETE
  TO authenticated
  USING (public.has_admin_role(ARRAY['super_admin', 'admin']));

-- ----------------------------------------------------------------------------
-- 8. settings policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public can view public settings" ON public.settings;
CREATE POLICY "Public can view public settings"
  ON public.settings FOR SELECT
  TO anon, authenticated
  USING (is_public = true);

DROP POLICY IF EXISTS "Admins can view all settings" ON public.settings;
CREATE POLICY "Admins can view all settings"
  ON public.settings FOR SELECT
  TO authenticated
  USING (public.is_active_admin());

DROP POLICY IF EXISTS "Senior admins can insert settings" ON public.settings;
CREATE POLICY "Senior admins can insert settings"
  ON public.settings FOR INSERT
  TO authenticated
  WITH CHECK (public.has_admin_role(ARRAY['super_admin', 'admin']));

DROP POLICY IF EXISTS "Senior admins can update settings" ON public.settings;
CREATE POLICY "Senior admins can update settings"
  ON public.settings FOR UPDATE
  TO authenticated
  USING (public.has_admin_role(ARRAY['super_admin', 'admin']))
  WITH CHECK (public.has_admin_role(ARRAY['super_admin', 'admin']));

DROP POLICY IF EXISTS "Senior admins can delete settings" ON public.settings;
CREATE POLICY "Senior admins can delete settings"
  ON public.settings FOR DELETE
  TO authenticated
  USING (public.has_admin_role(ARRAY['super_admin', 'admin']));
