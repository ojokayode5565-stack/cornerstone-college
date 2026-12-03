/* ==========================================================================
   CORNERSTONE COLLEGE — PUBLIC WEBSITE SUPABASE INTEGRATION
   Fetches published content from Supabase PostgreSQL & Storage, handles
   caching, pagination, loading/error states, retry, and Realtime updates.
   ========================================================================== */

(function (global) {
  'use strict';

  const SB = global.CornerstoneSB;
  const CACHE_TTL_MS = 20 * 1000;
  const memCache = new Map();
  const sliderTimers = new Map();
  let realtimeChannel = null;

  const pubState = {
    newsPage: 1,
    newsPageSize: 3,
    eventsFilter: 'upcoming',
    eventsPage: 1,
    eventsPageSize: 4
  };

  // ============================================================
  // CACHE HELPERS (in-memory + sessionStorage with TTL)
  // ============================================================
  function getCached(key) {
    const now = Date.now();
    const mem = memCache.get(key);
    if (mem && now - mem.ts < CACHE_TTL_MS) return mem.data;
    try {
      const raw = sessionStorage.getItem('ccmc_pub_' + key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && now - parsed.ts < CACHE_TTL_MS) {
          memCache.set(key, parsed);
          return parsed.data;
        }
      }
    } catch { /* ignore storage restrictions */ }
    return null;
  }

  function setCached(key, data) {
    const entry = { ts: Date.now(), data };
    memCache.set(key, entry);
    try {
      sessionStorage.setItem('ccmc_pub_' + key, JSON.stringify(entry));
    } catch { /* ignore */ }
  }

  function invalidateCache(prefix) {
    for (const k of Array.from(memCache.keys())) {
      if (k.startsWith(prefix)) memCache.delete(k);
    }
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith('ccmc_pub_' + prefix)) {
          sessionStorage.removeItem(k);
        }
      }
    } catch { /* ignore */ }
  }

  function refreshAnimations(root) {
    if (typeof global.observeFadeElements === 'function') {
      global.observeFadeElements(root);
    } else {
      (root || document).querySelectorAll('.fade-up').forEach(el => el.classList.add('animated'));
    }
  }

  // ============================================================
  // SETTINGS HYDRATION (all public pages)
  // ============================================================
  async function loadPublicSettings(bypassCache = false) {
    const client = SB.getSupabase();
    if (!client) return;

    const cacheKey = 'settings_school_info';
    let info = !bypassCache ? getCached(cacheKey) : null;

    if (!info) {
      try {
        const { data, error } = await SB.withRetry(() =>
          client
            .from('settings')
            .select('setting_value')
            .eq('setting_key', 'school_info')
            .eq('is_public', true)
            .maybeSingle()
        );
        if (error) throw error;
        if (data && data.setting_value) {
          info = data.setting_value;
          setCached(cacheKey, info);
        }
      } catch (err) {
        console.warn('Settings load skipped:', err.message || err);
        return;
      }
    }

    if (!info) return;

    document.querySelectorAll('[data-setting]').forEach(el => {
      const key = el.dataset.setting;
      if (!info[key]) return;
      if (key === 'whatsapp_link') {
        el.href = `https://wa.me/${String(info.whatsapp_number || '').replace(/\D/g, '')}`;
      } else if (key === 'phone_link') {
        el.href = `tel:${String(info.phone_primary || '').replace(/\s+/g, '')}`;
        el.textContent = info.phone_primary;
      } else if (key === 'email_info_link') {
        el.href = `mailto:${info.email_info}`;
        el.textContent = info.email_info;
      } else if (key === 'email_admissions_link') {
        el.href = `mailto:${info.email_admissions}`;
        el.textContent = info.email_admissions;
      } else {
        el.textContent = info[key];
      }
    });

    if (info.admissions_badge) {
      document.querySelectorAll('[data-setting="admissions_badge"]').forEach(el => {
        el.textContent = info.admissions_badge;
      });
    }
    if (info.academic_session) {
      document.querySelectorAll('[data-setting="academic_session"]').forEach(el => {
        el.textContent = info.academic_session;
      });
    }
  }

  // ============================================================
  // HOME: ANNOUNCEMENTS
  // ============================================================
  async function loadPublicAnnouncements(bypassCache = false) {
    const container = document.getElementById('publicAnnouncementsGrid');
    if (!container) return;

    if (!SB.isSupabaseConfigured()) {
      container.innerHTML = '<div class="pub-state-box">Connect Supabase in <code>.env</code> to load live school announcements.</div>';
      return;
    }

    const client = SB.getSupabase();
    const cacheKey = 'announcements_list';
    let items = !bypassCache ? getCached(cacheKey) : null;

    if (!items) {
      container.innerHTML = '<div class="pub-state-box">Loading latest school announcements...</div>';
      try {
        const nowIso = new Date().toISOString();
        const { data, error } = await SB.withRetry(() =>
          client
            .from('announcements')
            .select('id, title, content, category, priority, is_pinned, image_url, published_at, expires_at')
            .eq('status', 'published')
            .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
            .order('is_pinned', { ascending: false })
            .order('published_at', { ascending: false })
            .limit(6)
        );
        if (error) throw error;
        items = data || [];
        setCached(cacheKey, items);
      } catch (err) {
        container.innerHTML = `
          <div class="pub-state-box">
            <p style="margin-bottom:12px;">Unable to load announcements right now.</p>
            <button type="button" class="btn btn-outline btn-sm" id="retryAnnBtn">Retry</button>
          </div>`;
        document.getElementById('retryAnnBtn')?.addEventListener('click', () => loadPublicAnnouncements(true));
        return;
      }
    }

    if (!items.length) {
      container.innerHTML = '<div class="pub-state-box">No active announcements at the moment. Please check back soon.</div>';
      return;
    }

    container.innerHTML = items.map((a, idx) => `
      <article class="announcement-card priority-${SB.escHtml(a.priority)} fade-up stagger-${(idx % 3) + 1}">
        <div class="announcement-meta">
          <span class="announcement-badge ${SB.escHtml(a.priority)}">
            ${a.is_pinned ? '📌 ' : ''}${SB.escHtml(a.category)}
          </span>
          <span class="announcement-date">${SB.formatDate(a.published_at)}</span>
        </div>
        <h3>${SB.escHtml(a.title)}</h3>
        <p>${SB.escHtml(a.content)}</p>
        ${a.image_url ? `<img src="${SB.escHtml(a.image_url)}" alt="${SB.escHtml(a.title)}" class="announcement-thumb" loading="lazy" />` : ''}
      </article>
    `).join('');

    refreshAnimations(container);
  }

  // ============================================================
  // HOME: VIDEOS
  // ============================================================
  async function loadPublicVideos(bypassCache = false) {
    const container = document.getElementById('publicVideoGrid');
    if (!container) return;

    if (!SB.isSupabaseConfigured()) return;

    const client = SB.getSupabase();
    const cacheKey = 'videos_list';
    let videos = !bypassCache ? getCached(cacheKey) : null;

    if (!videos) {
      try {
        const { data, error } = await SB.withRetry(() =>
          client
            .from('videos')
            .select('id, title, description, video_type, video_url')
            .eq('status', 'published')
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: false })
        );
        if (error) throw error;
        videos = data || [];
        setCached(cacheKey, videos);
      } catch (err) {
        console.warn('Video load failed:', err);
        return;
      }
    }

    if (!videos.length) {
      container.innerHTML = '<p style="color:rgba(255,255,255,0.65);text-align:center;grid-column:1/-1;">No published videos available right now.</p>';
      return;
    }

    container.innerHTML = videos.map((v, idx) => {
      const embed = v.video_type === 'youtube'
        ? `<iframe src="${SB.escHtml(SB.normalizeYouTubeUrl(v.video_url))}" title="${SB.escHtml(v.title)}" allowfullscreen loading="lazy"></iframe>`
        : `<video src="${SB.escHtml(v.video_url)}" controls preload="metadata" style="position:absolute;top:0;left:0;width:100%;height:100%;background:#000;"></video>`;
      return `
        <div class="video-test-card fade-up stagger-${(idx % 2) + 1}">
          <div class="video-iframe-wrapper">${embed}</div>
          <div class="video-info">
            <h4>${SB.escHtml(v.title)}</h4>
            <p>${SB.escHtml(v.description || '')}</p>
          </div>
        </div>
      `;
    }).join('');

    refreshAnimations(container);
  }

  // ============================================================
  // HOME: NEWS & ARTICLES (with pagination & reader modal)
  // ============================================================
  function openArticleModal(article) {
    const backdrop = document.getElementById('pubArticleModalBackdrop');
    const body = document.getElementById('pubArticleModalContent');
    if (!backdrop || !body || !article) return;

    body.innerHTML = `
      <span class="announcement-badge">${SB.escHtml(article.category)}</span>
      <p style="font-size:0.85rem;color:var(--muted);margin:8px 0 4px;">Published ${SB.formatDate(article.published_at)}</p>
      <h2 style="font-size:1.75rem;color:var(--primary-dark);margin-bottom:12px;">${SB.escHtml(article.title)}</h2>
      ${article.image_url ? `<img src="${SB.escHtml(article.image_url)}" alt="${SB.escHtml(article.title)}" />` : ''}
      <div style="color:var(--ink);line-height:1.8;white-space:pre-line;font-size:1rem;">${SB.escHtml(article.content)}</div>
    `;
    backdrop.classList.add('open');
  }

  async function loadPublicNews(page = pubState.newsPage, bypassCache = false) {
    const container = document.getElementById('publicNewsGrid');
    const pagEl = document.getElementById('publicNewsPagination');
    if (!container) return;

    pubState.newsPage = page;

    if (!SB.isSupabaseConfigured()) {
      container.innerHTML = '<div class="pub-state-box">Connect Supabase in <code>.env</code> to display school news and articles.</div>';
      return;
    }

    const client = SB.getSupabase();
    const cacheKey = `news_p${page}`;
    let result = !bypassCache ? getCached(cacheKey) : null;

    if (!result) {
      container.innerHTML = '<div class="pub-state-box">Loading latest news...</div>';
      try {
        const from = (page - 1) * pubState.newsPageSize;
        const to = from + pubState.newsPageSize - 1;
        const { data, count, error } = await SB.withRetry(() =>
          client
            .from('news')
            .select('id, title, slug, summary, content, category, image_url, is_featured, published_at', { count: 'exact' })
            .eq('status', 'published')
            .order('is_featured', { ascending: false })
            .order('published_at', { ascending: false })
            .range(from, to)
        );
        if (error) throw error;
        result = { items: data || [], total: count || 0 };
        setCached(cacheKey, result);
      } catch (err) {
        container.innerHTML = `
          <div class="pub-state-box">
            <p style="margin-bottom:12px;">Unable to load news articles right now.</p>
            <button type="button" class="btn btn-outline btn-sm" id="retryNewsBtn">Retry</button>
          </div>`;
        document.getElementById('retryNewsBtn')?.addEventListener('click', () => loadPublicNews(page, true));
        return;
      }
    }

    const { items, total } = result;
    if (!items.length) {
      container.innerHTML = '<div class="pub-state-box">No published news articles yet. Check back soon for school stories and updates.</div>';
      if (pagEl) pagEl.innerHTML = '';
      return;
    }

    container.innerHTML = items.map((n, idx) => `
      <article class="news-card fade-up stagger-${(idx % 3) + 1}">
        <div class="news-card-media">
          <img src="${SB.escHtml(n.image_url || 'assets/img/hero1.jpg')}" alt="${SB.escHtml(n.title)}" loading="lazy" />
          <span class="news-card-cat">${SB.escHtml(n.category)}</span>
        </div>
        <div class="news-card-body">
          <div class="news-card-date">${SB.formatDate(n.published_at)}</div>
          <h3>${SB.escHtml(n.title)}</h3>
          <p>${SB.escHtml(n.summary || n.content.slice(0, 140) + '...')}</p>
          <button type="button" class="news-read-btn" data-news-id="${n.id}">Read Full Article →</button>
        </div>
      </article>
    `).join('');

    container.querySelectorAll('[data-news-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const found = items.find(x => x.id === btn.dataset.newsId);
        openArticleModal(found);
      });
    });

    if (pagEl) {
      const totalPages = Math.ceil(total / pubState.newsPageSize);
      if (totalPages > 1) {
        pagEl.innerHTML = `
          <button type="button" class="btn btn-outline btn-sm" ${page <= 1 ? 'disabled' : ''} id="pubNewsPrev">← Previous</button>
          <span style="align-self:center;font-size:0.88rem;color:var(--muted);">Page ${page} of ${totalPages}</span>
          <button type="button" class="btn btn-outline btn-sm" ${page >= totalPages ? 'disabled' : ''} id="pubNewsNext">Next →</button>
        `;
        document.getElementById('pubNewsPrev')?.addEventListener('click', () => loadPublicNews(page - 1));
        document.getElementById('pubNewsNext')?.addEventListener('click', () => loadPublicNews(page + 1));
      } else {
        pagEl.innerHTML = '';
      }
    }

    refreshAnimations(container);
  }

  // ============================================================
  // HOME: EVENTS & ACTIVITIES (upcoming / past / all + pagination)
  // ============================================================
  async function loadPublicEvents(filter = pubState.eventsFilter, page = pubState.eventsPage, bypassCache = false) {
    const container = document.getElementById('publicEventsGrid');
    const pagEl = document.getElementById('publicEventsPagination');
    if (!container) return;

    pubState.eventsFilter = filter;
    pubState.eventsPage = page;

    if (!SB.isSupabaseConfigured()) {
      container.innerHTML = '<div class="pub-state-box">Connect Supabase in <code>.env</code> to display upcoming school events.</div>';
      return;
    }

    const client = SB.getSupabase();
    const cacheKey = `events_${filter}_p${page}`;
    let result = !bypassCache ? getCached(cacheKey) : null;

    if (!result) {
      container.innerHTML = '<div class="pub-state-box">Loading school calendar events...</div>';
      try {
        const nowIso = new Date().toISOString();
        const from = (page - 1) * pubState.eventsPageSize;
        const to = from + pubState.eventsPageSize - 1;

        let query = client
          .from('events')
          .select('id, title, description, event_date, end_date, location, category, image_url', { count: 'exact' })
          .eq('status', 'published');

        if (filter === 'upcoming') {
          query = query.gte('event_date', nowIso).order('event_date', { ascending: true });
        } else if (filter === 'past') {
          query = query.lt('event_date', nowIso).order('event_date', { ascending: false });
        } else {
          query = query.order('event_date', { ascending: true });
        }

        const { data, count, error } = await SB.withRetry(() => query.range(from, to));
        if (error) throw error;
        result = { items: data || [], total: count || 0 };
        setCached(cacheKey, result);
      } catch (err) {
        container.innerHTML = `
          <div class="pub-state-box">
            <p style="margin-bottom:12px;">Unable to load events right now.</p>
            <button type="button" class="btn btn-outline btn-sm" id="retryEventsBtn">Retry</button>
          </div>`;
        document.getElementById('retryEventsBtn')?.addEventListener('click', () => loadPublicEvents(filter, page, true));
        return;
      }
    }

    const { items, total } = result;
    if (!items.length) {
      container.innerHTML = `<div class="pub-state-box">No ${filter === 'all' ? '' : filter + ' '}events scheduled right now.</div>`;
      if (pagEl) pagEl.innerHTML = '';
      return;
    }

    container.innerHTML = items.map((ev, idx) => {
      const d = new Date(ev.event_date);
      const month = Number.isNaN(d.getTime()) ? 'TBD' : d.toLocaleDateString('en-NG', { month: 'short' });
      const day = Number.isNaN(d.getTime()) ? '--' : String(d.getDate()).padStart(2, '0');
      const timeStr = Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' });
      return `
        <article class="event-card fade-up stagger-${(idx % 2) + 1}">
          <div class="event-date-box">
            <span class="ev-month">${SB.escHtml(month)}</span>
            <span class="ev-day">${SB.escHtml(day)}</span>
          </div>
          <div class="event-card-body">
            <span class="announcement-badge" style="margin-bottom:6px;">${SB.escHtml(ev.category)}</span>
            <h4>${SB.escHtml(ev.title)}</h4>
            <div class="event-card-meta">🕒 ${SB.escHtml(timeStr)} &nbsp;·&nbsp; 📍 ${SB.escHtml(ev.location)}</div>
            <p>${SB.escHtml(ev.description)}</p>
            ${ev.image_url ? `<img src="${SB.escHtml(ev.image_url)}" alt="${SB.escHtml(ev.title)}" class="event-card-img" loading="lazy" />` : ''}
          </div>
        </article>
      `;
    }).join('');

    if (pagEl) {
      const totalPages = Math.ceil(total / pubState.eventsPageSize);
      if (totalPages > 1) {
        pagEl.innerHTML = `
          <button type="button" class="btn btn-outline btn-sm" ${page <= 1 ? 'disabled' : ''} id="pubEventsPrev">← Previous</button>
          <span style="align-self:center;font-size:0.88rem;color:var(--muted);">Page ${page} of ${totalPages}</span>
          <button type="button" class="btn btn-outline btn-sm" ${page >= totalPages ? 'disabled' : ''} id="pubEventsNext">Next →</button>
        `;
        document.getElementById('pubEventsPrev')?.addEventListener('click', () => loadPublicEvents(filter, page - 1));
        document.getElementById('pubEventsNext')?.addEventListener('click', () => loadPublicEvents(filter, page + 1));
      } else {
        pagEl.innerHTML = '';
      }
    }

    refreshAnimations(container);
  }

  // ============================================================
  // PROGRAMMES: GALLERIES (stem, clubs, sports, arts)
  // ============================================================
  function buildPublicSlider(images, sliderId, dotsId, thumbsId) {
    const sliderEl = document.getElementById(sliderId);
    const dotsEl = document.getElementById(dotsId);
    const thumbsEl = document.getElementById(thumbsId);
    const wrapEl = sliderEl?.closest('.pub-gallery-wrap');
    const emptyEl = sliderEl?.closest('.gallery-section')?.querySelector('.gallery-placeholder-empty');

    if (!sliderEl) return;

    // Clear previous interval if rebuilt via Realtime
    if (sliderTimers.has(sliderId)) {
      clearInterval(sliderTimers.get(sliderId));
      sliderTimers.delete(sliderId);
    }

    if (!images || !images.length) {
      if (wrapEl) wrapEl.style.display = 'none';
      if (emptyEl) emptyEl.style.display = 'flex';
      return;
    }

    if (wrapEl) wrapEl.style.display = 'block';
    if (emptyEl) emptyEl.style.display = 'none';

    let current = 0;

    sliderEl.innerHTML = images.map((img, i) => `
      <div class="pub-gallery-slide ${i === 0 ? 'active' : ''}" data-idx="${i}">
        <img src="${SB.escHtml(img.image_url)}" alt="${SB.escHtml(img.title)}" loading="${i === 0 ? 'eager' : 'lazy'}" />
        <div class="pub-gallery-caption">${SB.escHtml(img.title)}</div>
      </div>
    `).join('');

    if (dotsEl) {
      dotsEl.innerHTML = images.map((_, i) => `
        <button type="button" class="pub-gallery-dot ${i === 0 ? 'active' : ''}" data-idx="${i}" aria-label="Slide ${i + 1}"></button>
      `).join('');
      dotsEl.querySelectorAll('.pub-gallery-dot').forEach(dot => {
        dot.addEventListener('click', () => goToSlide(parseInt(dot.dataset.idx, 10)));
      });
    }

    if (thumbsEl) {
      thumbsEl.innerHTML = images.map((img, i) => `
        <div class="pub-gallery-thumb ${i === 0 ? 'active' : ''}" data-idx="${i}">
          <img src="${SB.escHtml(img.image_url)}" alt="${SB.escHtml(img.title)}" loading="lazy" />
        </div>
      `).join('');
      thumbsEl.querySelectorAll('.pub-gallery-thumb').forEach(th => {
        th.addEventListener('click', () => goToSlide(parseInt(th.dataset.idx, 10)));
      });
    }

    const sliderSection = sliderEl.closest('.gallery-section');
    if (sliderSection) {
      const prevBtn = sliderSection.querySelector('.pub-gallery-prev');
      const nextBtn = sliderSection.querySelector('.pub-gallery-next');
      if (prevBtn) prevBtn.onclick = () => goToSlide(current - 1);
      if (nextBtn) nextBtn.onclick = () => goToSlide(current + 1);
    }

    function goToSlide(idx) {
      const slides = sliderEl.querySelectorAll('.pub-gallery-slide');
      const count = slides.length;
      if (!count) return;
      current = ((idx % count) + count) % count;
      slides.forEach((s, i) => s.classList.toggle('active', i === current));
      if (dotsEl) dotsEl.querySelectorAll('.pub-gallery-dot').forEach((d, i) => d.classList.toggle('active', i === current));
      if (thumbsEl) thumbsEl.querySelectorAll('.pub-gallery-thumb').forEach((t, i) => t.classList.toggle('active', i === current));
      resetTimer();
    }

    function resetTimer() {
      if (sliderTimers.has(sliderId)) clearInterval(sliderTimers.get(sliderId));
      const t = setInterval(() => goToSlide(current + 1), 10000);
      sliderTimers.set(sliderId, t);
    }

    resetTimer();
  }

  async function loadPublicGalleries(bypassCache = false) {
    if (!document.getElementById('gallerySlider-stem')) return;
    if (!SB.isSupabaseConfigured()) {
      ['stem', 'clubs', 'sports', 'arts'].forEach(cat => {
        buildPublicSlider([], `gallerySlider-${cat}`, `galleryDots-${cat}`, `galleryThumbs-${cat}`);
      });
      return;
    }

    const client = SB.getSupabase();
    const cacheKey = 'gallery_all';
    let grouped = !bypassCache ? getCached(cacheKey) : null;

    if (!grouped) {
      try {
        const { data, error } = await SB.withRetry(() =>
          client
            .from('gallery')
            .select('id, title, category, image_url, sort_order')
            .eq('status', 'published')
            .in('category', ['stem', 'clubs', 'sports', 'arts'])
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: false })
        );
        if (error) throw error;
        grouped = { stem: [], clubs: [], sports: [], arts: [] };
        (data || []).forEach(item => {
          if (grouped[item.category]) grouped[item.category].push(item);
        });
        setCached(cacheKey, grouped);
      } catch (err) {
        console.warn('Gallery fetch error:', err);
        return;
      }
    }

    ['stem', 'clubs', 'sports', 'arts'].forEach(cat => {
      buildPublicSlider(
        grouped[cat] || [],
        `gallerySlider-${cat}`,
        `galleryDots-${cat}`,
        `galleryThumbs-${cat}`
      );
    });
  }

  // ============================================================
  // EDITABLE PAGES HYDRATION (Home, Academics, About, Admissions)
  // ============================================================
  async function loadPublicPages(groups, bypassCache = false) {
    if (!SB.isSupabaseConfigured()) return;
    const client = SB.getSupabase();
    const cacheKey = 'pages_' + groups.join('_');
    let rows = !bypassCache ? getCached(cacheKey) : null;

    if (!rows) {
      try {
        const { data, error } = await SB.withRetry(() =>
          client
            .from('pages')
            .select('slug, page_group, title, subtitle, content, metadata, image_url')
            .eq('status', 'published')
            .in('page_group', groups)
        );
        if (error) throw error;
        rows = data || [];
        setCached(cacheKey, rows);
      } catch (err) {
        console.warn('Pages fetch skipped:', err);
        return;
      }
    }

    const bySlug = {};
    rows.forEach(r => { bySlug[r.slug] = r; });

    // Home Welcome
    if (bySlug['home-welcome']) {
      const p = bySlug['home-welcome'];
      const sec = document.getElementById('welcomeSection');
      if (sec) {
        const lbl = sec.querySelector('.section-label');
        const h2 = sec.querySelector('.director-text h2');
        const bodyP = sec.querySelector('.director-text p');
        const quoteEl = sec.querySelector('.director-text blockquote');
        const leaderName = sec.querySelector('.director-badge h5');
        const leaderRole = sec.querySelector('.director-badge small');
        const imgEl = sec.querySelector('.director-img-container img');
        if (lbl && p.subtitle) lbl.textContent = p.subtitle;
        if (h2 && p.title) h2.textContent = p.title;
        if (bodyP && p.content) bodyP.textContent = p.content;
        if (quoteEl && p.metadata?.quote) quoteEl.textContent = `"${p.metadata.quote}"`;
        if (leaderName && p.metadata?.leader_name) leaderName.textContent = p.metadata.leader_name;
        if (leaderRole && p.metadata?.leader_role) leaderRole.textContent = p.metadata.leader_role;
        if (imgEl && p.image_url) imgEl.src = p.image_url;
      }
    }

    // Home Achievements & Metrics
    if (bySlug['home-achievements']) {
      const p = bySlug['home-achievements'];
      const achSec = document.getElementById('achievementsSection');
      if (achSec) {
        const lbl = achSec.querySelector('.section-label');
        const h2 = achSec.querySelector('h2');
        const desc = achSec.querySelector('.section-heading-center p');
        if (lbl && p.subtitle) lbl.textContent = p.subtitle;
        if (h2 && p.title) h2.textContent = p.title;
        if (desc && p.content) desc.textContent = p.content;

        if (Array.isArray(p.metadata?.cards) && p.metadata.cards.length) {
          const cardsGrid = achSec.querySelector('.achievements-grid');
          if (cardsGrid) {
            cardsGrid.innerHTML = p.metadata.cards.map((c, i) => `
              <div class="achievement-card fade-up stagger-${(i % 4) + 1}">
                <span class="achievement-icon">${SB.escHtml(c.stat)}</span>
                <h4>${SB.escHtml(c.title)}</h4>
                <p>${SB.escHtml(c.desc)}</p>
              </div>
            `).join('');
            refreshAnimations(cardsGrid);
          }
        }
      }

      if (Array.isArray(p.metadata?.metrics) && p.metadata.metrics.length) {
        const metricsGrid = document.querySelector('.metrics-grid');
        if (metricsGrid) {
          metricsGrid.innerHTML = p.metadata.metrics.map((m, i) => `
            <div class="metric-item fade-up stagger-${(i % 4) + 1}">
              <span class="metric-num" data-target="${SB.escHtml(m.value)}">${SB.escHtml(m.value)}</span>
              <span class="metric-label">${SB.escHtml(m.label)}</span>
            </div>
          `).join('');
          refreshAnimations(metricsGrid);
        }
      }
    }

    // Academics levels on programmes.html
    const academicMap = {
      'academics-preschool': 'preschool',
      'academics-primary': 'primary',
      'academics-secondary': 'secondary'
    };
    Object.entries(academicMap).forEach(([slug, sectionId]) => {
      const p = bySlug[slug];
      const sec = document.getElementById(sectionId);
      if (!p || !sec) return;
      const lbl = sec.querySelector('.section-label');
      const h2 = sec.querySelector('h2');
      const desc = sec.querySelector('.level-text p');
      const list = sec.querySelector('.curriculum-list');
      const img = sec.querySelector('.level-img img');
      if (lbl && p.subtitle) lbl.textContent = p.subtitle;
      if (h2 && p.title) h2.textContent = p.title;
      if (desc && p.content) desc.textContent = p.content;
      if (img && p.image_url) img.src = p.image_url;
      if (list && Array.isArray(p.metadata?.highlights) && p.metadata.highlights.length) {
        list.innerHTML = p.metadata.highlights.map(h => `<li>${SB.escHtml(h)}</li>`).join('');
      }
    });

    // About page
    if (bySlug['about-story']) {
      const p = bySlug['about-story'];
      const sec = document.getElementById('story');
      if (sec) {
        const h2 = sec.querySelector('h2');
        const img = sec.querySelector('.story-img img');
        const textWrap = sec.querySelector('.story-text');
        if (h2 && p.title) h2.textContent = p.title;
        if (img && p.image_url) img.src = p.image_url;
        if (textWrap && p.content) {
          textWrap.querySelectorAll('p').forEach(el => el.remove());
          p.content.split(/\n\n+/).forEach(para => {
            const pEl = document.createElement('p');
            pEl.textContent = para.trim();
            textWrap.appendChild(pEl);
          });
        }
      }
    }

    if (bySlug['about-mission']) {
      const p = bySlug['about-mission'];
      const sec = document.getElementById('mission');
      if (sec) {
        const cards = sec.querySelectorAll('.mv-card');
        if (cards[0] && p.metadata?.vision) {
          const vp = cards[0].querySelector('p');
          if (vp) vp.textContent = p.metadata.vision;
        }
        if (cards[1] && p.content) {
          const mp = cards[1].querySelector('p');
          if (mp) mp.textContent = p.content;
        }
      }
    }

    // Admissions page
    if (bySlug['admissions-info']) {
      const p = bySlug['admissions-info'];
      const alertBox = document.querySelector('#fees .alert-box');
      if (alertBox && (p.metadata?.fee_note || p.content)) {
        alertBox.innerHTML = `⚠️ <strong>Note:</strong> ${SB.escHtml(p.metadata?.fee_note || p.content)}`;
      }
    }
  }

  // ============================================================
  // SUPABASE REALTIME SUBSCRIPTION (single channel, debounced)
  // ============================================================
  function initRealtimeSync(pageType) {
    const client = SB.getSupabase();
    if (!client || realtimeChannel) return;

    const pendingRefresh = {};
    function scheduleRefresh(key, fn) {
      clearTimeout(pendingRefresh[key]);
      pendingRefresh[key] = setTimeout(fn, 250);
    }

    realtimeChannel = client
      .channel('public-content-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, () => {
        invalidateCache('settings_');
        scheduleRefresh('settings', () => loadPublicSettings(true));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pages' }, () => {
        invalidateCache('pages_');
        if (pageType === 'home') scheduleRefresh('pages', () => loadPublicPages(['home', 'achievements'], true));
        if (pageType === 'programmes') scheduleRefresh('pages', () => loadPublicPages(['academics'], true));
        if (pageType === 'about') scheduleRefresh('pages', () => loadPublicPages(['about'], true));
        if (pageType === 'admissions') scheduleRefresh('pages', () => loadPublicPages(['admissions'], true));
      });

    if (pageType === 'home') {
      realtimeChannel
        .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => {
          invalidateCache('announcements_');
          scheduleRefresh('announcements', () => loadPublicAnnouncements(true));
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'news' }, () => {
          invalidateCache('news_');
          scheduleRefresh('news', () => loadPublicNews(pubState.newsPage, true));
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, () => {
          invalidateCache('events_');
          scheduleRefresh('events', () => loadPublicEvents(pubState.eventsFilter, pubState.eventsPage, true));
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'videos' }, () => {
          invalidateCache('videos_');
          scheduleRefresh('videos', () => loadPublicVideos(true));
        });
    }

    if (pageType === 'programmes') {
      realtimeChannel.on('postgres_changes', { event: '*', schema: 'public', table: 'gallery' }, () => {
        invalidateCache('gallery_');
        scheduleRefresh('gallery', () => loadPublicGalleries(true));
      });
    }

    realtimeChannel.subscribe();

    global.addEventListener('beforeunload', () => {
      if (realtimeChannel) {
        client.removeChannel(realtimeChannel);
        realtimeChannel = null;
      }
    });
  }

  // ============================================================
  // PUBLIC PAGE INIT
  // ============================================================
  document.addEventListener('DOMContentLoaded', () => {
    const pageType = document.body.getAttribute('data-page') || 'general';
    if (pageType === 'admin-login' || pageType === 'admin-dashboard') return;

    loadPublicSettings();

    if (pageType === 'home') {
      loadPublicAnnouncements();
      loadPublicVideos();
      loadPublicNews(1);
      loadPublicEvents('upcoming', 1);
      loadPublicPages(['home', 'achievements']);

      // Event filter tabs
      document.querySelectorAll('[data-events-filter]').forEach(tab => {
        tab.addEventListener('click', () => {
          document.querySelectorAll('[data-events-filter]').forEach(t => t.classList.remove('active'));
          tab.classList.add('active');
          loadPublicEvents(tab.dataset.eventsFilter, 1);
        });
      });

      // Article modal close
      const modalBackdrop = document.getElementById('pubArticleModalBackdrop');
      document.getElementById('pubArticleCloseBtn')?.addEventListener('click', () => {
        modalBackdrop?.classList.remove('open');
      });
      modalBackdrop?.addEventListener('click', e => {
        if (e.target === modalBackdrop) modalBackdrop.classList.remove('open');
      });
    }

    if (pageType === 'programmes') {
      loadPublicGalleries();
      loadPublicPages(['academics']);
    }

    if (pageType === 'about') {
      loadPublicPages(['about']);
    }

    if (pageType === 'admissions') {
      loadPublicPages(['admissions']);
    }

    initRealtimeSync(pageType);
  });
})(window);
