import { api } from '../api.js';
import { esc, toast } from '../utils.js';
import { initials, fmtDay, fmtDateTime } from '../admin-api.js';

const WEB = {
  INCONNU: 'Site inconnu', INEXISTANT: 'Aucun site', OBSOLETE: 'Site obsolète',
  FONCTIONNEL: 'Site actif', EN_CONSTRUCTION: 'En construction',
};
const WEB_CLASS = {
  INEXISTANT: 'vq-s-bad', OBSOLETE: 'vq-s-warn', FONCTIONNEL: 'vq-s-ok',
  EN_CONSTRUCTION: 'vq-s-info', INCONNU: 'vq-s-neutral',
};
const SVG_SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

const sitePill = (k) => `<span class="vq-site ${WEB_CLASS[k] || 'vq-s-neutral'}">${esc(WEB[k] || k || '')}</span>`;

function siteHref(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z]+:/i.test(s)) return '';
  return 'https://' + s;
}

function row(label, html) {
  return `<div class="vq-row"><dt>${esc(label)}</dt><dd>${html || '<span class="muted">—</span>'}</dd></div>`;
}

// Fenêtre de rejet : motif obligatoire. Retourne le texte, ou null si annulé.
export function rejectDialog(name) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'dialog';
    d.innerHTML = `
      <h3>Rejeter « ${esc(name)} »</h3>
      <p>Indiquez le motif du rejet. Il sera ajouté aux observations de la fiche.</p>
      <div class="field"><label for="vqReason">Motif du rejet *</label>
        <textarea id="vqReason" rows="4" maxlength="500"></textarea></div>
      <div id="vqReasonErr"></div>
      <div class="dialog-actions">
        <button type="button" class="btn adm-btn-line" data-cancel>Annuler</button>
        <button type="button" class="btn btn-danger" data-ok>Rejeter la fiche</button>
      </div>`;
    document.body.appendChild(d);
    let result = null;
    d.addEventListener('click', (e) => {
      if (e.target.closest('[data-cancel]')) d.close();
      if (e.target.closest('[data-ok]')) {
        const v = d.querySelector('#vqReason').value.trim();
        if (!v) {
          d.querySelector('#vqReasonErr').innerHTML = '<div class="alert alert-error">Le motif du rejet est obligatoire.</div>';
          return;
        }
        result = v;
        d.close();
      }
    });
    d.addEventListener('close', () => { d.remove(); resolve(result); });
    d.showModal();
    d.querySelector('#vqReason').focus();
  });
}

export async function renderValidation(root) {
  const loadQueue = async () => {
    const res = await api.prospects.list({ status: 'A_VERIFIER', sort: 'created_at', order: 'asc', limit: 100 });
    return Array.isArray(res) ? res : (res.data || res.items || []);
  };
  let queue = await loadQueue();
  let selected = queue.length ? queue[0].id : null;
  let filter = '';
  let busy = false;
  let seq = 0;
  let current = null;
  const cache = new Map();

  root.innerHTML = `
    <div class="vq" id="vq">
      <div class="vq-bar">
        <span class="vq-pill" id="vqCount"></span>
        <label class="vq-filter">${SVG_SEARCH}<input id="vqQ" type="search" placeholder="Filtrer la file…" autocomplete="off"></label>
      </div>
      <div class="vq-grid">
        <section class="vq-queue"><h2 class="vq-h">File de validation</h2><div class="vq-list" id="vqList"></div></section>
        <section class="vq-detail" id="vqDetail"></section>
      </div>
    </div>`;
  const box = root.querySelector('#vq');
  const listBox = root.querySelector('#vqList');
  const detailBox = root.querySelector('#vqDetail');

  const visible = () => {
    const q = filter.trim().toLowerCase();
    if (!q) return queue;
    return queue.filter((p) => [p.company_name, p.city, p.owner_name, p.sector].some((v) => String(v || '').toLowerCase().includes(q)));
  };

  function drawCount() {
    const n = queue.length;
    root.querySelector('#vqCount').textContent = n + ' en attente';
  }

  function drawList() {
    const rows = visible();
    if (!rows.length) {
      listBox.innerHTML = '<p class="vq-empty">' + (queue.length ? 'Aucune fiche ne correspond au filtre.' : 'La file est vide.') + '</p>';
      return;
    }
    listBox.innerHTML = rows.map((p) => `
      <button type="button" class="vq-card ${p.id === selected ? 'active' : ''}" data-id="${p.id}">
        <span class="vq-card-top"><strong>${esc(p.company_name)}</strong><small>${esc(fmtDay(p.created_at))}</small></span>
        <span class="vq-card-by">Ajouté par ${esc(p.owner_name || '—')}</span>
        <span class="vq-card-bot">${sitePill(p.website_status)}<span class="vq-city">${esc(p.city || '')}</span></span>
      </button>`).join('');
  }

  function drawEmpty() {
    current = null;
    box.classList.remove('show-detail');
    detailBox.innerHTML = `
      <div class="vq-sheet vq-done"><h2>Tout est traité</h2>
        <p>Aucune fiche n'attend de validation pour le moment.</p>
        <a class="btn btn-primary" href="#/prospects">Voir tous les prospects</a></div>`;
  }

  async function drawDetail() {
    if (selected == null) return drawEmpty();
    const my = ++seq;
    const id = selected;
    detailBox.innerHTML = '<div class="loader">Chargement…</div>';
    let p = cache.get(id);
    if (!p) {
      try {
        const r = await api.prospects.get(id);
        p = r.prospect || r;
        cache.set(id, p);
      } catch (err) {
        if (my === seq) detailBox.innerHTML = '<div class="alert alert-error">' + esc(err.message) + '</div>';
        return;
      }
    }
    if (my !== seq) return;
    current = p;
    const href = siteHref(p.website_url);
    const wa = String(p.contact_whatsapp || '').replace(/\D/g, '');
    const comments = Array.isArray(p.comments) ? p.comments : [];
    detailBox.innerHTML = `
      <button type="button" class="vq-back" data-act="back">← Retour à la file</button>
      <div class="vq-sheet vq-head">
        <span class="vq-av">${esc(initials(p.company_name))}</span>
        <div class="vq-head-txt">
          <h2>${esc(p.company_name)}</h2>
          <div class="vq-pills"><span class="vq-st">À VÉRIFIER</span>${sitePill(p.website_status)}</div>
          <p class="vq-by">Ajouté par ${esc(p.owner_name || '—')} · Soumis le ${esc(fmtDateTime(p.created_at))}</p>
        </div>
        <a class="vq-full" href="#/prospects/${p.id}">Ouvrir la fiche complète</a>
      </div>
      <div class="vq-sheet"><h3>Informations de l'entreprise</h3><dl class="vq-dl">
        ${row('Secteur', esc(p.sector || ''))}
        ${row('Ville', esc(p.city || ''))}
        ${row('Adresse', esc(p.address || ''))}
        ${row('Site web', href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(p.website_url)}</a>` : '')}
        ${row('Situation du site', esc(WEB[p.website_status] || ''))}
        ${row('Description', p.description ? `<span class="vq-pre">${esc(p.description)}</span>` : '')}
      </dl></div>
      <div class="vq-sheet"><h3>Contact</h3><dl class="vq-dl">
        ${row('Nom', esc(p.contact_name || ''))}
        ${row('Poste', esc(p.contact_position || ''))}
        ${row('E-mail', p.contact_email ? `<a href="mailto:${esc(p.contact_email)}">${esc(p.contact_email)}</a>` : '')}
        ${row('Téléphone', p.contact_phone ? `<a href="tel:${esc(p.contact_phone)}">${esc(p.contact_phone)}</a>` : '')}
        ${row('WhatsApp', wa ? `<a href="https://wa.me/${wa}" target="_blank" rel="noopener noreferrer">${esc(p.contact_whatsapp)}</a>` : '')}
      </dl></div>
      <div class="vq-sheet vq-obs"><h3>Observations et commentaires</h3>
        ${comments.length ? comments.map((c) => `
          <div class="vq-com"><div class="vq-com-h"><strong>${esc(c.user_name || '')}</strong><small>${esc(fmtDateTime(c.created_at))}</small></div>
          <p class="vq-pre">${esc(c.content)}</p></div>`).join('') : '<p class="muted">Aucune observation pour cette fiche.</p>'}
      </div>
      <div class="vq-actions">
        <button type="button" class="btn btn-primary" data-act="validate">✓ Valider</button>
        <button type="button" class="btn vq-btn-ko" data-act="reject">✕ Rejeter</button>
        <button type="button" class="btn adm-btn-line vq-next" data-act="next">Passer au suivant →</button>
      </div>`;
  }

  function select(id) {
    selected = id;
    box.classList.add('show-detail');
    drawList();
    drawDetail();
    window.scrollTo(0, 0);
  }

  async function decide(kind) {
    if (busy || !current || current.id !== selected) return;
    const p = current;
    let reason = null;
    if (kind === 'reject') {
      reason = await rejectDialog(p.company_name);
      if (!reason) return;
    }
    busy = true;
    detailBox.querySelectorAll('.vq-actions button').forEach((b) => { b.disabled = true; });
    let done = false;
    try {
      if (kind === 'validate') {
        await api.prospects.update(p.id, { qualification_status: 'VALIDE' });
        done = true;
        toast('Fiche validée');
      } else {
        await api.prospects.update(p.id, { qualification_status: 'REJETE' });
        done = true;
        try {
          await api.prospects.addComment(p.id, 'Motif de rejet : ' + reason);
          toast('Fiche rejetée');
        } catch (e2) {
          toast('Fiche rejetée, mais le motif n’a pas pu être enregistré', 'error');
        }
      }
    } catch (err) {
      toast(err.message, 'error');
    }
    busy = false;
    if (!done) { drawDetail(); return; }
    const idx = queue.findIndex((x) => x.id === p.id);
    queue = queue.filter((x) => x.id !== p.id);
    cache.delete(p.id);
    const nextRow = queue[idx] || queue[queue.length - 1];
    selected = nextRow ? nextRow.id : null;
    drawCount();
    drawList();
    drawDetail();
    window.dispatchEvent(new Event('pending:refresh'));
  }

  listBox.addEventListener('click', (e) => {
    const c = e.target.closest('.vq-card');
    if (c) select(Number(c.dataset.id));
  });
  root.querySelector('#vqQ').addEventListener('input', (e) => { filter = e.target.value; drawList(); });
  detailBox.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'validate' || act === 'reject') decide(act);
    if (act === 'back') box.classList.remove('show-detail');
    if (act === 'next') {
      const rows = visible();
      if (!rows.length) return;
      const i = rows.findIndex((x) => x.id === selected);
      select(rows[(i + 1) % rows.length].id);
    }
  });

  drawCount();
  drawList();
  drawDetail();
}
