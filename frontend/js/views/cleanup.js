import { esc, toast, confirmDialog, QUAL_LABELS } from '../utils.js';
import { adminTools, fmtDay, fmtDateTime } from '../admin-api.js';

const REASON_SEP = ' : ';

export async function renderDuplicates(root) {
  async function load() {
    root.innerHTML = '<p class="muted">Recherche des doublons…</p>';
    let groups = [];
    try {
      const d = await adminTools.duplicates();
      groups = d.groups || [];
    } catch (e) {
      root.innerHTML = '<p class="muted">Impossible de charger les doublons.</p>';
      toast(e.message, 'error');
      return;
    }
    if (!groups.length) {
      root.innerHTML = '<div class="card cl-empty"><h3>Aucun doublon détecté</h3><p class="muted">Aucune fiche ne partage le même numéro de téléphone ou le même nom dans la même ville.</p></div>';
      return;
    }
    root.innerHTML = `
      <div class="cl-wrap">
        <p class="muted">${esc(groups.length)} groupe(s) à vérifier. Choisissez la fiche à conserver : les autres seront fusionnées dedans puis supprimées.</p>
        ${groups.map((g, gi) => {
          let keep = g.items[0];
          g.items.forEach((it) => { if ((it.comments_count || 0) > (keep.comments_count || 0)) keep = it; });
          return `
          <div class="card cl-group" data-group="${gi}">
            <div class="cl-head">
              <strong>${esc(g.items.length)} fiches</strong>
              <span class="cl-reason">${esc((g.reasons || []).join(' · '))}</span>
            </div>
            ${g.items.map((it) => `
              <label class="cl-row">
                <input type="radio" name="keep-${gi}" value="${esc(it.id)}" ${it.id === keep.id ? 'checked' : ''}>
                <span class="cl-main">
                  <b>${esc(it.company_name)}</b>
                  <span class="muted">${esc(it.city || '—')} · ${esc(it.contact_phone || it.contact_whatsapp || 'sans numéro')}</span>
                </span>
                <span class="cl-meta">${esc(QUAL_LABELS[it.qualification_status] || it.qualification_status)} · ${esc(it.owner_name || '—')} · ${esc(it.comments_count || 0)} comm. · ${esc(fmtDay(it.created_at))}</span>
                <a href="#/prospects/${esc(it.id)}" class="cl-open">Voir</a>
              </label>`).join('')}
            <div class="cl-actions"><button type="button" class="btn btn-primary" data-merge="${gi}">Fusionner dans la fiche choisie</button></div>
          </div>`;
        }).join('')}
      </div>`;

    root.querySelectorAll('[data-merge]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const gi = Number(btn.dataset.merge);
        const g = groups[gi];
        const sel = root.querySelector('input[name="keep-' + gi + '"]:checked');
        if (!sel) return;
        const keepId = Number(sel.value);
        const remove = g.items.map((i) => i.id).filter((id) => id !== keepId);
        const kept = g.items.find((i) => i.id === keepId);
        const ok = await confirmDialog(
          'Fusionner ' + remove.length + ' fiche(s) dans « ' + kept.company_name + ' » ? Les fiches fusionnées seront supprimées ; leurs commentaires et leur historique sont conservés sur la fiche choisie.',
          'Fusionner'
        );
        if (!ok) return;
        btn.disabled = true;
        try {
          await adminTools.merge(keepId, remove);
          toast('Fiches fusionnées');
          load();
        } catch (e) {
          btn.disabled = false;
          toast(e.message, 'error');
        }
      });
    });
  }
  load();
}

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
