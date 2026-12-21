/* ============================================================
   MENEX KEY Panel — app.js (v2.1.0)
   Roller: owner > admin > reseller (bayi). Görünürlük sunucu
   yetkilerinden (panel_api 'permissions') türetilir; asıl denetim
   her zaman sunucudadır.
   ============================================================ */
let DATA = [], SETTINGS = {}, LOGS = [], USERS = [], chart = null;
let ME = null, PERMS = {};

const $ = id => document.getElementById(id);
function esc(s){ return String(s ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function toast(m){ const t=$('toast'); t.textContent=m; t.classList.add('on'); setTimeout(()=>t.classList.remove('on'),2800); }
function copyText(txt, msg){
  const ok = ()=>toast(msg || 'Kopyalandı');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok).catch(()=>fallbackCopy(txt, ok));
  else fallbackCopy(txt, ok);
}
function fallbackCopy(text, ok){
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly','');
  ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); ok(); } catch(e){ toast('Kopyalanamadı'); }
  ta.remove();
}

async function api(act, body = {}) {
  const r = await fetch(PANEL_API, {
    method: 'POST',
    credentials: 'include',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({act, csrf: CSRF, ...body})
  });
  const raw = await r.text();
  let j;
  try { j = JSON.parse(raw); }
  catch (_) { throw new Error('API geçerli JSON döndürmedi (HTTP ' + r.status + ').'); }
  if (!r.ok && !j.err) throw new Error(j.message || ('HTTP ' + r.status));
  if (j.err === 'Oturum yok') throw new Error('Oturum yok');
  return j;
}

function showLogin(){ document.body.classList.remove('app-on'); $('login').style.display='flex'; $('app').style.display='none'; }
function showApp(){ $('login').style.display='none'; $('app').style.display='block'; document.body.classList.add('app-on'); }

function can(view){
  if (!ME) return view === 'dashboard' || view === 'keys';
  if (view === 'logs') return !!PERMS.view_logs;
  if (view === 'users') return !!PERMS.view_users;
  if (view === 'settings') return ME.role !== 'reseller';
  return true;
}
function go(v){
  if (!can(v)) { v = 'dashboard'; toast('Bu bölüme yetkiniz yok'); }
  document.querySelectorAll('.view').forEach(x=>x.classList.remove('on'));
  const el = $('v-'+v); if (el) el.classList.add('on');
  document.querySelectorAll('.nav-link,.mnav a').forEach(a=>a.classList.toggle('active', a.dataset.v===v));
  try { sessionStorage.setItem('wl_last_view', v); } catch(e){}
  window.scrollTo(0,0);
  if (v === 'users' && PERMS.view_users) loadUsers().catch(()=>{});
}

// ============================================================
// TEMA (RENK) SİSTEMİ — 12 renk (config.php > PANEL_THEMES)
// ============================================================
const THEME_KEY = 'wl_panel_theme';
const THEME_SWATCH = {
  green:'#00ff88', blue:'#25b8ff', purple:'#b967ff', orange:'#ff8a00', pink:'#ff3f9f',
  red:'#ff3b3b', yellow:'#ffd60a', cyan:'#06d6d6', indigo:'#6366f1', teal:'#14b8a6',
  black:'#000000', white:'#f2f4f7'
};
function currentTheme(){ return document.documentElement.getAttribute('data-theme') || 'black'; }
function setTheme(name){
  if (!PANEL_THEMES[name]) return;
  document.documentElement.setAttribute('data-theme', name);
  try { localStorage.setItem(THEME_KEY, name); } catch(e){}
  renderThemeDots();
  if (typeof buildChart === 'function' && $('chart')) buildChart();
}
function renderThemeDots(){
  const active = currentTheme();
  const nav = $('themeDotsNav');
  if (nav) nav.innerHTML = Object.keys(PANEL_THEMES).map(k =>
    `<button class="theme-dot${k===active?' active':''}" style="background:${THEME_SWATCH[k]};color:${THEME_SWATCH[k]}" title="${esc(PANEL_THEMES[k])}" onclick="setTheme('${k}')"></button>`
  ).join('');
  const settings = $('themeDotsSettings');
  if (settings) settings.innerHTML = Object.keys(PANEL_THEMES).map(k =>
    `<div class="theme-swatch${k===active?' is-active':''}">
      <button class="theme-dot${k===active?' active':''}" style="background:${THEME_SWATCH[k]};color:${THEME_SWATCH[k]}" onclick="setTheme('${k}')"></button>
      <span>${esc(PANEL_THEMES[k])}</span>
    </div>`
  ).join('');
}

// ---------- AUTH / ROL ----------
function roleLabel(r){ return r==='owner' ? 'Owner' : r==='admin' ? 'Admin' : 'Bayi'; }
function roleIcon(r){ return r==='owner' ? 'fa-crown' : r==='admin' ? 'fa-shield-halved' : 'fa-store'; }

function applyRoleUI(){
  if (!ME) return;
  document.body.dataset.role = ME.role;
  const chip = $('userChip');
  if (chip) chip.innerHTML = `<i class="fas ${roleIcon(ME.role)}"></i><span>${esc(ME.display_name || ME.username)}</span><b class="role-badge role-${ME.role}">${roleLabel(ME.role)}</b>`;
  const show = (id, on) => { const el = $(id); if (el) el.style.display = on ? '' : 'none'; };
  show('navUsersLink', !!PERMS.view_users);
  show('mnavUsersLink', !!PERMS.view_users);
  show('navLogsLink', !!PERMS.view_logs);
  show('mnavLogsLink', !!PERMS.view_logs);
  show('navSettingsLink', ME.role !== 'reseller');
  show('mnavSettingsLink', ME.role !== 'reseller');
  show('aiInsightCard', ME.role !== 'reseller');
  const isOwner = ME.role === 'owner';
  ['feedbackCard','apiKeyCard','userCreateCard'].forEach(id => show(id, isOwner));
  document.querySelectorAll('.owner-only-note').forEach(el => el.style.display = isOwner ? 'none' : '');
  if ($('tglKill')) $('tglKill').disabled = !isOwner;
  if ($('tglHwid')) $('tglHwid').disabled = !isOwner;
  const ot = $('ownerTh'); if (ot) ot.style.display = ME.role === 'reseller' ? 'none' : '';
  if (ME.role === 'reseller') {
    show('resellerBanner', true);
    show('sysStatusCard', false); show('dashLogsCard', false);
    if ($('dashSub')) $('dashSub').textContent = 'Bayi paneli — kendi keylerini üret ve takip et';
    if ($('keysSub')) $('keysSub').textContent = 'Yalnızca senin ürettiğin keyler listelenir';
  }
  const info = $('myUserInfo');
  if (info) info.innerHTML = `<b style="color:var(--text)">${esc(ME.display_name || ME.username)}</b> · @${esc(ME.username)} · Rol: <b style="color:var(--text)">${roleLabel(ME.role)}</b>` +
    (ME.role === 'reseller' ? '<br>Bayi kotan ve üretim hakkın Owner tarafından yönetilir.' : '');
  const badge = $('myRoleBadge');
  if (badge) badge.innerHTML = `<span class="role-badge role-${ME.role}"><i class="fas ${roleIcon(ME.role)}"></i> ${roleLabel(ME.role)}</span>`;
  const apiSt = $('apiKeyStatus');
  if (apiSt) apiSt.innerHTML = SETTINGS.api_key_custom
    ? '<b style="color:var(--ok)">Özel anahtar aktif</b> (panelden yenilenmiş)'
    : '<b style="color:var(--warn)">Eski varsayılan anahtar</b> — güvenlik için yenilemen önerilir';
  renderAiChips();
}

async function login(){
  const err = $('lerr');
  const btn = document.querySelector('.wl-login-btn');
  if (btn) btn.disabled = true;
  if (err) { err.style.display='none'; err.textContent=''; }
  try {
    const r = await api('login', {
      username: $('uname') ? $('uname').value.trim() : '',
      pw: $('pw') ? $('pw').value : ''
    });
    if (!r || !r.ok || !r.user) throw new Error((r && r.err) || 'Giriş doğrulanamadı.');
    CSRF = r.csrf || '';
    ME = r.user;
    PERMS = r.permissions || {};
    showApp();
    applyRoleUI();
    await load();
    await loadLogs();
    if (PERMS.view_users) loadUsers().catch(e => console.warn('Kullanıcılar yüklenemedi:', e));
    toast('Hoş geldin, ' + (ME.display_name || ME.username));
  } catch (e) {
    console.error('MENEX login:', e);
    if (err) {
      err.textContent = e.message || 'Giriş sırasında API bağlantı hatası.';
      err.style.display = 'block';
    }
    showLogin();
  } finally {
    if (btn) btn.disabled = false;
  }
}
function togglePw(){
  const el=$('pw'); const eye=$('pwEye');
  const show = el.type==='password';
  el.type = show?'text':'password';
  if(eye) eye.className = show?'fas fa-eye-slash':'fas fa-eye';
}
async function logout(){ try{ await api('logout'); }catch(e){} CSRF=''; location.reload(); }

// ---------- LOAD ----------
async function load(){
  const r = await api('list');
  DATA = r.licenses || [];
  SETTINGS = r.settings || {};
  if (r.user) ME = r.user;
  if (r.permissions) PERMS = r.permissions;
  applyRoleUI();
  if (ME && ME.role === 'reseller') {
    const mine = DATA.length;
    if ($('resellerBannerText')) $('resellerBannerText').textContent = `Bayi paneli: ${mine} keyin var — yalnızca kendi keylerini üretip görebilirsin.`;
  }
  renderStats(); renderAiInsight(); renderExpiring(); renderDashLogs(); renderKeys(); renderSys();
  if ($('tglKill')) $('tglKill').checked = !!SETTINGS.kill_switch;
  if ($('tglHwid')) $('tglHwid').checked = !!SETTINGS.hwid_lock;
  if ($('fbToken')) $('fbToken').value = SETTINGS.feedback_bot_token || '';
  if ($('fbChat'))  $('fbChat').value  = SETTINGS.feedback_chat_id || '';
  if ($('fbBrand')) $('fbBrand').value = SETTINGS.feedback_brand || '';
  if ($('fbMaker')) $('fbMaker').value = SETTINGS.feedback_maker || '';
  if ($('fbKey'))   $('fbKey').value   = SETTINGS.feedback_token || '';
  buildChart();
}
async function loadLogs(){
  if (!PERMS.view_logs) { LOGS = []; return; }
  return api('logs').then(r=>{ LOGS = r.logs || []; renderStats(); renderLogTable(); renderDashLogs(); });
}

// ---------- STATS ----------
function stats(){
  const notBannedNotFrozen = l => !l.is_banned && !l.frozen;
  return {
    total: DATA.length,
    active: DATA.filter(l=>notBannedNotFrozen(l) && l.is_active !== false && !l.expired && l.devices.length > 0).length,
    banned: DATA.filter(l=>!!l.is_banned).length,
    frozen: DATA.filter(l=>!!l.frozen).length,
    unused: DATA.filter(l=>notBannedNotFrozen(l) && l.is_active !== false && !l.expired && l.devices.length === 0).length,
    expired: DATA.filter(l=>l.expired && notBannedNotFrozen(l)).length,
    devices: DATA.reduce((a,l)=>a+l.devices.length,0),
    usage: DATA.reduce((a,l)=>a+(l.usage_count||0),0)
  };
}
function renderStats(){
  const s = stats();
  const cards = [
    ['active','fa-check-circle','Aktif', s.active,'Aktif Key'],
    ['banned','fa-ban','Banlı', s.banned,'Banlı Key'],
    ['frozen','fa-snowflake','Dondurulmuş', s.frozen,'Dondurulmuş Key'],
    ['unused','fa-clock','Bekliyor', s.unused,'Kullanılmamış'],
    ['neutral','fa-key','Toplam', s.total,'Toplam Key'],
    ['neutral','fa-mobile-screen','Cihaz', s.devices,'Toplam Cihaz'],
    ['neutral','fa-rotate','Kullanım', s.usage,'Toplam Kullanım'],
  ];
  if (PERMS.view_logs) cards.push(['neutral','fa-file-lines','Log', LOGS.length,'Toplam Log']);
  $('dashStats').innerHTML = cards.map(([cls,ic,badge,val,lab])=>`
    <div class="stat ${cls}"><div class="stat-top">
      <div class="stat-ic"><i class="fas ${ic}"></i></div>
      <span class="stat-badge">${badge}</span>
    </div><div class="stat-val" data-v="${val}">0</div><div class="stat-lab">${lab}</div></div>`).join('');
  document.querySelectorAll('.stat-val').forEach(el=>{
    const fin = +el.dataset.v || 0; if (!fin) { el.textContent = '0'; return; }
    let cur = 0; const inc = Math.max(1, Math.ceil(fin/40));
    const t = setInterval(()=>{ cur+=inc; if(cur>=fin){cur=fin;clearInterval(t);} el.textContent = cur.toLocaleString(); }, 22);
  });
}
function renderAiInsight(){
  const card = $('aiInsightCard'); if (!card) return;
  if (ME && ME.role === 'reseller') { card.style.display = 'none'; return; }
  const s = stats();
  const expiring = DATA.filter(l=>{
    if (l.is_banned || l.frozen || l.expired) return false;
    const dl = daysLeft(l);
    return typeof dl === 'number' && dl >= 0 && dl <= 14;
  }).length;
  const el = $('aiInsightText'); if (!el) return;
  el.textContent = `${s.total} key · ${expiring} tanesi 14 gün içinde bitiyor · ${s.unused} kullanılmamış`
    + (s.banned ? ` · ${s.banned} banlı` : '')
    + (SETTINGS.kill_switch ? ' · Kill Switch açık' : ' · Sistem aktif');
}
function askAi(text){
  toggleAi(true);
  setTimeout(()=>sendAi(text), 320);
}
function renderSys(){
  if ($('sysStatus')) $('sysStatus').innerHTML = `
    <div class="li-row"><div class="li-info"><div class="li-ic"><i class="fas fa-code"></i></div><span>API Versiyon</span></div><span class="badge b-info">${esc(SETTINGS.api_version||'1.0.0')}</span></div>
    <div class="li-row"><div class="li-info"><div class="li-ic"><i class="fas fa-fingerprint"></i></div><span>HWID Kilidi</span></div><span class="badge ${SETTINGS.hwid_lock?'b-ok':'b-bad'}">${SETTINGS.hwid_lock?'Açık':'Kapalı'}</span></div>`;
  if ($('sysInfo')) $('sysInfo').innerHTML = `
    <div class="li-row"><div class="li-info"><div class="li-ic"><i class="fas fa-code"></i></div><span>Panel Sürümü</span></div><code>MENEX KEY v${esc(PANEL_VERSION)}</code></div>
    <div class="li-row"><div class="li-info"><div class="li-ic"><i class="fas fa-database"></i></div><span>Veritabanı</span></div><code>db.json (korumalı)</code></div>
    <div class="li-row"><div class="li-info"><div class="li-ic"><i class="fas fa-power-off"></i></div><span>Kill Switch</span></div><span class="badge ${SETTINGS.kill_switch?'b-bad':'b-ok'}">${SETTINGS.kill_switch?'AKTİF':'Kapalı'}</span></div>`;
  if ($('killPill')) {
    $('killPill').className = 'nav-pill ' + (SETTINGS.kill_switch ? 'bad' : 'ok');
    $('killPill').innerHTML = `<i class="fas fa-power-off"></i><span>${SETTINGS.kill_switch?'KILL SWITCH':'SİSTEM AKTİF'}</span>`;
  }
  if ($('killAlert')) $('killAlert').style.display = SETTINGS.kill_switch ? 'flex' : 'none';
}

// ---------- CHART ----------
function cssVar(name, fallback){
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}
function buildChart(){
  const s = stats();
  const el = $('chart'); if (!el || typeof Chart === 'undefined') return;
  if (chart) chart.destroy();
  const items = [
    { label: 'Aktif',        value: Number(s.active) || 0,  color: cssVar('--status-active','#00e676') },
    { label: 'Banlı',        value: Number(s.banned) || 0,  color: cssVar('--status-banned','#ff3b30') },
    { label: 'Dondurulmuş',  value: Number(s.frozen) || 0,  color: cssVar('--status-frozen','#2196f3') },
    { label: 'Kullanılmadı', value: Number(s.unused) || 0,  color: cssVar('--status-unused','#ff9800') }
  ];
  chart = new Chart(el.getContext('2d'), {
    type: 'doughnut',
    data: { labels: items.map(i => i.label),
      datasets: [{ data: items.map(i => i.value), backgroundColor: items.map(i => i.color),
        borderColor: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#000',
        borderWidth: 3, hoverOffset: 8 }] },
    options: { animation: false, responsive: true, maintainAspectRatio: false, cutout: '66%',
      plugins: {
        legend: { position: 'bottom', labels: { color: getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#666',
          font: { family: getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim() || 'Inter', size: 11 }, padding: 14, usePointStyle: true, pointStyle: 'circle' } },
        tooltip: { backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--card-solid').trim() || '#080808',
          borderColor: getComputedStyle(document.documentElement).getPropertyValue('--border-light').trim() || '#222',
          borderWidth: 1, padding: 12, cornerRadius: 8 }
      } }
  });
}

// ---------- KEYS ----------
function statusOf(l){
  if (l.is_banned) return ['Banlı','b-bad','fa-ban'];
  if (l.frozen) return ['Dondurulmuş','b-info','fa-snowflake'];
  if (l.expired) return ['Süresi Dolmuş','b-warn','fa-clock'];
  if (!l.is_active) return ['Pasif','b-dim','fa-circle-pause'];
  if (!l.devices || l.devices.length === 0) return ['Kullanılmamış','b-warn','fa-clock'];
  return ['Aktif','b-ok','fa-check'];
}
function daysLeft(l){
  if (typeof l.days_left === 'number') return l.days_left;
  return l.expires_at ? Math.ceil((new Date(l.expires_at.replace(' ','T')) - Date.now())/864e5) : null;
}
let lastFiltered = [];
function renderKeys(){
  const q = $('q').value.toLowerCase(), f = $('f').value;
  const items = DATA.filter(l=>{
    if (f==='banned' && !l.is_banned) return false;
    if (f==='frozen' && !l.frozen) return false;
    if (f==='expired' && !(l.expired && !l.is_banned && !l.frozen)) return false;
    if (f==='active' && (l.is_banned || l.frozen || l.expired || !l.is_active || l.devices.length===0)) return false;
    if (f==='unused' && (l.is_banned || l.frozen || l.expired || l.devices.length>0)) return false;
    if (q && !(l.key+' '+(l.hwid||'')+' '+(l.note||'')+' '+(l.owner_user||'')+' '+l.devices.join(' ')).toLowerCase().includes(q)) return false;
    return true;
  });
  const sortEl = $('sort');
  const sortVal = sortEl ? sortEl.value : '';
  if (sortVal==='key-desc' || sortVal==='key-asc'){
    items.sort((a,b)=> sortVal==='key-asc' ? a.key.localeCompare(b.key) : b.key.localeCompare(a.key));
  } else if (sortVal==='exp-asc' || sortVal==='exp-desc'){
    const dlKey = l=>{ const d=daysLeft(l); return d===null?Infinity:d; };
    items.sort((a,b)=>{ const da=dlKey(a), db=dlKey(b); return (da===db)?0:(da<db?-1:1); });
    if (sortVal==='exp-desc') items.reverse();
  }
  lastFiltered = items;
  $('keyCount').textContent = items.length + ' / ' + DATA.length;
  $('keyEmpty').style.display = items.length ? 'none' : 'block';
  const isReseller = ME && ME.role === 'reseller';
  $('keyTable').innerHTML = items.map(l=>{
    const [txt, cls, ic] = statusOf(l);
    const dl = daysLeft(l);
    const dlLabel = dl===null ? '<span class="badge b-dim">Süresiz</span>'
      : dl>0 ? `<span style="color:var(--muted)">${dl} gün${l.frozen?' <i class="fas fa-snowflake" style="color:var(--status-frozen)" title="Donuk — süre duruyor"></i>':''}</span>`
      : '<span style="color:var(--bad)">Doldu</span>';
    const ownerCell = isReseller ? '' : `<td class="hide-sm"><span class="badge b-dim"><i class="fas ${roleIcon(l.owner_user==='owner'?'owner':(USERS.find(u=>u.username===l.owner_user)||{}).role==='admin'?'admin':'reseller')}"></i>${esc(l.owner_user || 'owner')}</span></td>`;
    const actions = isReseller
      ? `<button class="btn sm" onclick="detail('${esc(l.key)}')" title="Detay"><i class="fas fa-eye"></i></button>
         <button class="btn sm" onclick="copyText('${esc(l.key)}','Key kopyalandı')" title="Kopyala"><i class="fas fa-copy"></i></button>`
      : `<button class="btn sm" onclick="detail('${esc(l.key)}')" title="Detay"><i class="fas fa-eye"></i></button>
         <button class="btn sm" onclick="actionsModal('${esc(l.key)}')" title="Diğer işlemler"><i class="fas fa-ellipsis-vertical"></i></button>
         ${PERMS.delete_key ? `<button class="btn sm bad key-delete-x" onclick="delKey('${esc(l.key)}')" title="Keyi sil" aria-label="Keyi sil"><i class="fas fa-xmark"></i></button>` : ''}`;
    return `<tr>
      <td>
        <span class="key-cell" onclick="copyText('${esc(l.key)}','Key kopyalandı')" title="Kopyala">${esc(l.key)}</span>
        ${l.note ? `<span class="key-note" title="${esc(l.note)}">${esc(l.note)}</span>` : ''}
      </td>
      <td><span class="badge ${cls}"><i class="fas ${ic}"></i>${txt}</span></td>
      <td><span class="badge b-dim"><i class="fas fa-mobile"></i>${l.devices.length}/${l.max_devices}</span></td>
      <td class="hide-sm">${dlLabel}</td>
      ${ownerCell}
      <td><div class="row-actions">${actions}</div></td>
    </tr>`;
  }).join('');
}

// ---------- CSV / KOPYALA ----------
function exportKeysCsv(){
  const q = v => '"' + String(v ?? '').replace(/"/g,'""') + '"';
  const yn = b => b ? 'Evet' : 'Hayır';
  const d = new Date();
  const p2 = n => String(n).padStart(2,'0');
  const stamp = d.getFullYear() + p2(d.getMonth()+1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
  const rows = [['Key','Durum','Aktif','Banlı','Dondurulmuş','Süresi Dolmuş','Cihaz Sayısı','Cihaz Limiti','Bitiş','Kalan Gün','Sahip','Not','Cihaz HWIDler']];
  DATA.forEach(l=>{
    const dl = daysLeft(l);
    rows.push([ q(l.key), q(statusOf(l)[0]), yn(l.is_active !== false), yn(!!l.is_banned), yn(!!l.frozen), yn(!!l.expired),
      l.devices.length, l.max_devices, q(l.expires_at || 'Süresiz'), dl===null ? 'Süresiz' : (dl<=0 ? 'Doldu' : dl),
      q(l.owner_user || 'owner'), q(l.note || ''), q((l.devices||[]).join(';')) ]);
  });
  const csv = '﻿' + rows.map(r=>r.join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}));
  const a = document.createElement('a');
  a.href = url; a.download = 'westlua-keys-' + stamp + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  toast('CSV indirildi');
}
function copyVisibleKeys(){
  const keys = lastFiltered.map(l=>l.key);
  if (!keys.length) { toast('Görünen key yok'); return; }
  copyText(keys.join('\n'), keys.length + ' key kopyalandı');
}

// Dashboard: ≤14 gün içinde dolacak keyler
function renderExpiring(){
  const box = $('expTable'); if (!box) return;
  const items = DATA.filter(l=>{
    if (l.is_banned || l.frozen || l.expired) return false;
    const dl = daysLeft(l);
    return typeof dl === 'number' && isFinite(dl) && dl >= 0 && dl <= 14;
  }).map((l,i)=>({l,i})).sort((a,b)=> (daysLeft(a.l)-daysLeft(b.l)) || (a.i-b.i)).map(s=>s.l).slice(0,6);
  box.innerHTML = items.map(l=>{
    const [txt, cls, ic] = statusOf(l);
    const dl = daysLeft(l);
    return `<tr>
      <td><span class="key-cell" onclick="copyText('${esc(l.key)}','Key kopyalandı')" title="Kopyala">${esc(l.key)}</span></td>
      <td><span class="badge ${cls}"><i class="fas ${ic}"></i>${txt}</span></td>
      <td><span style="color:${dl<=3?'var(--warn)':'var(--muted)'}">${dl} gün</span></td>
    </tr>`;
  }).join('');
  const empty = $('expEmpty');
  if (empty) empty.style.display = items.length ? 'none' : 'block';
}

async function act(action, body, msg){
  const r = await api(action, body);
  if (r.ok){ toast(msg); await load(); if (PERMS.view_logs) await loadLogs(); } else toast(r.err || 'İşlem başarısız');
  return r;
}
function onCustomKeyInput(){
  const custom = $('cCustom').value.trim();
  const qtyEl = $('cQty');
  if (custom) {
    qtyEl.value = 1; qtyEl.disabled = true;
    $('customHint').style.display = 'flex';
    const exists = DATA.some(l => l.key === custom);
    $('cCustom').style.borderColor = exists ? 'var(--bad)' : '';
  } else {
    qtyEl.disabled = false;
    $('customHint').style.display = 'none';
    $('cCustom').style.borderColor = '';
  }
}
async function createKeys(body){
  const custom = $('cCustom').value.trim();
  if (custom && DATA.some(l => l.key === custom)) return toast('Bu key zaten mevcut: ' + custom);
  const r = await api('create', body || {
    days:+$('cDays').value, max_devices:+$('cDev').value, qty: custom ? 1 : +$('cQty').value,
    custom_key: custom, note:$('cNote').value
  });
  if (r.ok){
    modal(`<h3><i class="fas fa-circle-check" style="color:var(--ok)"></i>Key Üretildi</h3>
      ${r.keys.map(k=>`<div class="mrow" style="cursor:pointer" onclick="copyText('${esc(k)}','Kopyalandı')"><span class="key-cell">${esc(k)}</span><i class="fas fa-copy" style="color:var(--muted)"></i></div>`).join('')}
      <div class="mfoot"><button class="btn pri" onclick="closeModal()">Tamam</button></div>`);
    if ($('cCustom')) { $('cCustom').value=''; $('cNote').value=''; onCustomKeyInput(); }
    await load();
  } else toast(r.err || 'Üretilemedi');
}
function quickCreate(){ createKeys({days:+$('qDays').value, max_devices:+$('qDev').value, qty:1}); }

function delKey(key){
  if (!PERMS.delete_key) return toast('Key silme yalnızca Owner yetkisinde');
  modal(`<h3><i class="fas fa-trash" style="color:var(--bad)"></i>Key Silinecek</h3>
    <p style="font-size:13px;color:var(--muted)"><code>${esc(key)}</code> kalıcı olarak silinecek.</p>
    <div class="mfoot"><button class="btn" onclick="closeModal()">Vazgeç</button>
    <button class="btn bad" onclick="act('delete',{key:'${esc(key)}'},'Key silindi').then(closeModal)">Evet, Sil</button></div>`);
}
function banModal(key){
  modal(`<h3><i class="fas fa-ban" style="color:var(--bad)"></i>Key Banla</h3>
    <p style="font-size:12px;color:var(--muted);margin-bottom:10px"><code>${esc(key)}</code> kalıcı olarak yasaklanır ve artık giriş yapamaz. <b>Süresi saymaya devam eder.</b></p>
    <input class="inp" id="brReason" placeholder="Sebep (opsiyonel)">
    <div class="mfoot"><button class="btn" onclick="closeModal()">Vazgeç</button>
    <button class="btn bad" onclick="act('ban',{key:'${esc(key)}',reason:$('brReason').value},'Key banlandı').then(closeModal)">Banla</button></div>`);
}
function freezeModal(key){
  modal(`<h3><i class="fas fa-snowflake" style="color:var(--info)"></i>Key Dondur</h3>
    <p style="font-size:12px;color:var(--muted);margin-bottom:10px"><code>${esc(key)}</code> geçici olarak durdurulur ve giriş yapamaz. <b>Kalan süresi korunur.</b></p>
    <input class="inp" id="fr" placeholder="Sebep (opsiyonel)">
    <div class="mfoot"><button class="btn" onclick="closeModal()">Vazgeç</button>
    <button class="btn warnb" onclick="act('freeze',{key:'${esc(key)}',reason:$('fr').value},'Key donduruldu').then(closeModal)">Dondur</button></div>`);
}
function extendModal(key){
  modal(`<h3><i class="fas fa-calendar-plus" style="color:var(--warn)"></i>Süre Uzat</h3>
    <p style="font-size:12px;color:var(--muted);margin-bottom:10px"><code>${esc(key)}</code> — kaç gün eklensin?</p>
    <input class="inp" type="number" id="ex" value="30" min="1">
    <div class="mfoot"><button class="btn" onclick="closeModal()">Vazgeç</button>
    <button class="btn pri" onclick="act('extend',{key:'${esc(key)}',days:+$('ex').value},'Süre uzatıldı').then(closeModal)">Uzat</button></div>`);
}
function detail(key){
  setAiContext(key);
  const l = DATA.find(x=>x.key===key); if(!l) return;
  const dl = daysLeft(l);
  modal(`<h3><i class="fas fa-eye" style="color:var(--info)"></i>Key Detayı</h3>
    <div class="mrow"><span style="color:var(--muted)">Key</span><span class="key-cell">${esc(l.key)}</span></div>
    ${(!ME || ME.role !== 'reseller') ? `<div class="mrow"><span style="color:var(--muted)">Sahip</span><span>${esc(l.owner_user || 'owner')} <small style="color:var(--muted)">(${esc(l.created_by || '—')} üretti)</small></span></div>` : ''}
    <div class="mrow"><span style="color:var(--muted)">Oluşturulma</span><span>${esc(l.created_at||'—')}</span></div>
    <div class="mrow"><span style="color:var(--muted)">Bitiş</span><span>${esc(l.expires_at||'Süresiz')}</span></div>
    <div class="mrow"><span style="color:var(--muted)">Kalan Süre</span><span>${dl===null?'Süresiz':(dl>0?dl+' gün':'Doldu')}${l.frozen?' <span style="color:var(--status-frozen)">(donuk — duruyor)</span>':''}</span></div>
    <div class="mrow"><span style="color:var(--muted)">Son Kullanım</span><span>${esc(l.last_used||'Hiç')}</span></div>
    <div class="mrow"><span style="color:var(--muted)">Kullanım</span><span>${l.usage_count||0}</span></div>
    <div class="mrow"><span style="color:var(--muted)">Cihaz Limiti</span><span>${l.max_devices}</span></div>
    ${l.is_banned?`<div class="mrow"><span style="color:var(--status-banned)">Ban Sebebi</span><span>${esc(l.banned_reason||'—')} (${esc(l.banned_at||'')})</span></div>`:''}
    ${l.frozen?`<div class="mrow"><span style="color:var(--status-frozen)">Dondurma Sebebi</span><span>${esc(l.frozen_reason||'—')} (${esc(l.frozen_at||'')})</span></div>`:''}
    ${l.note?`<div class="mrow"><span style="color:var(--muted)">Not</span><span>${esc(l.note)}</span></div>`:''}
    <div class="mfoot"><button class="btn" onclick="closeModal()">Kapat</button>
    ${PERMS.ban_key || PERMS.extend_key ? `<button class="btn pri" onclick="actionsModal('${esc(l.key)}')"><i class="fas fa-ellipsis-vertical"></i> İşlemler</button>` : ''}</div>`);
}
function actionsModal(key){
  setAiContext(key);
  const l = DATA.find(x=>x.key===key); if(!l) return;
  let btns = '';
  if (PERMS.ban_key) btns += l.is_banned
    ? `<button class="asheet-btn ok" onclick="act('unban',{key:'${esc(key)}'},'Ban kaldırıldı').then(closeModal)"><i class="fas fa-play"></i> Banı Kaldır</button>`
    : `<button class="asheet-btn bad" onclick="closeModal();banModal('${esc(key)}')"><i class="fas fa-ban"></i> Banla</button>`;
  if (PERMS.freeze_key) btns += l.frozen
    ? `<button class="asheet-btn ok" onclick="act('unfreeze',{key:'${esc(key)}'},'Dondurma kaldırıldı, kalan süre korundu').then(closeModal)"><i class="fas fa-play"></i> Dondurmayı Kaldır</button>`
    : `<button class="asheet-btn warnb" onclick="closeModal();freezeModal('${esc(key)}')"><i class="fas fa-snowflake"></i> Dondur</button>`;
  if (PERMS.extend_key) btns += `<button class="asheet-btn" onclick="closeModal();extendModal('${esc(key)}')"><i class="fas fa-calendar-plus"></i> Süre Uzat</button>`;
  if (PERMS.reset_hwid || PERMS.edit_devices) btns += `<button class="asheet-btn" onclick="closeModal();devicesModal('${esc(key)}')"><i class="fas fa-fingerprint"></i> HWID Yönetimi</button>`;
  btns += `<button class="asheet-btn" onclick="closeModal();detail('${esc(key)}')"><i class="fas fa-eye"></i> Detayları Gör</button>`;
  btns += `<button class="asheet-btn" onclick="copyText('${esc(key)}','Key kopyalandı')"><i class="fas fa-copy"></i> Keyi Kopyala</button>`;
  if (PERMS.delete_key) btns += `<button class="asheet-btn bad" onclick="closeModal();delKey('${esc(key)}')"><i class="fas fa-trash"></i> Sil</button>`;
  else btns += `<p style="font-size:11px;color:var(--muted);padding:4px 2px"><i class="fas fa-info-circle"></i> Key silme yalnızca Owner'da.</p>`;
  modal(`<h3><i class="fas fa-ellipsis-vertical"></i>İşlemler</h3>
    <p style="font-size:12px;color:var(--muted);margin-bottom:14px"><span class="key-cell">${esc(l.key)}</span></p>
    ${btns}
    <div class="mfoot"><button class="btn" onclick="closeModal()">Kapat</button></div>`);
}
function devicesModal(key){
  const l = DATA.find(x=>x.key===key); if(!l) return;
  const hist = l.device_history||[];
  modal(`<h3><i class="fas fa-fingerprint" style="color:var(--info)"></i>Cihazlar (${l.devices.length}/${l.max_devices})</h3>
    ${hist.length ? hist.map(d=>`<div class="mrow"><div><code>${esc(d.hwid)}</code><div style="font-size:10px;color:var(--muted);margin-top:3px">${esc(d.added_at||'')}</div></div>
      <button class="btn sm bad" onclick="act('remove_device',{key:'${esc(key)}',hwid:'${esc(d.hwid)}'},'Cihaz kaldırıldı').then(closeModal)"><i class="fas fa-xmark"></i></button></div>`).join('')
      : '<p style="font-size:12px;color:var(--muted);padding:12px 0">Henüz cihaz bağlanmamış.</p>'}
    <div class="mfoot"><button class="btn" onclick="closeModal()">Kapat</button>
    <button class="btn pri" onclick="if(confirm('Tüm HWIDler sıfırlanacak?'))act('reset',{key:'${esc(key)}'},'HWID sıfırlandı').then(closeModal)"><i class="fas fa-rotate"></i> Tümünü Sıfırla</button></div>`);
}
function modal(h){ $('mbox').innerHTML=h; $('mb').classList.add('on'); }
function closeModal(){ $('mb').classList.remove('on'); }

// ---------- LOGS ----------
const LOG_TYPES = {
  admin_login:['b-ok','fa-user-shield','Giriş'], admin_logout:['b-dim','fa-sign-out','Çıkış'],
  key_generated:['b-info','fa-key','Key Üretildi'], key_deleted:['b-dim','fa-trash','Key Silindi'],
  key_banned:['b-bad','fa-ban','Key Banlandı'], key_unbanned:['b-ok','fa-play','Ban Kaldırıldı'],
  key_frozen:['b-info','fa-snowflake','Key Donduruldu'], key_unfrozen:['b-ok','fa-play','Dondurma Kaldırıldı'],
  key_extended:['b-info','fa-calendar-plus','Süre Uzatıldı'], hwid_reset:['b-warn','fa-fingerprint','HWID Reset'],
  api_denied:['b-bad','fa-xmark','API Reddedildi'], kill_switch:['b-bad','fa-power-off','Kill Switch'],
  password_changed:['b-warn','fa-lock','Şifre Değişti'],
  feedback_received:['b-info','fa-paper-plane','Feedback'], feedback_updated:['b-info','fa-paper-plane','Feedback Ayar'],
  user_created:['b-ok','fa-user-plus','Kullanıcı'], user_updated:['b-info','fa-user-gear','Kullanıcı Güncellendi'],
  user_password_reset:['b-warn','fa-key','Şifre Sıfırlandı'], user_deleted:['b-bad','fa-user-minus','Kullanıcı Silindi'],
  hwid_setting:['b-warn','fa-fingerprint','HWID Ayarı'], api_key_rotated:['b-bad','fa-shield-halved','API Anahtarı']
};
function logRow(lg){
  const t = LOG_TYPES[lg.type]||['b-dim','fa-circle','Diğer'];
  return `<tr><td style="white-space:nowrap;color:var(--muted)">${esc(lg.time)}</td>
    <td><span class="badge ${t[0]}"><i class="fas ${t[1]}"></i>${t[2]}</span></td>
    <td style="color:var(--muted)">${esc(lg.details||'—')}</td><td class="hide-sm"><code>${esc(lg.ip||'—')}</code></td></tr>`;
}
function renderDashLogs(){
  const el = $('dashLogs'); if (!el) return;
  el.innerHTML = LOGS.slice(0,8).map(logRow).join('') || '<tr><td colspan="4"><div class="empty"><i class="fas fa-inbox"></i>Henüz aktivite yok</div></td></tr>';
}
function renderLogTable(){
  const qEl = $('logQ'); const tEl = $('logType');
  if (!$('logTable')) return;
  const q = (qEl && qEl.value ? qEl.value : '').toLowerCase();
  const typ = tEl ? tEl.value : '';
  const items = LOGS.filter(lg=>{
    if (typ && lg.type !== typ) return false;
    if (q){
      const t = LOG_TYPES[lg.type];
      const hay = (lg.time + ' ' + (t ? t[2] : (lg.type||'')) + ' ' + (lg.details||'') + ' ' + (lg.ip||'')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  $('logTable').innerHTML = items.map(logRow).join('');
  $('logEmpty').style.display = items.length ? 'none' : 'block';
}

// ---------- KULLANICILAR (Ekip & Bayiler) ----------
async function loadUsers(){
  if (!PERMS.view_users) return;
  const r = await api('users_list');
  if (r.ok) { USERS = r.users || []; renderUsers(); }
}
function renderUsers(){
  const canManage = ME && ME.role === 'owner';
  if ($('userCount')) $('userCount').textContent = USERS.length + ' hesap';
  if ($('usersEmpty')) $('usersEmpty').style.display = USERS.length ? 'none' : 'block';
  if ($('userCreateCard')) $('userCreateCard').style.display = canManage ? '' : 'none';
  if ($('usersManageHint')) $('usersManageHint').innerHTML = canManage
    ? '<i class="fas fa-circle-info"></i> Hesapları buradan oluşturur, yetki/kota değiştirir, pasifleştirir ve silebilirsin. Owner hesabı sabittir.'
    : '<i class="fas fa-lock"></i> Yalnızca görüntüleme yetkisi var — yönetim yalnızca Owner tarafından yapılır.';
  $('usersTable').innerHTML = USERS.map(u=>{
    const roleBadge = `<span class="role-badge role-${u.role}"><i class="fas ${roleIcon(u.role)}"></i> ${roleLabel(u.role)}</span>`;
    const status = u.active ? '<span class="badge b-ok"><i class="fas fa-check"></i>Aktif</span>' : '<span class="badge b-bad"><i class="fas fa-ban"></i>Pasif</span>';
    let actions;
    if (u.locked || u.id === 'owner') actions = '<span style="color:var(--muted);font-size:12px"><i class="fas fa-lock"></i> Sabit hesap</span>';
    else if (!canManage) actions = '<span style="color:var(--muted);font-size:12px">Salt görüntüleme</span>';
    else actions = `<div class="row-actions">
        <button class="btn sm" onclick="editUserModal('${esc(u.id)}')" title="Düzenle"><i class="fas fa-pen"></i></button>
        <button class="btn sm" onclick="resetUserPwModal('${esc(u.id)}','${esc(u.username)}')" title="Şifre sıfırla"><i class="fas fa-key"></i></button>
        <button class="btn sm bad" onclick="deleteUserModal('${esc(u.id)}','${esc(u.username)}')" title="Sil"><i class="fas fa-trash"></i></button>
      </div>`;
    return `<tr>
      <td><b>${esc(u.display_name || u.username)}</b><span class="key-note">@${esc(u.username)}</span>${u.note ? `<span class="key-note">${esc(u.note)}</span>` : ''}</td>
      <td>${roleBadge}</td>
      <td class="hide-sm">${u.keys_created ?? 0}</td>
      <td class="hide-sm">${(u.key_quota||0) > 0 ? u.key_quota : '∞'}</td>
      <td class="hide-sm" style="color:var(--muted)">${esc(u.last_login_at || '—')}</td>
      <td>${status}</td>
      <td>${actions}</td>
    </tr>`;
  }).join('');
}
async function createUserAccount(){
  const body = {
    username: $('uName').value.trim(), display_name: $('uDisplay').value.trim(),
    role: $('uRole').value, password: $('uPass').value,
    key_quota: +$('uQuota').value || 0, note: $('uNote').value.trim()
  };
  const r = await api('users_create', body);
  if (r.ok) {
    toast('Kullanıcı oluşturuldu: ' + body.username);
    $('uName').value = $('uDisplay').value = $('uPass').value = $('uNote').value = '';
    $('uQuota').value = 0;
    await loadUsers(); await load();
  } else toast(r.err || 'Oluşturulamadı');
}
function editUserModal(id){
  const u = USERS.find(x=>x.id===id); if (!u) return;
  modal(`<h3><i class="fas fa-user-gear" style="color:var(--info)"></i>Kullanıcıyı Düzenle</h3>
    <p style="font-size:12px;color:var(--muted);margin-bottom:10px">@${esc(u.username)} hesabını düzenliyorsun.</p>
    <div class="fgrid" style="grid-template-columns:1fr 1fr">
      <label><span>Görünen ad</span><input class="inp" id="euDisplay" value="${esc(u.display_name||'')}"></label>
      <label><span>Rol</span><select class="inp" id="euRole">
        <option value="reseller" ${u.role==='reseller'?'selected':''}>Bayi</option>
        <option value="admin" ${u.role==='admin'?'selected':''}>Admin</option></select></label>
      <label><span>Key kotası (0=∞)</span><input class="inp" type="number" id="euQuota" value="${u.key_quota||0}" min="0"></label>
      <label><span>Not</span><input class="inp" id="euNote" value="${esc(u.note||'')}"></label>
    </div>
    <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:10px 0"><input type="checkbox" id="euActive" ${u.active?'checked':''}> Hesap aktif</label>
    <div class="mfoot"><button class="btn" onclick="closeModal()">Vazgeç</button>
    <button class="btn pri" onclick="saveUserEdit('${esc(id)}')">Kaydet</button></div>`);
}
async function saveUserEdit(id){
  const r = await api('users_update', {id, display_name:$('euDisplay').value, role:$('euRole').value,
    key_quota:+$('euQuota').value||0, note:$('euNote').value, active:$('euActive').checked});
  if (r.ok) { toast('Kullanıcı güncellendi'); closeModal(); await loadUsers(); } else toast(r.err||'Başarısız');
}
function resetUserPwModal(id, username){
  modal(`<h3><i class="fas fa-key" style="color:var(--warn)"></i>Şifre Sıfırla</h3>
    <p style="font-size:12px;color:var(--muted);margin-bottom:10px">@${esc(username)} için yeni geçici şifre belirle (min. 8 karakter).</p>
    <input class="inp" type="password" id="nuPw" placeholder="Yeni şifre">
    <div class="mfoot"><button class="btn" onclick="closeModal()">Vazgeç</button>
    <button class="btn pri" onclick="saveUserPw('${esc(id)}')">Şifreyi Sıfırla</button></div>`);
}
async function saveUserPw(id){
  const r = await api('users_password', {id, password:$('nuPw').value});
  if (r.ok) { toast('Şifre sıfırlandı'); closeModal(); } else toast(r.err||'Başarısız');
}
function deleteUserModal(id, username){
  modal(`<h3><i class="fas fa-user-minus" style="color:var(--bad)"></i>Kullanıcıyı Sil</h3>
    <p style="font-size:13px;color:var(--muted)">@${esc(username)} hesabı silinecek ve giriş yapamayacak. Ürettiği keyler Owner/Admin görünümünde kalır.</p>
    <div class="mfoot"><button class="btn" onclick="closeModal()">Vazgeç</button>
    <button class="btn bad" onclick="api('users_delete',{id:'${esc(id)}'}).then(r=>{ if(r.ok){toast('Kullanıcı silindi'); closeModal(); loadUsers(); load();} else toast(r.err||'Silinemedi'); })">Evet, Sil</button></div>`);
}

// ---------- SETTINGS ----------
async function setKill(on){
  const r = await api('set_kill', {enabled:on});
  if (r.ok){ toast(on?'Kill switch AÇILDI':'Kill switch kapatıldı'); await load(); }
  else { toast(r.err||'Başarısız'); if ($('tglKill')) $('tglKill').checked = !on; }
}
async function setHwidLock(on){
  const r = await api('set_hwidlock', {enabled:on});
  if (r.ok){ toast('HWID kilidi '+(on?'açıldı':'kapatıldı')); await load(); }
  else { toast(r.err||'Başarısız'); if ($('tglHwid')) $('tglHwid').checked = !on; }
}
async function changePw(){
  if ($('pwNew').value !== $('pwNew2').value) return toast('Yeni şifreler eşleşmiyor');
  const r = await api('change_pw', {current:$('pwCur').value, new:$('pwNew').value});
  if (r.ok){ toast('Şifre değiştirildi'); $('pwCur').value=$('pwNew').value=$('pwNew2').value=''; }
  else toast(r.err||'Başarısız');
}
async function saveFeedback(){
  const r = await api('set_feedback', {
    bot_token: $('fbToken').value, chat_id: $('fbChat').value,
    brand: $('fbBrand').value,     maker: $('fbMaker').value,
    token: $('fbKey').value
  });
  if (r.ok){ toast('Feedback ayarları kaydedildi'); await load(); }
  else toast(r.err || 'Başarısız');
}
async function rotateApiKey(){
  modal(`<h3><i class="fas fa-shield-halved" style="color:var(--bad)"></i>Dış API Anahtarı Yenilenecek</h3>
    <p style="font-size:13px;color:var(--muted)">Eski anahtar anında geçersiz olur. Dış araçlarındaki <code>api_key</code> değerini yenisiyle değiştirmelisin. <b>check_license</b> (Lua oyuncu girişi) etkilenmez.</p>
    <div class="mfoot"><button class="btn" onclick="closeModal()">Vazgeç</button>
    <button class="btn bad" id="btnRotate" onclick="doRotateApiKey()">Evet, Yeni Anahtar Üret</button></div>`);
}
async function doRotateApiKey(){
  const r = await api('api_key_rotate', {});
  if (!r.ok || !r.api_key) return toast(r.err || 'Anahtar üretilemedi');
  modal(`<h3><i class="fas fa-key" style="color:var(--ok)"></i>Yeni Dış API Anahtarı</h3>
    <p style="font-size:12px;color:var(--warn);margin-bottom:10px">Dikkat: Bu anahtar yalnızca şimdi gösterilir, bir daha gösterilmez. Hemen güvenli bir yere kaydet.</p>
    <div class="mrow" style="cursor:pointer" onclick="copyText('${esc(r.api_key)}','API anahtarı kopyalandı')"><code style="word-break:break-all;font-size:12px">${esc(r.api_key)}</code><i class="fas fa-copy" style="color:var(--muted)"></i></div>
    <div class="mfoot"><button class="btn" onclick="copyText('${esc(r.api_key)}','API anahtarı kopyalandı')">Kopyala</button>
    <button class="btn pri" onclick="closeModal()">Tamam</button></div>`);
  await load();
}

// ============================================================
// MNXAI — sohbet widgetı
// ============================================================
let aiOpen = false, aiGreeted = false, aiPendingToken = null, aiContextKey = null, aiLastText = '';
const AI_GREETING = "Selam, ben MNXAI. Doğal cümleyle komut ver:\n• “30 günlük 5 key oluştur”\n• “bana 7 günlük key yap”\n• “KEY … süresini 1 ay uzat”\n• Key Yönetimi'nden bir key seçip Detay'a tıklarsan, “bunu dondur / sıfırla / sil” demen yeterli olur.";
function setAiContext(key){
  aiContextKey = key || null;
  renderAiContext();
  if (aiOpen) renderAiChips();
}
function aiHideChips(){ const c = $('aiChips'); if (c) c.classList.add('gone'); }
function aiShowChips(){ const c = $('aiChips'); if (c) c.classList.remove('gone'); renderAiChips(); }
async function clearAiChat(){
  try { await api('ai_clear', {}); } catch(e){}
  aiPendingToken = null;
  clearAiContext();
  const box = $('aiMsgs'); if (box) box.innerHTML = '';
  aiGreeted = true;
  aiShowChips();
  aiMsg('ai', AI_GREETING);
  toast('Sohbet ve bağlam temizlendi');
}
function useSuggestedKey(key){
  setAiContext(key);
  sendAi(aiLastText || 'bunu sorgula');
}
function aiInputSync(){
  const inp = $('aiInput'), btn = $('aiSend');
  if (!inp) return;
  inp.style.height = 'auto';
  inp.style.height = Math.min(inp.scrollHeight, 96) + 'px';
  if (btn) btn.disabled = !inp.value.trim();
}
function clearAiContext(){ aiContextKey = null; renderAiContext(); }
function renderAiContext(){
  const el = $('aiContext'); if (!el) return;
  if (aiContextKey) {
    el.style.display = 'flex';
    el.innerHTML = `<span><i class="fas fa-crosshairs"></i> Bağlam key: <code>${esc(aiContextKey)}</code></span><button type="button" onclick="clearAiContext()" title="Bağlamı temizle"><i class="fas fa-xmark"></i></button>`;
  } else { el.style.display = 'none'; el.innerHTML = ''; }
}
function toggleAi(force){
  aiOpen = (typeof force === 'boolean') ? force : !aiOpen;
  const p = $('aiPanel'); if (!p) return;
  p.classList.toggle('open', aiOpen);
  document.body.classList.toggle('ai-open', aiOpen);
  p.setAttribute('aria-hidden', aiOpen ? 'false' : 'true');
  if (aiOpen) {
    if (!aiGreeted) {
      aiGreeted = true;
      aiMsg('ai', AI_GREETING);
      renderAiChips(); renderAiContext();
    }
    aiInputSync();
    setTimeout(()=>{ const i=$('aiInput'); if (i) i.focus(); }, 80);
  }
}
function renderAiChips(){
  const box = $('aiChips'); if (!box) return;
  const role = ME ? ME.role : 'reseller';
  let chips = [];
  if (aiContextKey) {
    chips.push('bunu sorgula');
    if (role !== 'reseller') chips.push('süresini 30 gün uzat', 'cihazını sıfırla', 'bunu dondur');
  }
  chips.push('Toplam kaç keyim var?', '30 günlük 1 key oluştur', 'bugünün özeti', 'MNXAI, ne yapabilirsin?');
  if (role !== 'reseller') chips.push('Bitmek üzere olan keyleri listele');
  if (role === 'owner') chips.push('Kill switch durumu nasıl?');
  box.innerHTML = chips.map(c=>`<button class="ai-chip" onclick="sendAi(${JSON.stringify(c)})">${esc(c)}</button>`).join('');
}
function aiMsg(who, text){
  const box = $('aiMsgs'); if (!box) return null;
  const isUser = who === 'user';
  let time = '';
  try { time = new Date().toLocaleTimeString('tr-TR', {hour:'2-digit', minute:'2-digit'}); } catch(e){}
  const row = document.createElement('div');
  row.className = 'ai-msg-row ' + (isUser ? 'from-user' : 'from-ai');
  const bubbleHtml = esc(text).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\n/g, '<br>')
    + (time ? `<span class="ai-time">${esc(time)}</span>` : '');
  row.innerHTML = isUser
    ? `<div class="ai-msg ${who}">${bubbleHtml}</div>`
    : `<span class="ai-msg-avatar"><i class="fas fa-robot"></i></span><div class="ai-msg ${who}">${bubbleHtml}</div>`;
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
  return row;
}
function aiTyping(on){
  let t = $('aiTyping');
  if (on && !t) {
    t = document.createElement('div');
    t.id = 'aiTyping'; t.className = 'ai-msg ai typing';
    t.innerHTML = '<span></span><span></span><span></span>';
    $('aiMsgs').appendChild(t);
    $('aiMsgs').scrollTop = $('aiMsgs').scrollHeight;
  } else if (!on && t) t.remove();
}
async function sendAi(preset){
  const inp = $('aiInput');
  const text = (preset !== undefined ? preset : inp.value).trim();
  if (!text) return;
  aiLastText = text;
  aiHideChips();
  if (inp && preset === undefined) { inp.value = ''; aiInputSync(); }
  aiMsg('user', text);
  // Bekleyen yıkıcı işlem onayı sohbet içinden de verilebilir
  const normTxt = text.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').trim();
  if (aiPendingToken && ['evet', 'onayla', 'onayliyorum', 'tamam onayla', 'onay'].includes(normTxt)) {
    confirmAi();
    return;
  }
  aiTyping(true);
  let r;
  try { r = await api('ai_command', {text, context_key: aiContextKey || ''}); }
  catch(e) { aiTyping(false); aiMsg('ai', 'MNXAI bağlantı hatası: ' + (e.message || 'Bilinmeyen hata')); return; }
  aiTyping(false);
  renderAiResult(r);
}
async function confirmAi(){
  if (!aiPendingToken) return;
  aiHideChips();
  const token = aiPendingToken; aiPendingToken = null;
  aiTyping(true);
  let r;
  try { r = await api('ai_command', {text:'', confirm_token: token, context_key: aiContextKey || ''}); }
  catch(e) { aiTyping(false); aiMsg('ai', 'MNXAI onay hatası: ' + (e.message || 'Bilinmeyen hata')); return; }
  aiTyping(false);
  renderAiResult(r);
}
function cancelAi(){
  aiPendingToken = null;
  aiMsg('ai', 'Vazgeçildi. Başka bir şey yapabilir miyim?');
}
/** MNXAI yanıtını yazıyor efektiyle (tane tane) akıtır; bitince biçimlenmiş hâle döner. */
function typeAiReply(text, isErr){
  return new Promise(resolve=>{
    const box = $('aiMsgs');
    if (!box) { resolve(); return; }
    let time = '';
    try { time = new Date().toLocaleTimeString('tr-TR', {hour:'2-digit', minute:'2-digit'}); } catch(e){}
    const row = document.createElement('div');
    row.className = 'ai-msg-row from-ai';
    row.innerHTML = `<span class="ai-msg-avatar"><i class="fas fa-robot"></i></span><div class="ai-msg ai${isErr ? ' err' : ''}"><span class="ai-type-text"></span><span class="ai-caret"></span></div>`;
    box.appendChild(row);
    const span = row.querySelector('.ai-type-text');
    const bubble = row.querySelector('.ai-msg');
    let i = 0;
    const total = text.length;
    const chunk = Math.max(1, Math.ceil(total / 70));
    const nearBottom = ()=> (box.scrollHeight - box.scrollTop - box.clientHeight < 180);
    const t = setInterval(()=>{
      i += chunk;
      span.textContent = text.slice(0, i);
      if (nearBottom()) box.scrollTop = box.scrollHeight;
      if (i >= total) {
        clearInterval(t);
        bubble.innerHTML = esc(text).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\n/g, '<br>')
          + (time ? `<span class="ai-time">${esc(time)}</span>` : '');
        if (nearBottom()) box.scrollTop = box.scrollHeight;
        resolve();
      }
    }, 14);
  });
}
async function renderAiResult(r){
  await typeAiReply(r.reply || 'Bir yanıt veremedim.', r.ok === false);
  if (r.data && r.data.key) setAiContext(r.data.key);
  if (r.ok && r.action === 'delete') clearAiContext();
  if (r.requires_confirm && r.confirm_token) {
    aiPendingToken = r.confirm_token;
    const box = $('aiMsgs');
    const row = document.createElement('div');
    row.className = 'ai-confirm-row';
    row.innerHTML = `<button class="btn bad sm" onclick="confirmAi()"><i class="fas fa-check"></i> ${esc(r.confirm_label || 'Onayla')}</button>
                     <button class="btn sm" onclick="cancelAi()">Vazgeç</button>`;
    box.appendChild(row);
    box.scrollTop = box.scrollHeight;
  }
  if (r.data && r.data.keys && r.data.keys.length) {
    const box = $('aiMsgs');
    const wrap = document.createElement('div');
    wrap.className = 'ai-keys';
    wrap.innerHTML = r.data.keys.map(k=>
      `<button class="ai-key-chip" onclick="copyText('${esc(k)}','Key kopyalandı')" title="Kopyala"><code>${esc(k)}</code><i class="fas fa-copy"></i></button>`).join('');
    box.appendChild(wrap);
    if (r.data.keys.length > 1) {
      const allBtn = document.createElement('button');
      allBtn.className = 'ai-copy-all';
      allBtn.innerHTML = '<i class="fas fa-copy"></i> Tümünü kopyala';
      const allKeys = r.data.keys.slice();
      allBtn.addEventListener('click', ()=>copyText(allKeys.join('\n'), allKeys.length + ' key kopyalandı'));
      box.appendChild(allBtn);
    }
    requestAnimationFrame(()=>{ box.scrollTop = box.scrollHeight; });
  }
  if (r.data && r.data.suggest_key) {
    const box = $('aiMsgs');
    const row = document.createElement('div');
    row.className = 'ai-confirm-row';
    const b = document.createElement('button');
    b.className = 'btn sm';
    b.innerHTML = '<i class="fas fa-check"></i> Bunu kullan: ' + esc(r.data.suggest_key);
    const sk = r.data.suggest_key;
    b.addEventListener('click', ()=>useSuggestedKey(sk));
    row.appendChild(b);
    box.appendChild(row);
    box.scrollTop = box.scrollHeight;
  }
  // Durumu etkileyen başarılı işlemlerde paneli tazele
  const mutating = ['create','delete','ban','unban','freeze','unfreeze','extend','reset','set_devices','toggle','kill_switch'];
  if (r.ok && mutating.includes(r.action)) {
    load().catch(()=>{});
    if (PERMS.view_logs) loadLogs().catch(()=>{});
  }
}

// ============================================================
// Easter egg'ler — MENEX KEY'ya özgü küçük sürprizler
// ============================================================
// 1) Logodaki "MENEX KEY" yazısına art arda 5 tık
let brandClicks = 0, brandTimer = null;
document.addEventListener('click', e=>{
  const b = e.target.closest && e.target.closest('#brandLogo');
  if (!b) return;
  brandClicks++;
  clearTimeout(brandTimer);
  brandTimer = setTimeout(()=>{ brandClicks = 0; }, 1800);
  if (brandClicks >= 5) {
    brandClicks = 0;
    toast('MENEX KEY: 5 tıklama algılandı. MNXAI burada.');
  }
});
// 2) Konami kodu: ↑ ↑ ↓ ↓ ← → ← → B A
(function(){
  const seq = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','b','a'];
  let i = 0;
  document.addEventListener('keydown', e=>{
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    i = (k === seq[i]) ? i + 1 : (k === seq[0] ? 1 : 0);
    if (i === seq.length) {
      i = 0;
      toast('MENEX KEY: Konami kodu çalıştı.');
    }
  });
})();
// Konsola gizli selam
try { console.log('MENEX KEY Panel — MNXAI hazır. Komut için sağ alttaki MNXAI düğmesini kullan.'); } catch(e){}

// ---------- INTRO (el yazısı karşılama) ----------
function hideIntro(){
  const el = $('wlIntro'); if (!el || el.classList.contains('done')) return;
  el.classList.add('done');
  document.body.classList.add('intro-done');
  setTimeout(()=>{ el.style.display = 'none'; }, 650);
}
const wlIntroEl = $('wlIntro');
if (wlIntroEl) {
  wlIntroEl.addEventListener('click', hideIntro);
  setTimeout(hideIntro, 3950);
}

// ---------- INIT ----------
$('mb').addEventListener('click', e=>{ if(e.target.id==='mb') closeModal(); });
if ($('pw')) $('pw').addEventListener('keydown', e=>{ if(e.key==='Enter') login(); });
if ($('uname')) $('uname').addEventListener('keydown', e=>{ if(e.key==='Enter') login(); });
if ($('aiInput')) {
  $('aiInput').addEventListener('keydown', e=>{
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAi(); }
  });
  $('aiInput').addEventListener('input', aiInputSync);
}
document.addEventListener('keydown', e=>{
  if (e.key === 'Escape') {
    if (aiOpen) toggleAi(false);
    if ($('mb') && $('mb').classList.contains('on')) closeModal();
  }
});

(function initTheme(){
  let saved = 'black';   // varsayılan tema: Siyah
  try { saved = localStorage.getItem(THEME_KEY) || localStorage.getItem('vc_panel_theme') || 'black'; } catch(e){}
  if (!PANEL_THEMES[saved]) saved = 'black';
  document.documentElement.setAttribute('data-theme', saved);
  renderThemeDots();
})();

function restoreLastView(){
  try {
    const saved = sessionStorage.getItem('wl_last_view') || sessionStorage.getItem('vc_last_view');
    if (saved && ['dashboard','keys','logs','settings','users'].includes(saved) && can(saved)) go(saved);
  } catch(e){}
}
async function bootApp(){
  // Oturum yoksa asla sahte Owner oluşturma; gerçek giriş ekranını göster.
  CSRF = '';
  ME = null;
  PERMS = {};
  showLogin();
  try {
    const r = await api('check_session');
    if (!r || !r.ok || !r.user) {
      showLogin();
      return;
    }
    CSRF = r.csrf || '';
    ME = r.user;
    PERMS = r.permissions || {};
    showApp();
    applyRoleUI();
    await load();
    await loadLogs();
    if (PERMS.view_users) loadUsers().catch(e => console.warn('Kullanıcılar yüklenemedi:', e));
    restoreLastView();
  } catch (e) {
    console.info('Aktif MENEX oturumu bulunamadı:', e.message);
    showLogin();
  }
}

bootApp();

try {
  setInterval(()=>{
    if (document.hidden || aiOpen || !document.getElementById('v-dashboard').classList.contains('on')) return;
    load().catch(()=>{});
    if (PERMS.view_logs) loadLogs().catch(()=>{});
  }, 60000);
} catch(e){}
