import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

let passed = 0;
let failed = 0;

async function runCheck(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL  ${name}\n      ${err.message}`);
  }
}

function read(relPath) {
  return fs.readFileSync(path.join(rootDir, relPath), 'utf8');
}

// 1. Security & Credential Removal Checks
await runCheck('No hardcoded admin credentials in HTML or JS', () => {
  const files = [
    'admin-login.html',
    'admin-dashboard.html',
    'assets/js/admin.js',
    'assets/js/public-site.js',
    'assets/js/supabase-client.js',
    'assets/js/env.js'
  ];
  for (const f of files) {
    const content = read(f);
    assert.ok(!content.includes('cornerstone@2026'), `Found old default password in ${f}`);
    assert.ok(!content.includes('ADMIN_CREDS'), `Found ADMIN_CREDS constant in ${f}`);
    assert.ok(!content.includes('Default Credentials'), `Found Default Credentials box in ${f}`);
  }
});

await runCheck('No service_role secret leaked in frontend source files', () => {
  const frontendFiles = [
    'index.html',
    'about.html',
    'programmes.html',
    'admissions.html',
    'contact.html',
    'admin-login.html',
    'admin-dashboard.html',
    'assets/js/env.js',
    'assets/js/supabase-client.js',
    'assets/js/admin.js',
    'assets/js/public-site.js',
    'assets/js/main.js',
    'assets/js/contact-wizard.js'
  ];
  for (const f of frontendFiles) {
    const content = read(f);
    assert.ok(!content.includes('SUPABASE_SERVICE_ROLE_KEY'), `Service role var referenced in ${f}`);
    assert.ok(!content.includes('service_role'), `service_role keyword found in ${f}`);
  }
});

await runCheck('.env.example contains placeholders only (no real secrets)', () => {
  const envEx = read('.env.example');
  assert.ok(envEx.includes('SUPABASE_URL=https://your-project-ref.supabase.co'));
  assert.ok(envEx.includes('SUPABASE_ANON_KEY=your-supabase-anon-or-publishable-key'));
  assert.ok(envEx.includes('SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key'));
});

// 2. JavaScript Syntax & Module Checks
await runCheck('All JS files parse cleanly without syntax errors', () => {
  const jsFiles = [
    'assets/js/env.js',
    'assets/js/supabase-client.js',
    'assets/js/admin.js',
    'assets/js/public-site.js',
    'assets/js/main.js',
    'assets/js/contact-wizard.js'
  ];
  for (const f of jsFiles) {
    new vm.Script(read(f), { filename: f });
  }
});

// 3. HTML Wiring Checks
await runCheck('All HTML pages include required Supabase scripts and page identifiers', () => {
  const publicPages = ['index.html', 'programmes.html', 'about.html', 'admissions.html', 'contact.html'];
  for (const p of publicPages) {
    const html = read(p);
    assert.ok(html.includes('data-page='), `${p} missing body data-page attribute`);
    assert.ok(html.includes('@supabase/supabase-js@2'), `${p} missing supabase-js CDN`);
    assert.ok(html.includes('assets/js/env.js'), `${p} missing env.js`);
    assert.ok(html.includes('assets/js/supabase-client.js'), `${p} missing supabase-client.js`);
    assert.ok(html.includes('assets/js/public-site.js'), `${p} missing public-site.js`);
    assert.ok(!html.includes('assets/js/admin.js'), `${p} should not load admin.js`);
  }

  const indexHtml = read('index.html');
  assert.ok(indexHtml.includes('id="publicAnnouncementsGrid"'), 'index.html missing announcements container');
  assert.ok(indexHtml.includes('id="publicNewsGrid"'), 'index.html missing news grid');
  assert.ok(indexHtml.includes('id="publicEventsGrid"'), 'index.html missing events grid');

  const dashHtml = read('admin-dashboard.html');
  assert.ok(dashHtml.includes('id="authGuardOverlay"'), 'admin-dashboard.html missing auth guard overlay');
  ['announcements', 'news', 'events', 'videos', 'stem', 'clubs', 'sports', 'arts', 'pages', 'settings'].forEach(sec => {
    assert.ok(dashHtml.includes(`id="section-${sec}"`), `admin-dashboard.html missing section-${sec}`);
  });
});

// 4. SQL Migrations Integrity Checks
await runCheck('SQL migrations define all required tables, RLS policies, buckets, and realtime', () => {
  const schema = read('supabase/migrations/001_schema.sql');
  const rls = read('supabase/migrations/002_rls_policies.sql');
  const storage = read('supabase/migrations/003_storage_buckets.sql');
  const seed = read('supabase/migrations/004_realtime_and_seed.sql');

  const tables = ['profiles', 'announcements', 'news', 'events', 'gallery', 'videos', 'pages', 'settings'];
  for (const tbl of tables) {
    assert.ok(schema.includes(`CREATE TABLE IF NOT EXISTS public.${tbl}`), `Missing table ${tbl} in 001_schema.sql`);
    assert.ok(rls.includes(`ALTER TABLE public.${tbl}`), `Missing RLS enable for ${tbl} in 002_rls_policies.sql`);
  }
  assert.ok(rls.includes('is_active_admin()'), 'Missing is_active_admin helper');
  assert.ok(rls.includes("status = 'published'"), 'Missing published-only public SELECT policy');

  ['gallery-images', 'news-images', 'event-images', 'site-media'].forEach(b => {
    assert.ok(storage.includes(`'${b}'`), `Missing storage bucket ${b}`);
  });
  assert.ok(storage.includes('ON storage.objects FOR INSERT'), 'Missing storage upload policy');
  assert.ok(seed.includes('supabase_realtime'), 'Missing realtime publication setup');
});

// 5. Local Static Server Serving Check (HTTP 200 for all pages & assets)
await runCheck('Local HTTP server serves all pages and assets with HTTP 200', async () => {
  const mime = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'application/javascript',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp'
  };
  const server = http.createServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];
    const rel = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
    const filePath = path.join(rootDir, rel);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const routes = [
      '/',
      '/about.html',
      '/programmes.html',
      '/admissions.html',
      '/contact.html',
      '/admin-login.html',
      '/admin-dashboard.html',
      '/assets/js/env.js',
      '/assets/js/supabase-client.js',
      '/assets/js/admin.js',
      '/assets/js/public-site.js',
      '/assets/css/style.css',
      '/assets/css/admin.css'
    ];
    for (const r of routes) {
      const resp = await fetch(`http://127.0.0.1:${port}${r}`);
      assert.equal(resp.status, 200, `Route ${r} returned ${resp.status}`);
    }
  } finally {
    server.close();
  }
});

// 6. Optional Live Supabase Verification (runs when .env has real credentials)
const envFile = path.join(rootDir, '.env');
let liveUrl = process.env.SUPABASE_URL || '';
let liveKey = process.env.SUPABASE_ANON_KEY || '';
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(SUPABASE_URL|SUPABASE_ANON_KEY)\s*=\s*(.+?)\s*$/);
    if (m && m[1] === 'SUPABASE_URL' && !liveUrl) liveUrl = m[2].replace(/^["']|["']$/g, '');
    if (m && m[1] === 'SUPABASE_ANON_KEY' && !liveKey) liveKey = m[2].replace(/^["']|["']$/g, '');
  }
}

const hasLiveSupabase =
  liveUrl &&
  liveKey &&
  /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(liveUrl) &&
  !liveUrl.includes('your-project-ref');

if (hasLiveSupabase) {
  await runCheck('Live Supabase: anon can read published content but cannot read profiles or mutate tables', async () => {
    const headers = { apikey: liveKey, Authorization: `Bearer ${liveKey}`, 'Content-Type': 'application/json' };
    const pubRes = await fetch(`${liveUrl}/rest/v1/announcements?select=id,status&limit=5`, { headers });
    assert.equal(pubRes.status, 200, `Announcements query failed with ${pubRes.status}`);
    const rows = await pubRes.json();
    assert.ok(rows.every(r => r.status === 'published'), 'Anon received non-published announcement!');

    const profRes = await fetch(`${liveUrl}/rest/v1/profiles?select=id,email`, { headers });
    const profRows = await profRes.json();
    assert.equal(Array.isArray(profRows) ? profRows.length : 0, 0, 'Anon must not read profiles!');

    const writeRes = await fetch(`${liveUrl}/rest/v1/announcements`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: 'Unauthorized Test', content: 'Should fail', status: 'published' })
    });
    assert.ok(writeRes.status === 401 || writeRes.status === 403, `Anon write should be rejected, got ${writeRes.status}`);
  });
} else {
  console.log('SKIP  Live Supabase API & RLS check (.env not configured with a live Supabase project)');
}

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
