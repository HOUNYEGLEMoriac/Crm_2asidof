import { api } from './api.js';
import { esc, formatDateTime } from './utils.js';

export function initNotifications() {
  const btn = document.getElementById('apBell');
  const panel = document.getElementById('apNotif');
  const badge = document.getElementById('apBellCount');
  if (!btn || !panel || !badge) return;
  let items = [];
  let unread = 0;

  function paint() {
    badge.hidden = unread === 0;
    badge.textContent = unread > 9 ? '9+' : String(unread);
    btn.setAttribute('aria-label', unread ? 'Notifications (' + unread + ' non lues)' : 'Notifications');
    const list = items.length
      ? items.map((n) =>
          '<button type="button" class="nt-item' + (n.is_read ? '' : ' is-new') + '" data-nid="' + n.id + '" data-pid="' + (n.prospect_id || '') + '" data-link="' + esc(n.link || '') + '">' +
          '<span class="nt-msg">' + esc(n.message) + '</span>' +
          '<small>' + esc(formatDateTime(n.created_at)) + '</small></button>'
        ).join('')
      : '<p class="nt-empty">Aucune notification pour le moment.</p>';
    panel.innerHTML =
      '<div class="nt-head"><strong>Notifications</strong>' +
      (unread ? '<button type="button" class="nt-all" data-all>Tout marquer comme lu</button>' : '') +
      '</div><div class="nt-list">' + list + '</div>';
  }

  async function load() {
    try {
      const r = await api.notifications.list();
      items = r.items || [];
      unread = r.unread || 0;
      paint();
    } catch (e) { /* silencieux : la cloche reste telle quelle */ }
  }

  function close() {
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  }

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = panel.hidden;
    panel.hidden = !willOpen;
    btn.setAttribute('aria-expanded', String(willOpen));
    if (willOpen) load();
  });

  panel.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (e.target.closest('[data-all]')) {
      try { await api.notifications.readAll(); } catch (err) { /* ignoré */ }
      load();
      return;
    }
    const it = e.target.closest('[data-nid]');
    if (!it) return;
    try { await api.notifications.read(it.dataset.nid); } catch (err) { /* ignoré */ }
    close();
    load();
    if (it.dataset.link) location.hash = it.dataset.link;
    else if (it.dataset.pid) location.hash = '#/prospects/' + it.dataset.pid;
    else if ((it.textContent || '').toLowerCase().includes('rendez-vous')) location.hash = '#/calendar';
  });

  const onDoc = () => {
    if (!btn.isConnected) { document.removeEventListener('click', onDoc); return; }
    close();
  };
  document.addEventListener('click', onDoc);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && btn.isConnected) close(); });

  load();
  const timer = setInterval(() => {
    if (!btn.isConnected) { clearInterval(timer); return; }
    load();
  }, 30000);
}
