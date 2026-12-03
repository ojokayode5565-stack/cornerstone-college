-- ============================================================================
-- 003_storage_buckets.sql
-- Organised Supabase Storage Buckets & Access Policies
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'gallery-images',
    'gallery-images',
    true,
    10485760, -- 10 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
  ),
  (
    'news-images',
    'news-images',
    true,
    10485760, -- 10 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
  ),
  (
    'event-images',
    'event-images',
    true,
    10485760, -- 10 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
  ),
  (
    'site-media',
    'site-media',
    true,
    104857600, -- 100 MB (supports announcement/page images & uploaded videos)
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/ogg']
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Public read access for published website media
DROP POLICY IF EXISTS "Public read access for school media buckets" ON storage.objects;
CREATE POLICY "Public read access for school media buckets"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id IN ('gallery-images', 'news-images', 'event-images', 'site-media'));

-- Authorised active admins can upload files
DROP POLICY IF EXISTS "Active admins can upload school media" ON storage.objects;
CREATE POLICY "Active admins can upload school media"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id IN ('gallery-images', 'news-images', 'event-images', 'site-media')
    AND public.is_active_admin()
  );

-- Authorised active admins can replace/update files
DROP POLICY IF EXISTS "Active admins can update school media" ON storage.objects;
CREATE POLICY "Active admins can update school media"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id IN ('gallery-images', 'news-images', 'event-images', 'site-media')
    AND public.is_active_admin()
  )
  WITH CHECK (
    bucket_id IN ('gallery-images', 'news-images', 'event-images', 'site-media')
    AND public.is_active_admin()
  );

-- Senior admins can delete any school media; editors can delete media they uploaded
DROP POLICY IF EXISTS "Active admins can delete school media" ON storage.objects;
CREATE POLICY "Active admins can delete school media"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id IN ('gallery-images', 'news-images', 'event-images', 'site-media')
    AND (
      public.has_admin_role(ARRAY['super_admin', 'admin'])
      OR (public.is_active_admin() AND owner = auth.uid())
    )
  );
