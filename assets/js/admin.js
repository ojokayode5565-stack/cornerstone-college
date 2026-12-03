/* ==========================================================================
   CORNERSTONE COLLEGE — SUPABASE ADMIN DASHBOARD ENGINE
   Handles Supabase Authentication, RBAC session guard, PostgreSQL CRUD,
   Supabase Storage uploads/replacement/deletion, and live dashboard state.
   ========================================================================== */

'use strict';

(function (global) {
  const SB = global.CornerstoneSB;
  const PAGE_SIZE = 8;

  const state = {
    user: null,
    profile: null,
    activeSection: 'overview',
    pendingDelete: null,
    pages: {
      announcements: 1,
      news: 1,
      events: 1,
      stem: 1,
      clubs: 1,
      sports: 1,
      arts: 1
    },
    modals: {
      announcement: { editId: null, file: null, oldStoragePath: null, existingUrl: null, removeImage: false },
      news:         { editId: null, file: null, oldStoragePath: null, existingUrl: null, removeImage: false },
      event:        { editId: null, file: null, oldStoragePath: null, existingUrl: null, removeImage: false },
      video:        { editId: null, file: null, oldStoragePath: null, existingUrl: null, videoType: 'youtube' },
      gallery:      { cat: 'stem', editId: null, file: null, oldStoragePath: null, existingUrl: null },
      page:         { editId: null, file: null, oldStoragePath: null, existingUrl: null, removeImage: false }
    }
  };

  // ============================================================
  // UTILITIES
  // ============================================================
  function esc(str) {
    return SB.escHtml(str);
  }

  function showToast(msg, type = 'success') {
    let container = document.getElementById('toastContainer');
    if (!container) {
      container = document.createElement('div');
      container.className = 'toast-container';
      container.id = 'toastContainer';
      document.body.appendChild(container);
    }
    const icons = { success: '✅', error: '❌', info: 'ℹ️', warning: '⚠️' };
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.innerHTML = `<span>${icons[type] || '📌'}</span> <span>${esc(msg)}</span>`;
    container.appendChild(t);
    requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('show')));
    setTimeout(() => {
      t.classList.remove('show');
      setTimeout(() => t.remove(), 350);
    }, 3800);
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  }

  function closeAllModals() {
    document.querySelectorAll('.modal-backdrop.open').forEach(m => m.classList.remove('open'));
  }

  function toLocalInputValue(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function setBusy(btn, busy, busyLabel) {
    if (!btn) return;
    if (busy) {
      btn.dataset.origHtml = btn.innerHTML;
      btn.disabled = true;
      btn.textContent = busyLabel || 'Saving...';
    } else {
      btn.disabled = false;
      if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml;
    }
  }

  function statusBadge(status) {
    return status === 'published'
      ? '<span class="status-badge status-published">● Published</span>'
      : '<span class="status-badge status-draft">● Draft</span>';
  }

  function renderPagination(containerId, page, total, onPageChange) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (total <= PAGE_SIZE) {
      el.innerHTML = total > 0 ? `<span>Showing ${total} item${total === 1 ? '' : 's'}</span><div></div>` : '';
      return;
    }
    const start = (page - 1) * PAGE_SIZE + 1;
    const end = Math.min(page * PAGE_SIZE, total);
    el.innerHTML = `
      <span>Showing ${start}–${end} of ${total}</span>
      <div class="pagination-btns">
        <button type="button" class="btn btn-outline btn-sm" ${page <= 1 ? 'disabled' : ''} data-page-dir="prev">← Prev</button>
        <span>Page ${page} / ${totalPages}</span>
        <button type="button" class="btn btn-outline btn-sm" ${page >= totalPages ? 'disabled' : ''} data-page-dir="next">Next →</button>
      </div>
    `;
    el.querySelector('[data-page-dir="prev"]')?.addEventListener('click', () => onPageChange(page - 1));
    el.querySelector('[data-page-dir="next"]')?.addEventListener('click', () => onPageChange(page + 1));
  }

  function initDropZone(zoneId, inputId, onFile) {
    const zone = document.getElementById(zoneId);
    const input = document.getElementById(inputId);
    if (zone && input) {
      zone.addEventListener('click', () => input.click());
      zone.addEventListener('dragover', e => {
        e.preventDefault();
        zone.classList.add('dragover');
      });
      zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
      zone.addEventListener('drop', e => {
        e.preventDefault();
        zone.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          onFile(e.dataTransfer.files[0]);
        }
      });
    }
    if (input) {
      input.addEventListener('change', e => {
        if (e.target.files && e.target.files[0]) {
          onFile(e.target.files[0]);
        }
      });
    }
  }

  function previewImageFile(file, previewElId, clearBtnId, modalState, maxMB = 10) {
    if (!file) return false;
    if (!file.type.startsWith('image/')) {
      showToast('Please select a valid image file (JPG, PNG, WebP, GIF).', 'error');
      return false;
    }
    if (file.size > maxMB * 1024 * 1024) {
      showToast(`Image exceeds ${maxMB}MB limit. Please choose a smaller image.`, 'error');
      return false;
    }
    modalState.file = file;
    modalState.removeImage = false;
    const objectUrl = URL.createObjectURL(file);
    const prv = document.getElementById(previewElId);
    if (prv) {
      prv.innerHTML = `<img src="${objectUrl}" alt="Image preview" />`;
    }
    if (clearBtnId) {
      const btn = document.getElementById(clearBtnId);
      if (btn) btn.style.display = 'inline-flex';
    }
    return true;
  }

  // ============================================================
  // AUTHENTICATION HELPERS
  // ============================================================
  async function fetchAdminProfile(client, userId) {
    const { data, error } = await client
      .from('profiles')
      .select('id, email, full_name, role, is_active')
      .eq('id', userId)
      .maybeSingle();
    if (error) throw error;
    if (!data || !data.is_active || !['super_admin', 'admin', 'editor'].includes(data.role)) {
      return null;
    }
    return data;
  }

  // ============================================================
  // LOGIN PAGE LOGIC
  // ============================================================
  async function initLoginPage() {
    const configWarn = document.getElementById('configWarning');
    if (!SB.isSupabaseConfigured()) {
      if (configWarn) {
        configWarn.style.display = 'flex';
        configWarn.textContent = 'Supabase is not configured yet. Add SUPABASE_URL and SUPABASE_ANON_KEY to .env and run `npm run build:config`.';
      }
      return;
    }

    const client = SB.getSupabase();
    const loginView = document.getElementById('loginView');
    const resetView = document.getElementById('resetView');
    const recoveryView = document.getElementById('recoveryView');

    function showAuthView(name) {
      if (loginView) loginView.style.display = name === 'login' ? 'block' : 'none';
      if (resetView) resetView.style.display = name === 'reset' ? 'block' : 'none';
      if (recoveryView) recoveryView.style.display = name === 'recovery' ? 'block' : 'none';
    }

    // Detect recovery mode from URL hash/query
    const isRecoveryHash = window.location.hash.includes('type=recovery') || window.location.search.includes('type=recovery');
    if (isRecoveryHash) showAuthView('recovery');

    client.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        showAuthView('recovery');
      }
    });

    // If already signed in as an active admin (and not resetting password), go to dashboard
    if (!isRecoveryHash) {
      try {
        const { data: { session } } = await client.auth.getSession();
        if (session && session.user) {
          const profile = await fetchAdminProfile(client, session.user.id);
          if (profile) {
            window.location.replace('admin-dashboard.html');
            return;
          }
          await client.auth.signOut();
        }
      } catch (err) {
        console.warn('Session check warning:', err);
      }
    }

    // Toggle password visibility
    const pwToggle = document.getElementById('pwToggle');
    const pwInput = document.getElementById('loginPassword');
    if (pwToggle && pwInput) {
      pwToggle.addEventListener('click', () => {
        const isText = pwInput.type === 'text';
        pwInput.type = isText ? 'password' : 'text';
        pwToggle.textContent = isText ? '👁️' : '🙈';
      });
    }

    document.getElementById('showResetViewBtn')?.addEventListener('click', () => showAuthView('reset'));
    document.getElementById('backToLoginBtn')?.addEventListener('click', () => showAuthView('login'));

    // Sign In submit
    const loginForm = document.getElementById('loginForm');
    const loginError = document.getElementById('loginError');
    const loginSubmitBtn = document.getElementById('loginSubmitBtn');

    loginForm?.addEventListener('submit', async e => {
      e.preventDefault();
      if (loginError) loginError.style.display = 'none';

      const email = document.getElementById('loginEmail')?.value.trim();
      const password = document.getElementById('loginPassword')?.value || '';

      if (!email || !password) {
        if (loginError) {
          loginError.style.display = 'flex';
          loginError.textContent = 'Please enter both your administrator email and password.';
        }
        return;
      }

      setBusy(loginSubmitBtn, true, 'Signing in...');
      try {
        const { data, error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;

        const profile = await fetchAdminProfile(client, data.user.id);
        if (!profile) {
          await client.auth.signOut();
          throw new Error('Access denied. This account does not have active administrator privileges.');
        }

        showToast(`Welcome back, ${profile.full_name}!`, 'success');
        setTimeout(() => { window.location.replace('admin-dashboard.html'); }, 350);
      } catch (err) {
        if (loginError) {
          loginError.style.display = 'flex';
          loginError.textContent = err.message || 'Invalid login credentials. Please try again.';
        }
        setBusy(loginSubmitBtn, false);
      }
    });

    // Forgot Password submit
    const resetForm = document.getElementById('resetForm');
    const resetError = document.getElementById('resetError');
    const resetSuccess = document.getElementById('resetSuccess');
    const resetSubmitBtn = document.getElementById('resetSubmitBtn');

    resetForm?.addEventListener('submit', async e => {
      e.preventDefault();
      if (resetError) resetError.style.display = 'none';
      if (resetSuccess) resetSuccess.style.display = 'none';

      const email = document.getElementById('resetEmail')?.value.trim();
      if (!email) {
        if (resetError) {
          resetError.style.display = 'flex';
          resetError.textContent = 'Please enter your administrator email address.';
        }
        return;
      }

      setBusy(resetSubmitBtn, true, 'Sending reset link...');
      try {
        const redirectTo = window.location.origin + window.location.pathname;
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) throw error;
        if (resetSuccess) {
          resetSuccess.style.display = 'flex';
          resetSuccess.textContent = 'If that email belongs to an administrator, a password reset link has been sent.';
        }
      } catch (err) {
        if (resetError) {
          resetError.style.display = 'flex';
          resetError.textContent = err.message || 'Unable to send password reset email.';
        }
      } finally {
        setBusy(resetSubmitBtn, false);
      }
    });

    // Recovery password update submit
    const recoveryForm = document.getElementById('recoveryForm');
    const recoveryError = document.getElementById('recoveryError');
    const recoverySubmitBtn = document.getElementById('recoverySubmitBtn');

    recoveryForm?.addEventListener('submit', async e => {
      e.preventDefault();
      if (recoveryError) recoveryError.style.display = 'none';

      const pw1 = document.getElementById('newPassword')?.value || '';
      const pw2 = document.getElementById('confirmNewPassword')?.value || '';
      if (pw1.length < 8) {
        recoveryError.style.display = 'flex';
        recoveryError.textContent = 'Password must be at least 8 characters long.';
        return;
      }
      if (pw1 !== pw2) {
        recoveryError.style.display = 'flex';
        recoveryError.textContent = 'Passwords do not match.';
        return;
      }

      setBusy(recoverySubmitBtn, true, 'Updating password...');
      try {
        const { error } = await client.auth.updateUser({ password: pw1 });
        if (error) throw error;
        showToast('Password updated! Redirecting to dashboard...', 'success');
        window.history.replaceState({}, document.title, window.location.pathname);
        setTimeout(() => { window.location.replace('admin-dashboard.html'); }, 800);
      } catch (err) {
        recoveryError.style.display = 'flex';
        recoveryError.textContent = err.message || 'Failed to update password.';
        setBusy(recoverySubmitBtn, false);
      }
    });
  }

  // ============================================================
  // DASHBOARD AUTH GUARD & SESSION LIFECYCLE
  // ============================================================
  async function requireAdminAuth() {
    if (!SB.isSupabaseConfigured()) {
      window.location.replace('admin-login.html');
      return false;
    }

    const client = SB.getSupabase();
    try {
      const { data: { session }, error } = await client.auth.getSession();
      if (error || !session || !session.user) {
        window.location.replace('admin-login.html');
        return false;
      }

      const profile = await fetchAdminProfile(client, session.user.id);
      if (!profile) {
        await client.auth.signOut();
        window.location.replace('admin-login.html');
        return false;
      }

      state.user = session.user;
      state.profile = profile;

      // Keep session validated on auth state changes / token expiry
      client.auth.onAuthStateChange((event, nextSession) => {
        if (event === 'SIGNED_OUT' || !nextSession) {
          window.location.replace('admin-login.html');
        }
      });

      // Populate admin identity in UI
      const initial = (profile.full_name || profile.email || 'A').charAt(0).toUpperCase();
      document.getElementById('adminAvatar').textContent = initial;
      document.getElementById('adminDisplayName').textContent = profile.full_name || profile.email;
      document.getElementById('adminRoleLabel').textContent = `${profile.role.replace('_', ' ')} · ${profile.email}`;
      document.getElementById('welcomeAdminName').textContent = profile.full_name || 'Admin';

      document.getElementById('authGuardOverlay')?.classList.add('hidden');
      const shell = document.getElementById('adminAppShell');
      if (shell) shell.style.visibility = 'visible';

      return true;
    } catch (err) {
      console.error('Auth verification failed:', err);
      window.location.replace('admin-login.html');
      return false;
    }
  }

  async function performLogout() {
    const client = SB.getSupabase();
    if (client) {
      await client.auth.signOut();
    }
    window.location.replace('admin-login.html');
  }

  // ============================================================
  // STATS OVERVIEW
  // ============================================================
  async function refreshOverviewStats() {
    const client = SB.getSupabase();
    if (!client) return;

    const countTable = async (table, filterCol, filterVal) => {
      let q = client.from(table).select('id', { count: 'exact', head: true });
      if (filterCol) q = q.eq(filterCol, filterVal);
      const { count } = await q;
      return count || 0;
    };

    try {
      const [ann, news, events, videos, stem, clubs, sports, arts, pages] = await Promise.all([
        countTable('announcements'),
        countTable('news'),
        countTable('events'),
        countTable('videos'),
        countTable('gallery', 'category', 'stem'),
        countTable('gallery', 'category', 'clubs'),
        countTable('gallery', 'category', 'sports'),
        countTable('gallery', 'category', 'arts'),
        countTable('pages')
      ]);

      const setTxt = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(val);
      };
      setTxt('stat-announcements', ann);
      setTxt('nav-badge-announcements', ann);
      setTxt('stat-news', news);
      setTxt('nav-badge-news', news);
      setTxt('stat-events', events);
      setTxt('nav-badge-events', events);
      setTxt('stat-videos', videos);
      setTxt('stat-stem', stem);
      setTxt('stat-clubs', clubs);
      setTxt('stat-sports', sports);
      setTxt('stat-arts', arts);
      setTxt('stat-total-gallery', stem + clubs + sports + arts);
      setTxt('stat-pages', pages);
    } catch (err) {
      console.warn('Stats refresh error:', err);
    }
  }

  // ============================================================
  // DELETE CONFIRMATION MODAL + STORAGE CLEANUP
  // ============================================================
  function requestDeleteConfirmation(message, onConfirm) {
    state.pendingDelete = onConfirm;
    const msgEl = document.getElementById('confirmDeleteMessage');
    if (msgEl) msgEl.textContent = message;
    openModal('modalConfirmDelete');
  }

  // ============================================================
  // TOGGLE PUBLISH / UNPUBLISH HELPER
  // ============================================================
  async function togglePublishStatus(table, id, currentStatus, reloadFn) {
    const client = SB.getSupabase();
    const nextStatus = currentStatus === 'published' ? 'draft' : 'published';
    const patch = {
      status: nextStatus,
      published_at: nextStatus === 'published' ? new Date().toISOString() : null
    };
    try {
      const { error } = await client.from(table).update(patch).eq('id', id);
      if (error) throw error;
      showToast(nextStatus === 'published' ? 'Published to live website!' : 'Moved to draft (hidden from public).', 'success');
      await reloadFn();
      refreshOverviewStats();
    } catch (err) {
      showToast(err.message || 'Failed to update status.', 'error');
    }
  }

  // ============================================================
  // 1. ANNOUNCEMENTS CRUD
  // ============================================================
  async function loadAnnouncements() {
    const listEl = document.getElementById('announcementsList');
    if (!listEl) return;
    listEl.innerHTML = '<div class="empty-state"><div class="admin-spinner" style="margin:0 auto 12px;"></div><p>Loading announcements...</p></div>';

    const client = SB.getSupabase();
    const page = state.pages.announcements || 1;
    const search = document.getElementById('searchAnnouncements')?.value.trim() || '';
    const statusFilter = document.getElementById('filterAnnouncementsStatus')?.value || 'all';

    try {
      let query = client
        .from('announcements')
        .select('*', { count: 'exact' })
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false });

      if (statusFilter !== 'all') query = query.eq('status', statusFilter);
      if (search) query = query.or(`title.ilike.%${search}%,content.ilike.%${search}%`);

      const from = (page - 1) * PAGE_SIZE;
      const { data, count, error } = await query.range(from, from + PAGE_SIZE - 1);
      if (error) throw error;

      if (!data || !data.length) {
        listEl.innerHTML = '<div class="empty-state"><span class="empty-icon">📢</span><h4>No Announcements Found</h4><p>Create your first announcement to notify parents and students.</p></div>';
        renderPagination('announcementsPagination', 1, 0, () => {});
        return;
      }

      listEl.innerHTML = data.map(item => `
        <div class="cms-item-card">
          ${item.image_url ? `<div class="cms-item-thumb"><img src="${esc(item.image_url)}" alt="${esc(item.title)}" loading="lazy" /></div>` : '<div class="cms-item-thumb">📢</div>'}
          <div class="cms-item-body">
            <div class="cms-item-badges">
              ${statusBadge(item.status)}
              <span class="category-chip">${esc(item.category)}</span>
              ${item.priority !== 'normal' ? `<span class="status-badge priority-${esc(item.priority)}">${esc(item.priority)}</span>` : ''}
              ${item.is_pinned ? '<span class="category-chip">📌 Pinned</span>' : ''}
            </div>
            <h4>${esc(item.title)}</h4>
            <p class="cms-item-excerpt">${esc(item.content)}</p>
            <div class="cms-item-meta">
              <span>Created: ${SB.formatDateTime(item.created_at)}</span>
              <span>Updated: ${SB.formatDateTime(item.updated_at)}</span>
              ${item.expires_at ? `<span>Expires: ${SB.formatDateTime(item.expires_at)}</span>` : ''}
            </div>
          </div>
          <div class="cms-item-actions">
            <div class="cms-item-actions-row">
              <button type="button" class="btn btn-sm ${item.status === 'published' ? 'btn-warning' : 'btn-success-soft'}" data-ann-toggle="${item.id}" data-status="${item.status}">
                ${item.status === 'published' ? 'Unpublish' : 'Publish'}
              </button>
              <button type="button" class="btn btn-outline btn-sm" data-ann-edit="${item.id}">✏️ Edit</button>
              <button type="button" class="btn btn-danger btn-sm" data-ann-del="${item.id}" data-storage="${esc(item.storage_path || '')}">🗑️</button>
            </div>
          </div>
        </div>
      `).join('');

      listEl.querySelectorAll('[data-ann-toggle]').forEach(btn => {
        btn.addEventListener('click', () => togglePublishStatus('announcements', btn.dataset.annToggle, btn.dataset.status, loadAnnouncements));
      });
      listEl.querySelectorAll('[data-ann-edit]').forEach(btn => {
        btn.addEventListener('click', () => openAnnouncementModal(data.find(x => x.id === btn.dataset.annEdit)));
      });
      listEl.querySelectorAll('[data-ann-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.annDel;
          const sp = btn.dataset.storage;
          requestDeleteConfirmation('Permanently delete this announcement? It will immediately disappear from the public website.', async () => {
            const { error: delErr } = await client.from('announcements').delete().eq('id', id);
            if (delErr) throw delErr;
            if (sp) await SB.deleteStorageFile(SB.BUCKETS.announcements, sp);
            showToast('Announcement deleted.', 'success');
            await loadAnnouncements();
            refreshOverviewStats();
          });
        });
      });

      renderPagination('announcementsPagination', page, count || 0, nextPage => {
        state.pages.announcements = nextPage;
        loadAnnouncements();
      });
    } catch (err) {
      listEl.innerHTML = `<div class="empty-state"><h4>Error Loading Announcements</h4><p>${esc(err.message)}</p></div>`;
    }
  }

  function openAnnouncementModal(item = null) {
    const ms = state.modals.announcement;
    ms.editId = item ? item.id : null;
    ms.file = null;
    ms.oldStoragePath = item ? item.storage_path : null;
    ms.existingUrl = item ? item.image_url : null;
    ms.removeImage = false;

    document.getElementById('annModalTitle').textContent = item ? 'Edit Announcement' : 'New Announcement';
    document.getElementById('aTitle').value = item ? item.title : '';
    document.getElementById('aCategory').value = item ? item.category : 'general';
    document.getElementById('aPriority').value = item ? item.priority : 'normal';
    document.getElementById('aStatus').value = item ? item.status : 'draft';
    document.getElementById('aExpires').value = item && item.expires_at ? toLocalInputValue(item.expires_at) : '';
    document.getElementById('aContent').value = item ? item.content : '';
    document.getElementById('aPinned').checked = Boolean(item && item.is_pinned);
    document.getElementById('annImageInput').value = '';

    const prv = document.getElementById('annImgPreview');
    const clearBtn = document.getElementById('annClearImgBtn');
    if (item && item.image_url) {
      prv.innerHTML = `<img src="${esc(item.image_url)}" alt="Preview" />`;
      clearBtn.style.display = 'inline-flex';
    } else {
      prv.innerHTML = '<span>🖼️ No image selected</span>';
      clearBtn.style.display = 'none';
    }
    openModal('modalAnnouncement');
  }

  async function saveAnnouncement(forceStatus = null, triggerBtn = null) {
    const title = document.getElementById('aTitle').value.trim();
    const content = document.getElementById('aContent').value.trim();
    if (!title || !content) {
      showToast('Title and announcement message are required.', 'error');
      return;
    }

    const ms = state.modals.announcement;
    const status = forceStatus || document.getElementById('aStatus').value;
    const expiresVal = document.getElementById('aExpires').value;
    const client = SB.getSupabase();

    setBusy(triggerBtn, true, 'Saving...');
    try {
      let imageUrl = ms.removeImage ? null : ms.existingUrl;
      let storagePath = ms.removeImage ? null : ms.oldStoragePath;

      if (ms.file) {
        const uploaded = await SB.uploadMediaFile(SB.BUCKETS.announcements, 'announcements', ms.file);
        imageUrl = uploaded.publicUrl;
        storagePath = uploaded.storagePath;
      }

      const payload = {
        title,
        content,
        category: document.getElementById('aCategory').value,
        priority: document.getElementById('aPriority').value,
        is_pinned: document.getElementById('aPinned').checked,
        status,
        expires_at: expiresVal ? new Date(expiresVal).toISOString() : null,
        image_url: imageUrl,
        storage_path: storagePath,
        published_at: status === 'published' ? new Date().toISOString() : null
      };

      if (ms.editId) {
        const { error } = await client.from('announcements').update(payload).eq('id', ms.editId);
        if (error) throw error;
        if ((ms.file || ms.removeImage) && ms.oldStoragePath && ms.oldStoragePath !== storagePath) {
          await SB.deleteStorageFile(SB.BUCKETS.announcements, ms.oldStoragePath);
        }
        showToast('Announcement updated!', 'success');
      } else {
        payload.author_id = state.user.id;
        const { error } = await client.from('announcements').insert(payload);
        if (error) throw error;
        showToast(status === 'published' ? 'Announcement published!' : 'Saved as draft.', 'success');
      }

      closeAllModals();
      await loadAnnouncements();
      refreshOverviewStats();
    } catch (err) {
      showToast(err.message || 'Failed to save announcement.', 'error');
    } finally {
      setBusy(triggerBtn, false);
    }
  }

  // ============================================================
  // 2. NEWS & ARTICLES CRUD
  // ============================================================
  async function loadNews() {
    const listEl = document.getElementById('newsList');
    if (!listEl) return;
    listEl.innerHTML = '<div class="empty-state"><div class="admin-spinner" style="margin:0 auto 12px;"></div><p>Loading articles...</p></div>';

    const client = SB.getSupabase();
    const page = state.pages.news || 1;
    const search = document.getElementById('searchNews')?.value.trim() || '';
    const statusFilter = document.getElementById('filterNewsStatus')?.value || 'all';

    try {
      let query = client
        .from('news')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false });

      if (statusFilter !== 'all') query = query.eq('status', statusFilter);
      if (search) query = query.or(`title.ilike.%${search}%,summary.ilike.%${search}%,content.ilike.%${search}%`);

      const from = (page - 1) * PAGE_SIZE;
      const { data, count, error } = await query.range(from, from + PAGE_SIZE - 1);
      if (error) throw error;

      if (!data || !data.length) {
        listEl.innerHTML = '<div class="empty-state"><span class="empty-icon">📰</span><h4>No News Articles Found</h4><p>Click "+ New Article" to write a story or update.</p></div>';
        renderPagination('newsPagination', 1, 0, () => {});
        return;
      }

      listEl.innerHTML = data.map(item => `
        <div class="cms-item-card">
          ${item.image_url ? `<div class="cms-item-thumb"><img src="${esc(item.image_url)}" alt="${esc(item.title)}" loading="lazy" /></div>` : '<div class="cms-item-thumb">📰</div>'}
          <div class="cms-item-body">
            <div class="cms-item-badges">
              ${statusBadge(item.status)}
              <span class="category-chip">${esc(item.category)}</span>
              ${item.is_featured ? '<span class="category-chip">⭐ Featured</span>' : ''}
            </div>
            <h4>${esc(item.title)}</h4>
            <p class="cms-item-excerpt">${esc(item.summary || item.content)}</p>
            <div class="cms-item-meta">
              <span>Created: ${SB.formatDateTime(item.created_at)}</span>
              <span>Updated: ${SB.formatDateTime(item.updated_at)}</span>
            </div>
          </div>
          <div class="cms-item-actions">
            <div class="cms-item-actions-row">
              <button type="button" class="btn btn-sm ${item.status === 'published' ? 'btn-warning' : 'btn-success-soft'}" data-news-toggle="${item.id}" data-status="${item.status}">
                ${item.status === 'published' ? 'Unpublish' : 'Publish'}
              </button>
              <button type="button" class="btn btn-outline btn-sm" data-news-edit="${item.id}">✏️ Edit</button>
              <button type="button" class="btn btn-danger btn-sm" data-news-del="${item.id}" data-storage="${esc(item.storage_path || '')}">🗑️</button>
            </div>
          </div>
        </div>
      `).join('');

      listEl.querySelectorAll('[data-news-toggle]').forEach(btn => {
        btn.addEventListener('click', () => togglePublishStatus('news', btn.dataset.newsToggle, btn.dataset.status, loadNews));
      });
      listEl.querySelectorAll('[data-news-edit]').forEach(btn => {
        btn.addEventListener('click', () => openNewsModal(data.find(x => x.id === btn.dataset.newsEdit)));
      });
      listEl.querySelectorAll('[data-news-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.newsDel;
          const sp = btn.dataset.storage;
          requestDeleteConfirmation('Permanently delete this news article and its uploaded cover image?', async () => {
            const { error: delErr } = await client.from('news').delete().eq('id', id);
            if (delErr) throw delErr;
            if (sp) await SB.deleteStorageFile(SB.BUCKETS.news, sp);
            showToast('Article deleted.', 'success');
            await loadNews();
            refreshOverviewStats();
          });
        });
      });

      renderPagination('newsPagination', page, count || 0, nextPage => {
        state.pages.news = nextPage;
        loadNews();
      });
    } catch (err) {
      listEl.innerHTML = `<div class="empty-state"><h4>Error Loading News</h4><p>${esc(err.message)}</p></div>`;
    }
  }

  function openNewsModal(item = null) {
    const ms = state.modals.news;
    ms.editId = item ? item.id : null;
    ms.file = null;
    ms.oldStoragePath = item ? item.storage_path : null;
    ms.existingUrl = item ? item.image_url : null;
    ms.removeImage = false;

    document.getElementById('newsModalTitle').textContent = item ? 'Edit News Article' : 'New News Article';
    document.getElementById('nTitle').value = item ? item.title : '';
    document.getElementById('nCategory').value = item ? item.category : 'school-life';
    document.getElementById('nStatus').value = item ? item.status : 'draft';
    document.getElementById('nSummary').value = item ? (item.summary || '') : '';
    document.getElementById('nContent').value = item ? item.content : '';
    document.getElementById('nFeatured').checked = Boolean(item && item.is_featured);
    document.getElementById('newsImageInput').value = '';

    const prv = document.getElementById('newsImgPreview');
    const clearBtn = document.getElementById('newsClearImgBtn');
    if (item && item.image_url) {
      prv.innerHTML = `<img src="${esc(item.image_url)}" alt="Cover preview" />`;
      clearBtn.style.display = 'inline-flex';
    } else {
      prv.innerHTML = '<span>🖼️ Preview appears here</span>';
      clearBtn.style.display = 'none';
    }
    openModal('modalNews');
  }

  async function saveNews(forceStatus = null, triggerBtn = null) {
    const title = document.getElementById('nTitle').value.trim();
    const content = document.getElementById('nContent').value.trim();
    if (!title || !content) {
      showToast('Headline and article content are required.', 'error');
      return;
    }

    const ms = state.modals.news;
    const status = forceStatus || document.getElementById('nStatus').value;
    const client = SB.getSupabase();

    setBusy(triggerBtn, true, 'Saving...');
    try {
      let imageUrl = ms.removeImage ? null : ms.existingUrl;
      let storagePath = ms.removeImage ? null : ms.oldStoragePath;

      if (ms.file) {
        const uploaded = await SB.uploadMediaFile(SB.BUCKETS.news, 'articles', ms.file);
        imageUrl = uploaded.publicUrl;
        storagePath = uploaded.storagePath;
      }

      const payload = {
        title,
        summary: document.getElementById('nSummary').value.trim() || null,
        content,
        category: document.getElementById('nCategory').value,
        is_featured: document.getElementById('nFeatured').checked,
        status,
        image_url: imageUrl,
        storage_path: storagePath,
        published_at: status === 'published' ? new Date().toISOString() : null
      };

      if (ms.editId) {
        const { error } = await client.from('news').update(payload).eq('id', ms.editId);
        if (error) throw error;
        if ((ms.file || ms.removeImage) && ms.oldStoragePath && ms.oldStoragePath !== storagePath) {
          await SB.deleteStorageFile(SB.BUCKETS.news, ms.oldStoragePath);
        }
        showToast('Article updated!', 'success');
      } else {
        payload.slug = SB.slugify(title);
        payload.author_id = state.user.id;
        const { error } = await client.from('news').insert(payload);
        if (error) throw error;
        showToast(status === 'published' ? 'Article published!' : 'Saved as draft.', 'success');
      }

      closeAllModals();
      await loadNews();
      refreshOverviewStats();
    } catch (err) {
      showToast(err.message || 'Failed to save article.', 'error');
    } finally {
      setBusy(triggerBtn, false);
    }
  }

  // ============================================================
  // 3. EVENTS & ACTIVITIES CRUD
  // ============================================================
  async function loadEvents() {
    const listEl = document.getElementById('eventsList');
    if (!listEl) return;
    listEl.innerHTML = '<div class="empty-state"><div class="admin-spinner" style="margin:0 auto 12px;"></div><p>Loading events...</p></div>';

    const client = SB.getSupabase();
    const page = state.pages.events || 1;
    const search = document.getElementById('searchEvents')?.value.trim() || '';
    const statusFilter = document.getElementById('filterEventsStatus')?.value || 'all';

    try {
      let query = client
        .from('events')
        .select('*', { count: 'exact' })
        .order('event_date', { ascending: true });

      if (statusFilter !== 'all') query = query.eq('status', statusFilter);
      if (search) query = query.or(`title.ilike.%${search}%,description.ilike.%${search}%,location.ilike.%${search}%`);

      const from = (page - 1) * PAGE_SIZE;
      const { data, count, error } = await query.range(from, from + PAGE_SIZE - 1);
      if (error) throw error;

      if (!data || !data.length) {
        listEl.innerHTML = '<div class="empty-state"><span class="empty-icon">📅</span><h4>No Events Found</h4><p>Add upcoming school events, exams, or PTA meetings.</p></div>';
        renderPagination('eventsPagination', 1, 0, () => {});
        return;
      }

      listEl.innerHTML = data.map(item => `
        <div class="cms-item-card">
          ${item.image_url ? `<div class="cms-item-thumb"><img src="${esc(item.image_url)}" alt="${esc(item.title)}" loading="lazy" /></div>` : '<div class="cms-item-thumb">📅</div>'}
          <div class="cms-item-body">
            <div class="cms-item-badges">
              ${statusBadge(item.status)}
              <span class="category-chip">${esc(item.category)}</span>
              <span class="category-chip">🗓️ ${SB.formatDateTime(item.event_date)}</span>
            </div>
            <h4>${esc(item.title)}</h4>
            <p class="cms-item-excerpt">${esc(item.description)}</p>
            <div class="cms-item-meta">
              <span>📍 ${esc(item.location)}</span>
              <span>Created: ${SB.formatDate(item.created_at)}</span>
              <span>Updated: ${SB.formatDate(item.updated_at)}</span>
            </div>
          </div>
          <div class="cms-item-actions">
            <div class="cms-item-actions-row">
              <button type="button" class="btn btn-sm ${item.status === 'published' ? 'btn-warning' : 'btn-success-soft'}" data-ev-toggle="${item.id}" data-status="${item.status}">
                ${item.status === 'published' ? 'Unpublish' : 'Publish'}
              </button>
              <button type="button" class="btn btn-outline btn-sm" data-ev-edit="${item.id}">✏️ Edit</button>
              <button type="button" class="btn btn-danger btn-sm" data-ev-del="${item.id}" data-storage="${esc(item.storage_path || '')}">🗑️</button>
            </div>
          </div>
        </div>
      `).join('');

      listEl.querySelectorAll('[data-ev-toggle]').forEach(btn => {
        btn.addEventListener('click', () => togglePublishStatus('events', btn.dataset.evToggle, btn.dataset.status, loadEvents));
      });
      listEl.querySelectorAll('[data-ev-edit]').forEach(btn => {
        btn.addEventListener('click', () => openEventModal(data.find(x => x.id === btn.dataset.evEdit)));
      });
      listEl.querySelectorAll('[data-ev-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.evDel;
          const sp = btn.dataset.storage;
          requestDeleteConfirmation('Permanently delete this school event?', async () => {
            const { error: delErr } = await client.from('events').delete().eq('id', id);
            if (delErr) throw delErr;
            if (sp) await SB.deleteStorageFile(SB.BUCKETS.events, sp);
            showToast('Event deleted.', 'success');
            await loadEvents();
            refreshOverviewStats();
          });
        });
      });

      renderPagination('eventsPagination', page, count || 0, nextPage => {
        state.pages.events = nextPage;
        loadEvents();
      });
    } catch (err) {
      listEl.innerHTML = `<div class="empty-state"><h4>Error Loading Events</h4><p>${esc(err.message)}</p></div>`;
    }
  }

  function openEventModal(item = null) {
    const ms = state.modals.event;
    ms.editId = item ? item.id : null;
    ms.file = null;
    ms.oldStoragePath = item ? item.storage_path : null;
    ms.existingUrl = item ? item.image_url : null;
    ms.removeImage = false;

    document.getElementById('eventModalTitle').textContent = item ? 'Edit Event' : 'New School Event';
    document.getElementById('eTitle').value = item ? item.title : '';
    document.getElementById('eDate').value = item ? toLocalInputValue(item.event_date) : '';
    document.getElementById('eEndDate').value = item && item.end_date ? toLocalInputValue(item.end_date) : '';
    document.getElementById('eCategory').value = item ? item.category : 'academic';
    document.getElementById('eStatus').value = item ? item.status : 'draft';
    document.getElementById('eLocation').value = item ? (item.location || '') : 'Main Campus, New Iyaji Layout, Oyo';
    document.getElementById('eDesc').value = item ? item.description : '';
    document.getElementById('eventImageInput').value = '';

    const prv = document.getElementById('eventImgPreview');
    const clearBtn = document.getElementById('eventClearImgBtn');
    if (item && item.image_url) {
      prv.innerHTML = `<img src="${esc(item.image_url)}" alt="Event preview" />`;
      clearBtn.style.display = 'inline-flex';
    } else {
      prv.innerHTML = '<span>🖼️ Preview appears here</span>';
      clearBtn.style.display = 'none';
    }
    openModal('modalEvent');
  }

  async function saveEvent(forceStatus = null, triggerBtn = null) {
    const title = document.getElementById('eTitle').value.trim();
    const dateVal = document.getElementById('eDate').value;
    const endVal = document.getElementById('eEndDate').value;
    const desc = document.getElementById('eDesc').value.trim();
    if (!title || !dateVal || !desc) {
      showToast('Event title, start date, and description are required.', 'error');
      return;
    }

    const ms = state.modals.event;
    const status = forceStatus || document.getElementById('eStatus').value;
    const client = SB.getSupabase();

    setBusy(triggerBtn, true, 'Saving...');
    try {
      let imageUrl = ms.removeImage ? null : ms.existingUrl;
      let storagePath = ms.removeImage ? null : ms.oldStoragePath;

      if (ms.file) {
        const uploaded = await SB.uploadMediaFile(SB.BUCKETS.events, 'events', ms.file);
        imageUrl = uploaded.publicUrl;
        storagePath = uploaded.storagePath;
      }

      const payload = {
        title,
        description: desc,
        event_date: new Date(dateVal).toISOString(),
        end_date: endVal ? new Date(endVal).toISOString() : null,
        location: document.getElementById('eLocation').value.trim() || 'Main Campus, Oyo',
        category: document.getElementById('eCategory').value,
        status,
        image_url: imageUrl,
        storage_path: storagePath,
        published_at: status === 'published' ? new Date().toISOString() : null
      };

      if (ms.editId) {
        const { error } = await client.from('events').update(payload).eq('id', ms.editId);
        if (error) throw error;
        if ((ms.file || ms.removeImage) && ms.oldStoragePath && ms.oldStoragePath !== storagePath) {
          await SB.deleteStorageFile(SB.BUCKETS.events, ms.oldStoragePath);
        }
        showToast('Event updated!', 'success');
      } else {
        payload.author_id = state.user.id;
        const { error } = await client.from('events').insert(payload);
        if (error) throw error;
        showToast(status === 'published' ? 'Event published!' : 'Event saved as draft.', 'success');
      }

      closeAllModals();
      await loadEvents();
      refreshOverviewStats();
    } catch (err) {
      showToast(err.message || 'Failed to save event.', 'error');
    } finally {
      setBusy(triggerBtn, false);
    }
  }

  // ============================================================
  // 4. VIDEOS CRUD
  // ============================================================
  function videoThumbHtml(v) {
    if (v.video_type === 'youtube') {
      const ytId = SB.extractYouTubeId(v.video_url);
      if (ytId) {
        return `<img src="https://img.youtube.com/vi/${ytId}/mqdefault.jpg" alt="${esc(v.title)}" style="width:100%;height:100%;object-fit:cover;position:absolute;top:0;left:0;" />`;
      }
      return `<iframe src="${esc(v.video_url)}" allowfullscreen></iframe>`;
    }
    return `<video src="${esc(v.video_url)}" muted preload="metadata"></video>`;
  }

  async function loadVideos() {
    const container = document.getElementById('videoList');
    if (!container) return;
    container.innerHTML = '<div class="empty-state"><div class="admin-spinner" style="margin:0 auto 12px;"></div><p>Loading videos...</p></div>';

    const client = SB.getSupabase();
    try {
      const { data, error } = await client
        .from('videos')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false });
      if (error) throw error;

      if (!data || !data.length) {
        container.innerHTML = '<div class="empty-state"><span class="empty-icon">🎬</span><h4>No Videos Yet</h4><p>Click "+ Add Video" to add a YouTube embed or upload a video.</p></div>';
        return;
      }

      container.innerHTML = data.map(v => `
        <div class="video-card">
          <div class="video-card-thumb">
            ${videoThumbHtml(v)}
            <span class="video-type-badge">${v.video_type === 'youtube' ? '▶ YouTube' : '📁 Storage Video'}</span>
          </div>
          <div class="video-card-info">
            <div style="margin-bottom:8px;">${statusBadge(v.status)}</div>
            <h4>${esc(v.title)}</h4>
            <p>${esc(v.description || '')}</p>
            <div style="font-size:0.74rem;color:#6b7a74;margin-bottom:10px;">
              Updated: ${SB.formatDate(v.updated_at)}
            </div>
            <div class="video-card-actions">
              <button type="button" class="btn btn-sm ${v.status === 'published' ? 'btn-warning' : 'btn-success-soft'}" data-vid-toggle="${v.id}" data-status="${v.status}">
                ${v.status === 'published' ? 'Unpublish' : 'Publish'}
              </button>
              <button type="button" class="btn btn-outline btn-sm" data-vid-edit="${v.id}">✏️ Edit</button>
              <button type="button" class="btn btn-danger btn-sm" data-vid-del="${v.id}" data-storage="${esc(v.storage_path || '')}">🗑️</button>
            </div>
          </div>
        </div>
      `).join('');

      container.querySelectorAll('[data-vid-toggle]').forEach(btn => {
        btn.addEventListener('click', () => togglePublishStatus('videos', btn.dataset.vidToggle, btn.dataset.status, loadVideos));
      });
      container.querySelectorAll('[data-vid-edit]').forEach(btn => {
        btn.addEventListener('click', () => openVideoModal(data.find(x => x.id === btn.dataset.vidEdit)));
      });
      container.querySelectorAll('[data-vid-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.vidDel;
          const sp = btn.dataset.storage;
          requestDeleteConfirmation('Delete this video permanently?', async () => {
            const { error: delErr } = await client.from('videos').delete().eq('id', id);
            if (delErr) throw delErr;
            if (sp) await SB.deleteStorageFile(SB.BUCKETS.videos, sp);
            showToast('Video deleted.', 'success');
            await loadVideos();
            refreshOverviewStats();
          });
        });
      });
    } catch (err) {
      container.innerHTML = `<div class="empty-state"><h4>Error Loading Videos</h4><p>${esc(err.message)}</p></div>`;
    }
  }

  function updateVideoTypeUI() {
    const type = document.getElementById('vType')?.value;
    const ytRow = document.getElementById('ytUrlRow');
    const fileRow = document.getElementById('fileUploadRow');
    if (ytRow) ytRow.style.display = type === 'youtube' ? 'block' : 'none';
    if (fileRow) fileRow.style.display = type === 'file' ? 'block' : 'none';
  }

  function openVideoModal(item = null) {
    const ms = state.modals.video;
    ms.editId = item ? item.id : null;
    ms.file = null;
    ms.oldStoragePath = item ? item.storage_path : null;
    ms.existingUrl = item ? item.video_url : null;
    ms.videoType = item ? item.video_type : 'youtube';

    document.getElementById('videoModalTitle').textContent = item ? 'Edit Video' : 'Add New Video';
    document.getElementById('vTitle').value = item ? item.title : '';
    document.getElementById('vDesc').value = item ? (item.description || '') : '';
    document.getElementById('vType').value = item ? item.video_type : 'youtube';
    document.getElementById('vStatus').value = item ? item.status : 'published';
    document.getElementById('vYTUrl').value = item && item.video_type === 'youtube' ? item.video_url : '';
    document.getElementById('videoFileInput').value = '';
    updateVideoTypeUI();

    const prv = document.getElementById('videoPrv');
    if (item && item.video_url) {
      prv.innerHTML = item.video_type === 'youtube'
        ? `<iframe src="${esc(item.video_url)}" style="width:100%;height:100%;" allowfullscreen></iframe>`
        : `<video src="${esc(item.video_url)}" controls style="width:100%;height:100%;object-fit:cover;"></video>`;
    } else {
      prv.innerHTML = '<span style="font-size:2rem;">🎬</span>';
    }
    openModal('modalAddVideo');
  }

  async function saveVideo() {
    const btn = document.getElementById('saveVideoBtn');
    const title = document.getElementById('vTitle').value.trim();
    const desc = document.getElementById('vDesc').value.trim();
    const vType = document.getElementById('vType').value;
    const status = document.getElementById('vStatus').value;
    const ytInput = document.getElementById('vYTUrl').value.trim();
    const ms = state.modals.video;

    if (!title) {
      showToast('Please enter a video title.', 'error');
      return;
    }

    const client = SB.getSupabase();
    setBusy(btn, true, 'Saving...');

    try {
      let videoUrl = ms.existingUrl;
      let storagePath = ms.oldStoragePath;

      if (vType === 'youtube') {
        if (!ytInput) {
          showToast('Please enter a valid YouTube URL.', 'error');
          setBusy(btn, false);
          return;
        }
        videoUrl = SB.normalizeYouTubeUrl(ytInput);
        storagePath = null;
      } else {
        if (ms.file) {
          const uploaded = await SB.uploadMediaFile(SB.BUCKETS.videos, 'videos', ms.file, {
            maxBytes: 100 * 1024 * 1024,
            allowedPrefixes: ['video/'],
            optimize: false
          });
          videoUrl = uploaded.publicUrl;
          storagePath = uploaded.storagePath;
        } else if (!videoUrl || ms.videoType !== 'file') {
          showToast('Please select a video file to upload.', 'error');
          setBusy(btn, false);
          return;
        }
      }

      const payload = {
        title,
        description: desc,
        video_type: vType,
        video_url: videoUrl,
        storage_path: storagePath,
        status,
        published_at: status === 'published' ? new Date().toISOString() : null
      };

      if (ms.editId) {
        const { error } = await client.from('videos').update(payload).eq('id', ms.editId);
        if (error) throw error;
        if (ms.oldStoragePath && ms.oldStoragePath !== storagePath) {
          await SB.deleteStorageFile(SB.BUCKETS.videos, ms.oldStoragePath);
        }
        showToast('Video updated!', 'success');
      } else {
        payload.author_id = state.user.id;
        const { error } = await client.from('videos').insert(payload);
        if (error) throw error;
        showToast('Video saved!', 'success');
      }

      closeAllModals();
      await loadVideos();
      refreshOverviewStats();
    } catch (err) {
      showToast(err.message || 'Failed to save video.', 'error');
    } finally {
      setBusy(btn, false);
    }
  }

  // ============================================================
  // 5. GALLERIES CRUD (stem, clubs, sports, arts)
  // ============================================================
  async function loadGallery(cat) {
    const gridEl = document.getElementById(`galleryGrid-${cat}`);
    if (!gridEl) return;
    gridEl.innerHTML = '<div class="empty-state" style="grid-column:1/-1;"><div class="admin-spinner" style="margin:0 auto 12px;"></div><p>Loading gallery images...</p></div>';

    const client = SB.getSupabase();
    const page = state.pages[cat] || 1;
    const from = (page - 1) * PAGE_SIZE;

    try {
      const { data, count, error } = await client
        .from('gallery')
        .select('*', { count: 'exact' })
        .eq('category', cat)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false })
        .range(from, from + PAGE_SIZE - 1);

      if (error) throw error;

      let html = (data || []).map(item => `
        <div class="gallery-item" data-id="${item.id}">
          <div class="gallery-item-meta">${statusBadge(item.status)}</div>
          <img src="${esc(item.image_url)}" alt="${esc(item.title)}" loading="lazy" />
          <div class="gallery-item-overlay">
            <button type="button" class="btn btn-sm ${item.status === 'published' ? 'btn-warning' : 'btn-success-soft'}" data-gal-toggle="${item.id}" data-status="${item.status}">
              ${item.status === 'published' ? 'Unpublish' : 'Publish'}
            </button>
            <button type="button" class="btn btn-sm" style="background:rgba(255,255,255,0.18);color:white;border:1px solid rgba(255,255,255,0.35);" data-gal-edit="${item.id}">✏️ Edit</button>
            <button type="button" class="btn btn-danger btn-sm" data-gal-del="${item.id}" data-storage="${esc(item.storage_path || '')}">🗑️ Delete</button>
          </div>
          <div class="gallery-item-caption" title="${esc(item.title)} · Updated ${SB.formatDate(item.updated_at)}">${esc(item.title)}</div>
        </div>
      `).join('');

      html += `
        <button type="button" class="gallery-add-btn" data-gal-add="${cat}">
          <span class="plus-icon">+</span>
          <span>Add Image</span>
        </button>`;

      gridEl.innerHTML = html;

      gridEl.querySelectorAll('[data-gal-add]').forEach(b => b.addEventListener('click', () => openGalleryModal(cat)));
      gridEl.querySelectorAll('[data-gal-toggle]').forEach(b => {
        b.addEventListener('click', e => {
          e.stopPropagation();
          togglePublishStatus('gallery', b.dataset.galToggle, b.dataset.status, () => loadGallery(cat));
        });
      });
      gridEl.querySelectorAll('[data-gal-edit]').forEach(b => {
        b.addEventListener('click', e => {
          e.stopPropagation();
          openGalleryModal(cat, data.find(x => x.id === b.dataset.galEdit));
        });
      });
      gridEl.querySelectorAll('[data-gal-del]').forEach(b => {
        b.addEventListener('click', e => {
          e.stopPropagation();
          const id = b.dataset.galDel;
          const sp = b.dataset.storage;
          requestDeleteConfirmation('Permanently delete this gallery image from database and storage?', async () => {
            const { error: delErr } = await client.from('gallery').delete().eq('id', id);
            if (delErr) throw delErr;
            if (sp) await SB.deleteStorageFile(SB.BUCKETS.gallery, sp);
            showToast('Gallery image deleted.', 'success');
            await loadGallery(cat);
            refreshOverviewStats();
          });
        });
      });

      renderPagination(`galleryPagination-${cat}`, page, count || 0, nextPage => {
        state.pages[cat] = nextPage;
        loadGallery(cat);
      });
    } catch (err) {
      gridEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><h4>Error Loading Gallery</h4><p>${esc(err.message)}</p></div>`;
    }
  }

  function openGalleryModal(cat, item = null) {
    const ms = state.modals.gallery;
    ms.cat = cat;
    ms.editId = item ? item.id : null;
    ms.file = null;
    ms.oldStoragePath = item ? item.storage_path : null;
    ms.existingUrl = item ? item.image_url : null;

    document.getElementById('imgModalTitle').textContent = item ? 'Edit Gallery Image' : `Add Image to ${cat.toUpperCase()}`;
    document.getElementById('iCaption').value = item ? item.title : '';
    document.getElementById('iStatus').value = item ? item.status : 'published';
    document.getElementById('iSortOrder').value = item ? String(item.sort_order || 0) : '0';
    document.getElementById('imageFileInput').value = '';

    const prv = document.getElementById('imgPreview');
    if (item && item.image_url) {
      prv.innerHTML = `<img src="${esc(item.image_url)}" alt="Gallery preview" />`;
    } else {
      prv.innerHTML = '<span>🖼️ Preview appears here</span>';
    }
    openModal('modalAddImage');
  }

  async function saveGalleryImage() {
    const btn = document.getElementById('saveImageBtn');
    const ms = state.modals.gallery;
    const caption = document.getElementById('iCaption').value.trim();
    const status = document.getElementById('iStatus').value;
    const sortOrder = parseInt(document.getElementById('iSortOrder').value || '0', 10) || 0;

    if (!caption) {
      showToast('Please provide an image title or caption.', 'error');
      return;
    }
    if (!ms.file && !ms.existingUrl) {
      showToast('Please select an image to upload.', 'error');
      return;
    }

    const client = SB.getSupabase();
    setBusy(btn, true, 'Uploading & saving...');

    try {
      let imageUrl = ms.existingUrl;
      let storagePath = ms.oldStoragePath;

      if (ms.file) {
        const uploaded = await SB.uploadMediaFile(SB.BUCKETS.gallery, ms.cat, ms.file);
        imageUrl = uploaded.publicUrl;
        storagePath = uploaded.storagePath;
      }

      const payload = {
        title: caption,
        category: ms.cat,
        image_url: imageUrl,
        storage_path: storagePath,
        sort_order: sortOrder,
        status,
        published_at: status === 'published' ? new Date().toISOString() : null
      };

      if (ms.editId) {
        const { error } = await client.from('gallery').update(payload).eq('id', ms.editId);
        if (error) throw error;
        if (ms.file && ms.oldStoragePath && ms.oldStoragePath !== storagePath) {
          await SB.deleteStorageFile(SB.BUCKETS.gallery, ms.oldStoragePath);
        }
        showToast('Gallery image updated!', 'success');
      } else {
        payload.author_id = state.user.id;
        const { error } = await client.from('gallery').insert(payload);
        if (error) throw error;
        showToast('Image uploaded and added to gallery!', 'success');
      }

      closeAllModals();
      await loadGallery(ms.cat);
      refreshOverviewStats();
    } catch (err) {
      showToast(err.message || 'Failed to save gallery image.', 'error');
    } finally {
      setBusy(btn, false);
    }
  }

  // ============================================================
  // 6. ACADEMIC & EDITABLE PAGES CRUD
  // ============================================================
  async function loadPages() {
    const listEl = document.getElementById('pagesList');
    if (!listEl) return;
    listEl.innerHTML = '<div class="empty-state"><div class="admin-spinner" style="margin:0 auto 12px;"></div><p>Loading page content...</p></div>';

    const client = SB.getSupabase();
    const search = document.getElementById('searchPages')?.value.trim() || '';
    const groupFilter = document.getElementById('filterPagesGroup')?.value || 'all';

    try {
      let query = client
        .from('pages')
        .select('*')
        .order('page_group', { ascending: true })
        .order('slug', { ascending: true });

      if (groupFilter !== 'all') query = query.eq('page_group', groupFilter);
      if (search) query = query.or(`title.ilike.%${search}%,slug.ilike.%${search}%,content.ilike.%${search}%`);

      const { data, error } = await query;
      if (error) throw error;

      if (!data || !data.length) {
        listEl.innerHTML = '<div class="empty-state"><span class="empty-icon">📄</span><h4>No Page Content Blocks Found</h4><p>Add editable content blocks for academics, achievements, or about pages.</p></div>';
        return;
      }

      listEl.innerHTML = data.map(item => `
        <div class="cms-item-card">
          ${item.image_url ? `<div class="cms-item-thumb"><img src="${esc(item.image_url)}" alt="${esc(item.title)}" loading="lazy" /></div>` : '<div class="cms-item-thumb">📄</div>'}
          <div class="cms-item-body">
            <div class="cms-item-badges">
              ${statusBadge(item.status)}
              <span class="category-chip">${esc(item.page_group)}</span>
              <span class="category-chip" style="font-family:monospace;text-transform:none;">${esc(item.slug)}</span>
            </div>
            <h4>${esc(item.title)}</h4>
            <p class="cms-item-excerpt">${esc(item.content)}</p>
            <div class="cms-item-meta">
              <span>Created: ${SB.formatDate(item.created_at)}</span>
              <span>Last Updated: ${SB.formatDateTime(item.updated_at)}</span>
            </div>
          </div>
          <div class="cms-item-actions">
            <div class="cms-item-actions-row">
              <button type="button" class="btn btn-sm ${item.status === 'published' ? 'btn-warning' : 'btn-success-soft'}" data-page-toggle="${item.id}" data-status="${item.status}">
                ${item.status === 'published' ? 'Unpublish' : 'Publish'}
              </button>
              <button type="button" class="btn btn-outline btn-sm" data-page-edit="${item.id}">✏️ Edit</button>
              <button type="button" class="btn btn-danger btn-sm" data-page-del="${item.id}" data-storage="${esc(item.storage_path || '')}">🗑️</button>
            </div>
          </div>
        </div>
      `).join('');

      listEl.querySelectorAll('[data-page-toggle]').forEach(btn => {
        btn.addEventListener('click', () => togglePublishStatus('pages', btn.dataset.pageToggle, btn.dataset.status, loadPages));
      });
      listEl.querySelectorAll('[data-page-edit]').forEach(btn => {
        btn.addEventListener('click', () => openPageModal(data.find(x => x.id === btn.dataset.pageEdit)));
      });
      listEl.querySelectorAll('[data-page-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.pageDel;
          const sp = btn.dataset.storage;
          requestDeleteConfirmation('Delete this editable page block? Public sections using this slug will fall back to default text.', async () => {
            const { error: delErr } = await client.from('pages').delete().eq('id', id);
            if (delErr) throw delErr;
            if (sp) await SB.deleteStorageFile(SB.BUCKETS.pages, sp);
            showToast('Page block deleted.', 'success');
            await loadPages();
            refreshOverviewStats();
          });
        });
      });
    } catch (err) {
      listEl.innerHTML = `<div class="empty-state"><h4>Error Loading Pages</h4><p>${esc(err.message)}</p></div>`;
    }
  }

  function openPageModal(item = null) {
    const ms = state.modals.page;
    ms.editId = item ? item.id : null;
    ms.file = null;
    ms.oldStoragePath = item ? item.storage_path : null;
    ms.existingUrl = item ? item.image_url : null;
    ms.removeImage = false;

    document.getElementById('pageModalTitle').textContent = item ? `Edit: ${item.slug}` : 'New Page Content Block';
    const slugEl = document.getElementById('pSlug');
    slugEl.value = item ? item.slug : '';
    slugEl.disabled = Boolean(item);
    document.getElementById('pGroup').value = item ? item.page_group : 'academics';
    document.getElementById('pTitle').value = item ? item.title : '';
    document.getElementById('pSubtitle').value = item ? (item.subtitle || '') : '';
    document.getElementById('pContent').value = item ? (item.content || '') : '';
    document.getElementById('pMetadata').value = item && item.metadata ? JSON.stringify(item.metadata, null, 2) : '{}';
    document.getElementById('pStatus').value = item ? item.status : 'published';
    document.getElementById('pageImageInput').value = '';

    const prv = document.getElementById('pageImgPreview');
    const clearBtn = document.getElementById('pageClearImgBtn');
    if (item && item.image_url) {
      prv.innerHTML = `<img src="${esc(item.image_url)}" alt="Page image preview" />`;
      clearBtn.style.display = 'inline-flex';
    } else {
      prv.innerHTML = '<span>🖼️ No image selected</span>';
      clearBtn.style.display = 'none';
    }
    openModal('modalPage');
  }

  async function savePage() {
    const btn = document.getElementById('savePageBtn');
    const ms = state.modals.page;
    const slug = document.getElementById('pSlug').value.trim().toLowerCase();
    const title = document.getElementById('pTitle').value.trim();
    const content = document.getElementById('pContent').value.trim();
    const status = document.getElementById('pStatus').value;

    if (!slug || !title) {
      showToast('Slug and title are required.', 'error');
      return;
    }

    let metadata = {};
    const metaRaw = document.getElementById('pMetadata').value.trim();
    if (metaRaw) {
      try {
        metadata = JSON.parse(metaRaw);
      } catch {
        showToast('Metadata must be valid JSON.', 'error');
        return;
      }
    }

    const client = SB.getSupabase();
    setBusy(btn, true, 'Saving...');
    try {
      let imageUrl = ms.removeImage ? null : ms.existingUrl;
      let storagePath = ms.removeImage ? null : ms.oldStoragePath;

      if (ms.file) {
        const uploaded = await SB.uploadMediaFile(SB.BUCKETS.pages, 'pages', ms.file);
        imageUrl = uploaded.publicUrl;
        storagePath = uploaded.storagePath;
      }

      const payload = {
        slug,
        page_group: document.getElementById('pGroup').value,
        title,
        subtitle: document.getElementById('pSubtitle').value.trim() || null,
        content,
        metadata,
        status,
        image_url: imageUrl,
        storage_path: storagePath,
        updated_by: state.user.id,
        published_at: status === 'published' ? new Date().toISOString() : null
      };

      if (ms.editId) {
        const { error } = await client.from('pages').update(payload).eq('id', ms.editId);
        if (error) throw error;
        if ((ms.file || ms.removeImage) && ms.oldStoragePath && ms.oldStoragePath !== storagePath) {
          await SB.deleteStorageFile(SB.BUCKETS.pages, ms.oldStoragePath);
        }
        showToast('Page content updated!', 'success');
      } else {
        const { error } = await client.from('pages').insert(payload);
        if (error) throw error;
        showToast('Page content created!', 'success');
      }

      closeAllModals();
      await loadPages();
      refreshOverviewStats();
    } catch (err) {
      showToast(err.message || 'Failed to save page content.', 'error');
    } finally {
      setBusy(btn, false);
    }
  }

  // ============================================================
  // 7. WEBSITE SETTINGS & PROFILE MANAGEMENT
  // ============================================================
  async function loadSettings() {
    const client = SB.getSupabase();
    if (!client) return;

    if (state.profile) {
      document.getElementById('profileFullName').value = state.profile.full_name || '';
      document.getElementById('profileEmailRole').value = `${state.profile.email} (${state.profile.role})`;
    }

    try {
      const { data, error } = await client
        .from('settings')
        .select('setting_value')
        .eq('setting_key', 'school_info')
        .maybeSingle();
      if (error) throw error;

      const v = (data && data.setting_value) || {};
      document.getElementById('setSchoolName').value = v.school_name || 'Cornerstone Group of Schools';
      document.getElementById('setShortName').value = v.short_name || 'Cornerstone College';
      document.getElementById('setMotto').value = v.motto || 'Discipline and Excellence';
      document.getElementById('setSession').value = v.academic_session || '2026/2027';
      document.getElementById('setAdmissionsBadge').value = v.admissions_badge || '2026/2027 Admissions Open';
      document.getElementById('setPhonePrimary').value = v.phone_primary || '+234 806 030 7628';
      document.getElementById('setWhatsapp').value = v.whatsapp_number || '2348060307628';
      document.getElementById('setEmailInfo').value = v.email_info || 'info@cornerstonecollege.com';
      document.getElementById('setEmailAdmissions').value = v.email_admissions || 'admissions@cornerstonecollege.com';
      document.getElementById('setAddress').value = v.address || 'New Iyaji Layout, Oyo, Oyo State, Nigeria';
      document.getElementById('setAdmissionsOpen').checked = v.admissions_open !== false;
    } catch (err) {
      showToast(err.message || 'Failed to load settings.', 'error');
    }
  }

  async function saveSchoolSettings() {
    const btn = document.getElementById('saveSettingsBtn');
    const client = SB.getSupabase();
    setBusy(btn, true, 'Saving settings...');

    const settingValue = {
      school_name: document.getElementById('setSchoolName').value.trim(),
      short_name: document.getElementById('setShortName').value.trim(),
      motto: document.getElementById('setMotto').value.trim(),
      academic_session: document.getElementById('setSession').value.trim(),
      admissions_badge: document.getElementById('setAdmissionsBadge').value.trim(),
      phone_primary: document.getElementById('setPhonePrimary').value.trim(),
      whatsapp_number: document.getElementById('setWhatsapp').value.trim(),
      email_info: document.getElementById('setEmailInfo').value.trim(),
      email_admissions: document.getElementById('setEmailAdmissions').value.trim(),
      address: document.getElementById('setAddress').value.trim(),
      admissions_open: document.getElementById('setAdmissionsOpen').checked
    };

    try {
      const { error } = await client
        .from('settings')
        .upsert({
          setting_key: 'school_info',
          setting_value: settingValue,
          is_public: true,
          updated_by: state.user.id
        }, { onConflict: 'setting_key' });
      if (error) throw error;
      showToast('Website settings saved and synced!', 'success');
    } catch (err) {
      showToast(err.message || 'Only senior admins can modify website settings.', 'error');
    } finally {
      setBusy(btn, false);
    }
  }

  async function saveProfileName() {
    const btn = document.getElementById('saveProfileBtn');
    const fullName = document.getElementById('profileFullName').value.trim();
    if (!fullName) {
      showToast('Full name cannot be empty.', 'error');
      return;
    }
    const client = SB.getSupabase();
    setBusy(btn, true, 'Saving...');
    try {
      const { error } = await client
        .from('profiles')
        .update({ full_name: fullName })
        .eq('id', state.user.id);
      if (error) throw error;
      state.profile.full_name = fullName;
      document.getElementById('adminDisplayName').textContent = fullName;
      document.getElementById('welcomeAdminName').textContent = fullName;
      showToast('Administrator name updated!', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to update profile.', 'error');
    } finally {
      setBusy(btn, false);
    }
  }

  async function changeAdminPassword() {
    const btn = document.getElementById('changePasswordBtn');
    const p1 = document.getElementById('settingsNewPw').value;
    const p2 = document.getElementById('settingsConfirmPw').value;
    if (p1.length < 8) {
      showToast('New password must be at least 8 characters.', 'error');
      return;
    }
    if (p1 !== p2) {
      showToast('Passwords do not match.', 'error');
      return;
    }

    const client = SB.getSupabase();
    setBusy(btn, true, 'Updating...');
    try {
      const { error } = await client.auth.updateUser({ password: p1 });
      if (error) throw error;
      document.getElementById('settingsNewPw').value = '';
      document.getElementById('settingsConfirmPw').value = '';
      showToast('Password updated securely!', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to update password.', 'error');
    } finally {
      setBusy(btn, false);
    }
  }

  async function exportSupabaseBackup() {
    const btn = document.getElementById('exportDataBtn');
    const client = SB.getSupabase();
    setBusy(btn, true, 'Exporting...');
    try {
      const [announcements, news, events, gallery, videos, pages, settings] = await Promise.all([
        client.from('announcements').select('*'),
        client.from('news').select('*'),
        client.from('events').select('*'),
        client.from('gallery').select('*'),
        client.from('videos').select('*'),
        client.from('pages').select('*'),
        client.from('settings').select('*')
      ]);

      const payload = {
        exported_at: new Date().toISOString(),
        announcements: announcements.data || [],
        news: news.data || [],
        events: events.data || [],
        gallery: gallery.data || [],
        videos: videos.data || [],
        pages: pages.data || [],
        settings: settings.data || []
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `cornerstone-supabase-backup-${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      showToast('Database backup exported!', 'success');
    } catch (err) {
      showToast(err.message || 'Export failed.', 'error');
    } finally {
      setBusy(btn, false);
    }
  }

  // ============================================================
  // NAVIGATION & DASHBOARD INITIALISATION
  // ============================================================
  function activateSection(sectionId) {
    state.activeSection = sectionId;
    document.querySelectorAll('.admin-section').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.sidebar-link[data-section]').forEach(l => l.classList.remove('active'));
    document.getElementById('section-' + sectionId)?.classList.add('active');
    document.querySelector(`.sidebar-link[data-section="${sectionId}"]`)?.classList.add('active');

    const labels = {
      overview:      { title: 'Dashboard Overview',         sub: 'Live overview of published and draft content' },
      announcements: { title: 'Announcements & Notices',    sub: 'Manage school notices displayed on the homepage' },
      news:          { title: 'News & Articles',            sub: 'Publish school stories, achievements, and updates' },
      events:        { title: 'Events & Activities',        sub: 'Manage upcoming and past school calendar events' },
      videos:        { title: 'Video Management',           sub: 'Manage homepage student & showcase videos' },
      stem:          { title: 'STEM & Code Lab Gallery',    sub: 'Manage STEM gallery photographs in Supabase Storage' },
      clubs:         { title: 'Recreational Clubs Gallery', sub: 'Manage Clubs gallery photographs in Supabase Storage' },
      sports:        { title: 'Sports & Athletics Gallery', sub: 'Manage Sports gallery photographs in Supabase Storage' },
      arts:          { title: 'Arts & Culture Gallery',     sub: 'Manage Arts gallery photographs in Supabase Storage' },
      pages:         { title: 'Academic & Page Content',    sub: 'Edit academic levels, achievements, about & admissions' },
      settings:      { title: 'Website & Account Settings', sub: 'School settings, admin profile, and backups' }
    };

    const meta = labels[sectionId];
    if (meta) {
      document.getElementById('topbarTitle').textContent = meta.title;
      document.getElementById('topbarSub').textContent = meta.sub;
    }

    if (sectionId === 'overview')      refreshOverviewStats();
    if (sectionId === 'announcements') loadAnnouncements();
    if (sectionId === 'news')          loadNews();
    if (sectionId === 'events')        loadEvents();
    if (sectionId === 'videos')        loadVideos();
    if (['stem', 'clubs', 'sports', 'arts'].includes(sectionId)) loadGallery(sectionId);
    if (sectionId === 'pages')         loadPages();
    if (sectionId === 'settings')      loadSettings();
  }

  async function initDashboard() {
    const authed = await requireAdminAuth();
    if (!authed) return;

    // Sidebar nav
    document.querySelectorAll('.sidebar-link[data-section]').forEach(link => {
      link.addEventListener('click', () => {
        activateSection(link.dataset.section);
        document.getElementById('adminSidebar')?.classList.remove('open');
      });
    });

    // Quick overview shortcuts
    document.querySelectorAll('[data-goto]').forEach(btn => {
      btn.addEventListener('click', () => activateSection(btn.dataset.goto));
    });
    document.querySelectorAll('[data-goto-create]').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.gotoCreate;
        if (target === 'announcement') { activateSection('announcements'); openAnnouncementModal(); }
        if (target === 'news') { activateSection('news'); openNewsModal(); }
        if (target === 'event') { activateSection('events'); openEventModal(); }
      });
    });

    // Mobile sidebar toggle
    document.getElementById('sidebarToggle')?.addEventListener('click', () => {
      document.getElementById('adminSidebar')?.classList.toggle('open');
    });

    // Logout buttons
    const onLogoutClick = () => {
      if (confirm('Sign out of the Cornerstone Admin Portal?')) performLogout();
    };
    document.getElementById('logoutBtn')?.addEventListener('click', onLogoutClick);
    document.getElementById('logoutBtn2')?.addEventListener('click', onLogoutClick);

    // Modal close handlers
    document.querySelectorAll('.modal-close, [data-close-modal]').forEach(btn => {
      btn.addEventListener('click', closeAllModals);
    });
    document.addEventListener('click', e => {
      if (e.target.classList.contains('modal-backdrop')) closeAllModals();
    });

    // Confirm delete button
    document.getElementById('confirmDeleteBtn')?.addEventListener('click', async () => {
      const btn = document.getElementById('confirmDeleteBtn');
      if (!state.pendingDelete) return;
      setBusy(btn, true, 'Deleting...');
      try {
        await state.pendingDelete();
        state.pendingDelete = null;
        closeAllModals();
      } catch (err) {
        showToast(err.message || 'Delete failed. Check your role permissions.', 'error');
      } finally {
        setBusy(btn, false);
      }
    });

    // Add item buttons
    document.getElementById('btnAddAnnouncement')?.addEventListener('click', () => openAnnouncementModal());
    document.getElementById('btnAddNews')?.addEventListener('click', () => openNewsModal());
    document.getElementById('btnAddEvent')?.addEventListener('click', () => openEventModal());
    document.getElementById('btnAddVideo')?.addEventListener('click', () => openVideoModal());
    document.getElementById('btnAddPage')?.addEventListener('click', () => openPageModal());
    document.querySelectorAll('[data-add-gallery]').forEach(btn => {
      btn.addEventListener('click', () => openGalleryModal(btn.dataset.addGallery));
    });

    // Search & filter listeners
    let searchTimer;
    const debounced = fn => () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(fn, 260);
    };
    document.getElementById('searchAnnouncements')?.addEventListener('input', debounced(() => { state.pages.announcements = 1; loadAnnouncements(); }));
    document.getElementById('filterAnnouncementsStatus')?.addEventListener('change', () => { state.pages.announcements = 1; loadAnnouncements(); });
    document.getElementById('searchNews')?.addEventListener('input', debounced(() => { state.pages.news = 1; loadNews(); }));
    document.getElementById('filterNewsStatus')?.addEventListener('change', () => { state.pages.news = 1; loadNews(); });
    document.getElementById('searchEvents')?.addEventListener('input', debounced(() => { state.pages.events = 1; loadEvents(); }));
    document.getElementById('filterEventsStatus')?.addEventListener('change', () => { state.pages.events = 1; loadEvents(); });
    document.getElementById('searchPages')?.addEventListener('input', debounced(loadPages));
    document.getElementById('filterPagesGroup')?.addEventListener('change', loadPages);

    // Announcement image input & clear
    document.getElementById('annImageInput')?.addEventListener('change', e => {
      if (e.target.files && e.target.files[0]) {
        previewImageFile(e.target.files[0], 'annImgPreview', 'annClearImgBtn', state.modals.announcement);
      }
    });
    document.getElementById('annClearImgBtn')?.addEventListener('click', () => {
      state.modals.announcement.file = null;
      state.modals.announcement.removeImage = true;
      document.getElementById('annImageInput').value = '';
      document.getElementById('annImgPreview').innerHTML = '<span>🖼️ No image selected</span>';
      document.getElementById('annClearImgBtn').style.display = 'none';
    });

    // News image drop zone & clear
    initDropZone('newsUploadZone', 'newsImageInput', file => previewImageFile(file, 'newsImgPreview', 'newsClearImgBtn', state.modals.news));
    document.getElementById('newsClearImgBtn')?.addEventListener('click', () => {
      state.modals.news.file = null;
      state.modals.news.removeImage = true;
      document.getElementById('newsImageInput').value = '';
      document.getElementById('newsImgPreview').innerHTML = '<span>🖼️ Preview appears here</span>';
      document.getElementById('newsClearImgBtn').style.display = 'none';
    });

    // Event image drop zone & clear
    initDropZone('eventUploadZone', 'eventImageInput', file => previewImageFile(file, 'eventImgPreview', 'eventClearImgBtn', state.modals.event));
    document.getElementById('eventClearImgBtn')?.addEventListener('click', () => {
      state.modals.event.file = null;
      state.modals.event.removeImage = true;
      document.getElementById('eventImageInput').value = '';
      document.getElementById('eventImgPreview').innerHTML = '<span>🖼️ Preview appears here</span>';
      document.getElementById('eventClearImgBtn').style.display = 'none';
    });

    // Gallery image drop zone
    initDropZone('imageUploadZone', 'imageFileInput', file => previewImageFile(file, 'imgPreview', null, state.modals.gallery));

    // Page image input & clear
    document.getElementById('pageImageInput')?.addEventListener('change', e => {
      if (e.target.files && e.target.files[0]) {
        previewImageFile(e.target.files[0], 'pageImgPreview', 'pageClearImgBtn', state.modals.page);
      }
    });
    document.getElementById('pageClearImgBtn')?.addEventListener('click', () => {
      state.modals.page.file = null;
      state.modals.page.removeImage = true;
      document.getElementById('pageImageInput').value = '';
      document.getElementById('pageImgPreview').innerHTML = '<span>🖼️ No image selected</span>';
      document.getElementById('pageClearImgBtn').style.display = 'none';
    });

    // Video type switch & upload zone
    document.getElementById('vType')?.addEventListener('change', updateVideoTypeUI);
    document.getElementById('vYTUrl')?.addEventListener('input', e => {
      const embed = SB.normalizeYouTubeUrl(e.target.value);
      const ytId = SB.extractYouTubeId(embed);
      const prv = document.getElementById('videoPrv');
      if (ytId && prv) {
        prv.innerHTML = `<iframe src="${esc(embed)}" style="width:100%;height:100%;" allowfullscreen></iframe>`;
      }
    });
    initDropZone('videoUploadZone', 'videoFileInput', file => {
      if (!file.type.startsWith('video/')) {
        showToast('Please choose a valid video file (MP4, WebM, OGG).', 'error');
        return;
      }
      if (file.size > 100 * 1024 * 1024) {
        showToast('Video exceeds 100MB limit. Use a YouTube link instead.', 'error');
        return;
      }
      state.modals.video.file = file;
      const objUrl = URL.createObjectURL(file);
      document.getElementById('videoPrv').innerHTML = `<video src="${objUrl}" controls style="width:100%;height:100%;object-fit:cover;"></video>`;
    });

    // Modal save buttons
    document.getElementById('saveAnnBtn')?.addEventListener('click', e => saveAnnouncement(null, e.currentTarget));
    document.getElementById('saveAnnDraftBtn')?.addEventListener('click', e => saveAnnouncement('draft', e.currentTarget));
    document.getElementById('saveNewsBtn')?.addEventListener('click', e => saveNews(null, e.currentTarget));
    document.getElementById('saveNewsDraftBtn')?.addEventListener('click', e => saveNews('draft', e.currentTarget));
    document.getElementById('saveEventBtn')?.addEventListener('click', e => saveEvent(null, e.currentTarget));
    document.getElementById('saveEventDraftBtn')?.addEventListener('click', e => saveEvent('draft', e.currentTarget));
    document.getElementById('saveVideoBtn')?.addEventListener('click', saveVideo);
    document.getElementById('saveImageBtn')?.addEventListener('click', saveGalleryImage);
    document.getElementById('savePageBtn')?.addEventListener('click', savePage);

    // Settings & Profile actions
    document.getElementById('schoolSettingsForm')?.addEventListener('submit', saveSchoolSettings);
    document.getElementById('saveProfileBtn')?.addEventListener('click', saveProfileName);
    document.getElementById('changePasswordBtn')?.addEventListener('click', changeAdminPassword);
    document.getElementById('exportDataBtn')?.addEventListener('click', exportSupabaseBackup);

    activateSection('overview');
  }

  // ============================================================
  // AUTO-INIT
  // ============================================================
  document.addEventListener('DOMContentLoaded', () => {
    const page = document.body.getAttribute('data-page');
    if (page === 'admin-login') initLoginPage();
    if (page === 'admin-dashboard') initDashboard();
  });
})(window);
