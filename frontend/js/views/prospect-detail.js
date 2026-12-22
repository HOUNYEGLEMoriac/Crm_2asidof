import { api, session } from '../api.js';
import { clientsApi } from '../clients-api.js';
import {
  esc, icon, toast, QUAL_LABELS, WEB_LABELS, FIELD_LABELS,
  formatDate, formatDateTime, whatsappLink, safeUrl, confirmDialog,
} from '../utils.js';

const label = (v) => QUAL_LABELS[v] || WEB_LABELS[v] || v || '—';
const PREFIX_PROP = 'Proposition : ';
const PREFIX_DEL = 'Demande de suppression : ';
const SEP = ' — ';
const PREFIX_REJ = 'Motif de rejet : ';
const PHONE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="18" height="18"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>';

function normalize(d) {
  const p = d.prospect ? { ...d.prospect } : { ...d };
  p.comments = d.comments || p.comments || [];
  p.history = d.history || p.history || [];
  return p;
}

const initialsOf = (name) =>
  String(name || '').trim().split(' ').filter(Boolean).slice(0, 2)
    .map((s) => s[0].toUpperCase()).join('') || '?';

const colorOf = (name) => {
  let n = 0;
  const s = String(name || '');
  for (let i = 0; i < s.length; i++) n += s.charCodeAt(i);
  return n % 4;
};

// Fenêtre avec champ texte obligatoire (et choix optionnel)
function formDialog({ title, intro, choices, fieldLabel, placeholder, okLabel }) {
  return new Promise((resolve) => {
    let out = null;
    const d = document.createElement('dialog');
    d.className = 'dialog pd-dialog';
    const radios = choices
      ? '<div class="pd-choices" role="radiogroup">' + choices.map((c, i) =>
          '<label class="pd-choice"><input type="radio" name="pdChoice" value="' + esc(c.value) + '"' + (i === 0 ? ' checked' : '') + '><span>' + esc(c.label) + '</span></label>'
        ).join('') + '</div>'
      : '';
    d.innerHTML =
      '<form method="dialog" novalidate>' +
      '<h3 class="pd-dtitle">' + esc(title) + '</h3>' +
      '<p class="pd-dintro">' + esc(intro) + '</p>' +
      radios +
      '<div class="field"><label for="pdText">' + esc(fieldLabel) + '</label>' +
      '<textarea id="pdText" rows="4" maxlength="800" placeholder="' + esc(placeholder) + '"></textarea>' +
      '<p class="pd-err" hidden>Ce champ est obligatoire</p></div>' +
      '<div class="dialog-actions">' +
      '<button type="button" class="btn btn-ghost" data-cancel>Annuler</button>' +
      '<button type="submit" class="btn btn-primary">' + esc(okLabel) + '</button>' +
      '</div></form>';
    const form = d.querySelector('form');
    const ta = d.querySelector('#pdText');
    const err = d.querySelector('.pd-err');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = ta.value.trim();
      if (!text) { err.hidden = false; ta.focus(); return; }
      const checked = d.querySelector('input[name="pdChoice"]:checked');
      out = { text, choice: checked ? checked.value : '' };
      d.close('ok');
    });
    ta.addEventListener('input', () => { err.hidden = true; });
    d.querySelector('[data-cancel]').addEventListener('click', () => d.close('cancel'));
    d.addEventListener('click', (e) => { if (e.target === d) d.close('cancel'); });
    d.addEventListener('close', () => { resolve(out); d.remove(); });
    document.body.appendChild(d);
    d.showModal();
    ta.focus();
  });
}

export async function renderProspectDetail(root, params) {
  const id = Number(params[0]);
  const me = session.user || {};
  let p = normalize(await api.prospects.get(id));
  let clientId = null;
  if (me.role === 'admin' || me.role === 'assistante') {
    try { clientId = (await clientsApi.byProspect(id)).client_id; } catch { clientId = null; }
  }
  let busy = false;

  function draw() {
    const draft = root.querySelector('#commentText')?.value || '';
    const isAdmin = me.role === 'admin' || me.role === 'assistante';
    const qualified = p.qualification_status !== 'A_VERIFIER';
    const delAsked = p.comments.some((c) => String(c.content || '').startsWith(PREFIX_DEL));
    const waNum = p.contact_whatsapp || p.contact_phone || '';
    const wa = waNum ? whatsappLink(waNum) : '';
    const tel = p.contact_phone ? p.contact_phone.split(' ').join('') : '';
    const site = p.website_url ? safeUrl(p.website_url) : '';
    const owner = p.owner_name || p.owner || '';
    const dash = '<span class="muted">—</span>';
    const row = (k, v, wide) => '<div' + (wide ? ' class="pd-wide"' : '') + '><dt>' + k + '</dt><dd>' + (v || dash) + '</dd></div>';

    const siteHtml = !p.website_url ? ''
      : site
        ? '<a href="' + esc(site) + '" target="_blank" rel="noopener noreferrer">' + esc(p.website_url) + ' ' + icon('external') + '</a>'
        : esc(p.website_url);
    const modif = p.updated_at
      ? esc(formatDateTime(p.updated_at)) + (p.updated_by_name ? ' par ' + esc(p.updated_by_name) : '')
      : '';

    const qualPill = '<span class="pd-pill pd-q-' + esc(p.qualification_status) + '">' + esc(label(p.qualification_status)) + '</span>';
    const webPill = p.website_status ? '<span class="pd-pill pd-w">Site : ' + esc(label(p.website_status)) + '</span>' : '';
    const delPill = delAsked ? '<span class="pd-pill pd-warn">Suppression demandée</span>' : '';

    const qualOpts = Object.keys(QUAL_LABELS).map((k) =>
      '<option value="' + k + '"' + (p.qualification_status === k ? ' selected' : '') + '>' + esc(QUAL_LABELS[k]) + '</option>'
    ).join('');
    const webOpts = Object.keys(WEB_LABELS).map((k) =>
      '<option value="' + k + '"' + (p.website_status === k ? ' selected' : '') + '>' + esc(WEB_LABELS[k]) + '</option>'
    ).join('');

    let statusBlock = '';
    if (isAdmin) {
      statusBlock =
        '<div class="field"><label for="qualSel">Modifier le statut</label>' +
        '<select id="qualSel">' + qualOpts + '</select></div>';
    } else if (qualified) {
      statusBlock = '<p class="pd-note">Ce prospect a été qualifié par un administrateur : le statut ne peut plus être modifié.</p>';
    } else {
      statusBlock =
        '<p class="pd-note">Seul un administrateur peut valider ou rejeter un prospect. Vous pouvez lui envoyer une proposition.</p>' +
        '<button type="button" class="btn btn-ghost pd-line pd-full" data-propose>Proposer une qualification</button>';
    }

    let dangerBlock = '';
    if (isAdmin) {
      dangerBlock = '<div class="pd-sep"></div><button type="button" class="btn btn-danger pd-full" data-del-prospect>' + icon('trash') + ' Supprimer le prospect</button>';
    } else {
      dangerBlock = '<div class="pd-sep"></div>' + (delAsked
        ? '<button type="button" class="btn btn-ghost pd-line pd-full" disabled>Suppression déjà demandée</button>'
        : '<button type="button" class="btn btn-ghost pd-line pd-full" data-del-request>Demander la suppression</button>');
    }

    const comments = p.comments.length
      ? p.comments.map((c) => {
          const canDel = isAdmin || c.user_id === me.id;
          const who = c.user_name || c.author_name || c.author || 'Utilisateur';
          const content = String(c.content || '');
          let tag = '';
          if (content.startsWith(PREFIX_PROP)) tag = '<span class="pd-tag pd-tag-prop">Proposition</span>';
          else if (content.startsWith(PREFIX_DEL)) tag = '<span class="pd-tag pd-tag-del">Suppression</span>';
          else if (content.startsWith(PREFIX_REJ)) tag = '<span class="pd-tag pd-tag-del">Motif de rejet</span>';
          return '<div class="pd-cmt">' +
            '<div class="pd-cmt-head"><span><strong>' + esc(who) + '</strong> · <span class="muted">' + esc(formatDateTime(c.created_at)) + '</span> ' + tag + '</span>' +
            (canDel ? '<button type="button" class="icon-btn icon-btn-sm" data-del-comment="' + c.id + '" aria-label="Supprimer l\'observation" title="Supprimer">' + icon('trash') + '</button>' : '') +
            '</div><p>' + esc(content) + '</p></div>';
        }).join('')
      : '<p class="muted">Aucune observation pour le moment.</p>';

    const history = p.history.length
      ? '<ul class="pd-tl">' + p.history.map((h) => {
          const who = h.user_name || h.author_name || 'Utilisateur';
          return '<li><div><strong>' + esc(who) + '</strong> a modifié <em>' + esc(FIELD_LABELS[h.field] || h.field) + '</em></div>' +
            '<div>' + esc(label(h.old_value)) + ' → <strong>' + esc(label(h.new_value)) + '</strong></div>' +
            '<small class="muted">' + esc(formatDateTime(h.created_at)) + '</small></li>';
        }).join('') + '</ul>'
      : '<p class="muted">Aucun changement de statut enregistré.</p>';

    const convBlock = (isAdmin && (clientId || p.qualification_status === 'VALIDE'))
      ? '<div class="pd-sep"></div>' + (clientId
        ? '<a class="btn btn-ghost pd-line pd-full" href="#/clients/' + clientId + '">Voir le client</a>'
        : '<button type="button" class="btn btn-primary pd-line pd-full" data-convert>Convertir en client</button>')
      : '';
    const archPill = p.archived ? '<span class="pd-pill pd-w">Archivé</span>' : '';
    const archBlock = '<div class="pd-sep"></div><button type="button" class="btn btn-ghost pd-line pd-full" data-archive="' + (p.archived ? '0' : '1') + '">' + (p.archived ? 'Restaurer ce prospect' : 'Archiver ce prospect') + '</button>';
    root.innerHTML =
      '<nav class="pd-crumb" aria-label="Fil d\'Ariane"><a href="#/prospects">' + (isAdmin ? 'Prospects' : 'Mes prospects') + '</a><span aria-hidden="true">›</span><span>' + esc(p.company_name) + '</span></nav>' +
      '<section class="card pd-head">' +
        '<div class="pd-id">' +
          '<span class="pd-av pd-av' + colorOf(p.company_name) + '">' + esc(initialsOf(p.company_name)) + '</span>' +
          '<div class="pd-idtxt"><h2>' + esc(p.company_name) + '</h2>' +
          '<div class="pd-pills">' + qualPill + webPill + delPill + archPill + '</div></div>' +
        '</div>' +
        '<div class="pd-btns">' +
          '<a class="btn btn-ghost pd-line" href="#/prospects/' + p.id + '/edit">' + icon('edit') + ' Modifier</a>' +
          (tel ? '<a class="btn btn-ghost pd-line" href="tel:' + esc(tel) + '">' + PHONE_ICON + ' Appeler</a>' : '') +
          (wa ? '<a class="btn btn-whatsapp" href="' + esc(wa) + '" target="_blank" rel="noopener noreferrer">' + icon('message') + ' WhatsApp</a>' : '') +
        '</div>' +
      '</section>' +
      '<div class="pd-grid">' +
        '<div class="pd-col">' +
          '<section class="card pd-card"><h3>Informations</h3><dl class="pd-dl">' +
            row('Secteur', esc(p.sector)) +
            (p.country ? row('Pays', esc(p.country)) : '') + row('Ville', esc(p.city)) +
            row('Adresse', esc(p.address)) +
            row('Responsable', esc(owner)) +
            row('Créé le', esc(formatDate(p.created_at))) +
            row('Dernière modification', modif) +
            row('Description', esc(p.description), true) +
          '</dl></section>' +
          '<section class="card pd-card"><h3>Contact</h3><dl class="pd-dl">' +
            row('Nom du responsable', esc(p.contact_name)) +
            row('Poste', esc(p.contact_position)) +
            row('Téléphone', p.contact_phone ? '<a href="tel:' + esc(tel) + '">' + esc(p.contact_phone) + '</a>' : '') +
            row('WhatsApp', p.contact_whatsapp ? '<a class="pd-wa" href="' + esc(whatsappLink(p.contact_whatsapp)) + '" target="_blank" rel="noopener noreferrer">' + esc(p.contact_whatsapp) + ' ' + icon('external') + '</a>' : '') +
            row('E-mail', p.contact_email ? '<a href="mailto:' + esc(p.contact_email) + '">' + esc(p.contact_email) + '</a>' : '') +
            row('Site web', siteHtml) +
          '</dl></section>' +
          '<section class="card pd-card"><h3>Observations et commentaires</h3>' +
            '<form id="commentForm" class="pd-cform">' +
              '<textarea id="commentText" rows="3" maxlength="1000" placeholder="Ajouter une observation ou un commentaire…" aria-label="Ajouter une observation"></textarea>' +
              '<button class="btn btn-primary" type="submit">Publier</button>' +
            '</form>' +
            '<div class="pd-cmts">' + comments + '</div>' +
          '</section>' +
        '</div>' +
        '<div class="pd-col">' +
          '<section class="card pd-card"><h3>Statut</h3>' +
            '<div class="pd-state">' + qualPill + '</div>' +
            statusBlock +
            '<div class="field" style="margin-top:16px"><label for="webSel">Situation du site Internet</label>' +
            '<select id="webSel">' + webOpts + '</select></div>' +
            convBlock + archBlock + dangerBlock +
          '</section>' +
          '<section class="card pd-card"><h3>Historique des statuts</h3>' + history + '</section>' +
        '</div>' +
      '</div>';
    if (draft) root.querySelector('#commentText').value = draft;
  }

  async function act(fn, okMsg) {
    if (busy) return;
    busy = true;
    try {
      await fn();
      p = normalize(await api.prospects.get(id));
      draw();
      if (okMsg) toast(okMsg);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }

  root.addEventListener('click', async (e) => {
    const dc = e.target.closest('[data-del-comment]');
    if (dc) {
      if (await confirmDialog('Supprimer cette observation ?', 'Supprimer')) {
        act(() => api.prospects.removeComment(id, dc.dataset.delComment), 'Observation supprimée');
      }
      return;
    }
    if (e.target.closest('[data-propose]')) {
      const r = await formDialog({
        title: 'Proposer une qualification',
        intro: 'Votre proposition sera enregistrée dans les observations. Le statut reste « À vérifier » jusqu\'à la décision d\'un administrateur.',
        choices: [{ value: 'Validé', label: 'Validé' }, { value: 'Rejeté', label: 'Rejeté' }],
        fieldLabel: 'Justification',
        placeholder: 'Pourquoi proposez-vous ce statut ?',
        okLabel: 'Envoyer la proposition',
      });
      if (r) act(() => api.prospects.addComment(id, PREFIX_PROP + r.choice + SEP + r.text), 'Proposition enregistrée');
      return;
    }
    if (e.target.closest('[data-del-request]')) {
      const r = await formDialog({
        title: 'Demander la suppression',
        intro: 'Seul un administrateur peut supprimer un prospect. Votre demande sera enregistrée dans les observations.',
        fieldLabel: 'Motif',
        placeholder: 'Pourquoi cette fiche doit-elle être supprimée ?',
        okLabel: 'Envoyer la demande',
      });
      if (r) act(() => api.prospects.addComment(id, PREFIX_DEL + r.text), 'Demande de suppression enregistrée');
      return;
    }
    if (e.target.closest('[data-convert]')) {
      if (busy) return;
      if (!(await confirmDialog('Convertir « ' + p.company_name + ' » en client ? Une fiche client sera créée à partir des informations actuelles du prospect. Les deux fiches vivront ensuite séparément.', 'Convertir'))) return;
      busy = true;
      try {
        const r = await clientsApi.fromProspect(id);
        toast('Client créé');
        location.hash = '#/clients/' + r.client.id;
      } catch (err) {
        toast(err.message, 'error');
        try { clientId = (await clientsApi.byProspect(id)).client_id; draw(); } catch { /* rien */ }
      } finally {
        busy = false;
      }
      return;
    }
    const ar = e.target.closest('[data-archive]');
    if (ar) {
      const arch = ar.dataset.archive === '1';
      if (arch && !(await confirmDialog('Archiver « ' + p.company_name + ' » ? Il disparaîtra de la liste ; le filtre « Prospects archivés » permet de le retrouver.', 'Archiver'))) return;
      act(() => api.prospects.update(id, { archived: arch }), arch ? 'Prospect archivé' : 'Prospect restauré');
      return;
    }
    if (e.target.closest('[data-del-prospect]')) {
      if (!(await confirmDialog('Supprimer définitivement « ' + p.company_name + ' » ? Cette action est irréversible.', 'Supprimer'))) return;
      if (busy) return;
      busy = true;
      try {
        await api.prospects.remove(id);
        toast('Prospect supprimé');
        location.hash = '#/prospects';
      } catch (err) {
        toast(err.message, 'error');
        busy = false;
      }
    }
  });

  root.addEventListener('change', async (e) => {
    if (e.target.id === 'webSel' && e.target.value !== p.website_status) {
      act(() => api.prospects.update(id, { website_status: e.target.value }), 'Situation du site mise à jour');
    }
    if (e.target.id === 'qualSel' && e.target.value !== p.qualification_status) {
      const next = e.target.value;
      if (next === 'REJETE') {
        const r = await formDialog({
          title: 'Rejeter ce prospect',
          intro: "Le motif sera visible par le Business Manager pour l'aider à s'améliorer.",
          fieldLabel: 'Motif du rejet',
          placeholder: 'Ex. : entreprise hors cible, site déjà moderne…',
          okLabel: 'Rejeter le prospect',
        });
        if (!r) { draw(); return; }
        act(async () => {
          await api.prospects.update(id, { qualification_status: next });
          await api.prospects.addComment(id, PREFIX_REJ + r.text);
        }, 'Prospect rejeté');
        return;
      }
      act(() => api.prospects.update(id, { qualification_status: next }), 'Qualification mise à jour');
    }
  });

  root.addEventListener('submit', (e) => {
    if (e.target.id !== 'commentForm') return;
    e.preventDefault();
    const text = root.querySelector('#commentText').value.trim();
    if (!text) { toast('Écrivez une observation avant de publier.', 'error'); return; }
    root.querySelector('#commentText').value = '';
    act(() => api.prospects.addComment(id, text), 'Observation ajoutée');
  });

  draw();
}
