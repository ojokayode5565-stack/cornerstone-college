/* ==========================================================================
   CORNERSTONE COLLEGE — SHARED SUPABASE CLIENT & UTILITIES
   Uses only public SUPABASE_URL and SUPABASE_ANON_KEY from window.__ENV__.
   Never place service role secrets in frontend code.
   ========================================================================== */

(function (global) {
  'use strict';

  const BUCKETS = {
    gallery: 'gallery-images',
    news: 'news-images',
    events: 'event-images',
    announcements: 'site-media',
    pages: 'site-media',
    videos: 'site-media'
  };

  let _client = null;

  function getEnvConfig() {
    const env = global.__ENV__ || {};
    return {
      url: (env.SUPABASE_URL || '').trim(),
      anonKey: (env.SUPABASE_ANON_KEY || '').trim()
    };
  }

  function isSupabaseConfigured() {
    const { url, anonKey } = getEnvConfig();
    return Boolean(
      url &&
      anonKey &&
      /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) &&
      !url.includes('your-project-ref') &&
      !anonKey.includes('your-supabase-anon')
    );
  }

  function getSupabase() {
    if (_client) return _client;
    if (!isSupabaseConfigured()) return null;
    if (!global.supabase || typeof global.supabase.createClient !== 'function') {
      console.error('Supabase JS SDK failed to load.');
      return null;
    }

    const { url, anonKey } = getEnvConfig();
    _client = global.supabase.createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'ccmc_supabase_auth'
      },
      realtime: {
        params: {
          eventsPerSecond: 5
        }
      }
    });
    return _client;
  }

  async function withRetry(fn, opts) {
    const retries = opts && typeof opts.retries === 'number' ? opts.retries : 2;
    const delayMs = opts && typeof opts.delayMs === 'number' ? opts.delayMs : 600;
    let lastErr;

    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        const status = err && (err.status || err.code);
        // Do not retry client/permission/auth errors (4xx)
        if (status && Number(status) >= 400 && Number(status) < 500) {
          throw err;
        }
        if (attempt < retries) {
          await new Promise(resolve => setTimeout(resolve, delayMs * Math.pow(2, attempt)));
        }
      }
    }
    throw lastErr;
  }

  function escHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-NG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-NG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function slugify(text) {
    const base = String(text || 'item')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
    return (base || 'item') + '-' + Date.now().toString(36);
  }

  function extractYouTubeId(url) {
    if (!url) return null;
    const m = String(url).match(/(?:youtube\.com\/embed\/|youtube\.com\/watch\?v=|youtube\.com\/shorts\/|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
  }

  function normalizeYouTubeUrl(url) {
    const id = extractYouTubeId(url);
    if (id) return 'https://www.youtube.com/embed/' + id;
    return String(url || '').trim();
  }

  function sanitizeFilename(name) {
    return String(name || 'file')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'upload';
  }

  async function optimizeImageFile(file, maxWidth = 1600, quality = 0.85) {
    if (!file || !file.type.startsWith('image/') || file.type === 'image/gif') {
      return file;
    }
    // Only compress images larger than 350 KB
    if (file.size <= 350 * 1024) return file;

    return new Promise(resolve => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        let { width, height } = img;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const outType = file.type === 'image/png' ? 'image/png' : 'image/webp';
        canvas.toBlob(
          blob => {
            if (!blob || blob.size >= file.size) {
              resolve(file);
              return;
            }
            const ext = outType === 'image/png' ? '.png' : '.webp';
            const cleanName = file.name.replace(/\.[^.]+$/, '') + ext;
            resolve(new File([blob], cleanName, { type: outType, lastModified: Date.now() }));
          },
          outType,
          quality
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      };
      img.src = objectUrl;
    });
  }

  async function uploadMediaFile(bucket, folder, file, options) {
    const client = getSupabase();
    if (!client) throw new Error('Supabase is not configured.');

    const opts = options || {};
    const maxBytes = opts.maxBytes || 10 * 1024 * 1024;
    const allowedPrefixes = opts.allowedPrefixes || ['image/'];

    const isAllowed = allowedPrefixes.some(prefix => file.type.startsWith(prefix));
    if (!isAllowed) {
      throw new Error('Unsupported file type: ' + (file.type || 'unknown'));
    }

    let uploadTarget = file;
    if (file.type.startsWith('image/') && opts.optimize !== false) {
      uploadTarget = await optimizeImageFile(file);
    }

    if (uploadTarget.size > maxBytes) {
      const mb = Math.round(maxBytes / (1024 * 1024));
      throw new Error(`File exceeds maximum allowed size (${mb} MB).`);
    }

    const safeName = sanitizeFilename(uploadTarget.name);
    const uniquePath = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;

    const { error: uploadErr } = await client.storage
      .from(bucket)
      .upload(uniquePath, uploadTarget, {
        cacheControl: '3600',
        upsert: false,
        contentType: uploadTarget.type
      });

    if (uploadErr) throw uploadErr;

    const { data: pubData } = client.storage.from(bucket).getPublicUrl(uniquePath);
    return {
      publicUrl: pubData.publicUrl,
      storagePath: uniquePath
    };
  }

  async function deleteStorageFile(bucket, storagePath) {
    if (!bucket || !storagePath) return;
    const client = getSupabase();
    if (!client) return;
    try {
      await client.storage.from(bucket).remove([storagePath]);
    } catch (err) {
      console.warn('Storage cleanup warning:', err);
    }
  }

  global.CornerstoneSB = {
    BUCKETS,
    getEnvConfig,
    isSupabaseConfigured,
    getSupabase,
    withRetry,
    escHtml,
    formatDate,
    formatDateTime,
    slugify,
    extractYouTubeId,
    normalizeYouTubeUrl,
    uploadMediaFile,
    deleteStorageFile
  };
})(window);
