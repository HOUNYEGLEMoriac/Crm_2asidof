import { esc, toast, confirmDialog, QUAL_LABELS } from '../utils.js';
import { adminTools, fmtDay, fmtDateTime } from '../admin-api.js';

const REASON_SEP = ' : ';

export async function renderDeletions(root) {
  async function load() {
    root.innerHTML = '<p class="muted">Chargement…</p>';
    let items = [];
    try {
      const d = await adminTools.deleteRequests();
      items = d.items || [];
    } catch (e) {
      root.innerHTML = '<p class="muted">Impossible de charger les demandes.</p>';
      toast(e.message, 'error');
      return;
    }
    if (!items.length) {
      root.innerHTML = '<div class="card cl-empty"><h3>Aucune demande en attente</h3><p class="muted">Les demandes de suppression des Business Managers apparaîtront ici.</p></div>';
      return;
    }
    root.innerHTML = `
      <div class="cl-wrap">
        ${items.map((it, i) => {
          const c = String(it.content || '');
          const k = c.indexOf(REASON_SEP);
          const reason = k >= 0 ? c.slice(k + REASON_SEP.length) : c;
          return `
          <div class="card cl-group" data-req="${i}">
            <div class="cl-head">
              <strong>${esc(it.company_name)}</strong>
              <span class="cl-reason">${esc(it.city || '—')} · responsable : ${esc(it.owner_name || '—')}${it.archived ? ' · archivée' : ''}</span>
            </div>
            <p class="cl-motif"><b>${esc(it.user_name)}</b> demande la suppression (${esc(fmtDateTime(it.created_at))}) :<br>« ${esc(reason)} »</p>
            <div class="cl-actions">
              <a class="btn btn-ghost" href="#/prospects/${esc(it.prospect_id)}">Voir la fiche</a>
              <button type="button" class="btn btn-ghost" data-refuse="${i}">Refuser</button>
              <button type="button" class="btn btn-danger" data-delete="${i}">Supprimer la fiche</button>
            </div>
          </div>`;
        }).join('')}
      </div>`;

    root.querySelectorAll('[data-refuse]').forEach((b) => b.addEventListener('click', async () => {
      const it = items[Number(b.dataset.refuse)];
      const ok = await confirmDialog('Refuser la demande pour « ' + it.company_name + ' » ? Le Business Manager sera prévenu.', 'Refuser');
      if (!ok) return;
      b.disabled = true;
      try {
        await adminTools.dismissRequest(it.comment_id);
        toast('Demande refusée');
        load();
      } catch (e) { b.disabled = false; toast(e.message, 'error'); }
    }));
    root.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', async () => {
      const it = items[Number(b.dataset.delete)];
      const ok = await confirmDialog('Supprimer définitivement « ' + it.company_name + ' » ? Cette action est irréversible.', 'Supprimer');
      if (!ok) return;
      b.disabled = true;
      try {
        await adminTools.bulk({ ids: [it.prospect_id], action: 'delete' });
        toast('Fiche supprimée');
        load();
      } catch (e) { b.disabled = false; toast(e.message, 'error'); }
    }));
  }
  load();
}
