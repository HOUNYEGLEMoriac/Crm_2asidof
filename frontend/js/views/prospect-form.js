import { api, session } from '../api.js';
import { esc, QUAL_LABELS, WEB_LABELS, toast, safeUrl, confirmDialog } from '../utils.js';
import { CITIES, COUNTRY_GROUPS } from '../countries.js';

const PREFIXES = [
  ['+229', 'Bénin'], ['+33', 'France'], ['+228', 'Togo'], ['+225', "Côte d'Ivoire"], ['+221', 'Sénégal'],
  ['+226', 'Burkina Faso'], ['+227', 'Niger'], ['+234', 'Nigeria'], ['+237', 'Cameroun'],
  ['+32', 'Belgique'], ['+41', 'Suisse'], ['+44', 'Royaume-Uni'], ['+1', 'USA / Canada'],
];
const DEFAULT_SECTORS = [
  'Agriculture', 'Alimentation', 'Artisanat', 'Automobile', 'Beauté', 'Bâtiment', 'Commerce', 'Finance',
  'Formation', 'Immobilier', 'Juridique', 'Logistique', 'Restauration', 'Santé', 'Services', 'Tourisme',
];
const REQUIRED = 'Ce champ est obligatoire';
const cut = (s, n = 40) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));

// « +229 97 00 00 00 » devient { prefix: '+229', local: '97 00 00 00' }
function splitPhone(s) {
  const v = String(s || '').trim();
  if (!v) return { prefix: '+229', local: '' };
  const hit = [...PREFIXES].sort((a, b) => b[0].length - a[0].length).find(([c]) => v.startsWith(c));
  if (hit) return { prefix: hit[0], local: v.slice(hit[0].length).trim() };
  return { prefix: '', local: v };
}
function joinPhone(prefix, local) {
  let l = String(local || '').trim();
  if (!l) return '';
  if (l.startsWith('+')) return l;
  if (prefix === '+33') l = l.replace(/^0/, '');
  return prefix ? `${prefix} ${l}` : l;
}
function badPhone(local) {
  const l = String(local || '').trim();
  if (!l) return false;
  if (!/^[\d\s().+-]+$/.test(l)) return true;
  const n = l.replace(/\D/g, '').length;
  return n < 6 || n > 15;
}
const field = (key, label, control, { req = false, full = false } = {}) =>
  `<div class="pf-field${full ? ' pf-full' : ''}"><label for="${key}">${label}${req ? ' <b>*</b>' : ''}</label>${control}<small class="pf-err" data-err="${key}"></small></div>`;
const phoneField = (key, label, req, value) => {
  const { prefix, local } = splitPhone(value);
  const opts = (prefix === '' && value ? '<option value="">Sans indicatif</option>' : '') +
    PREFIXES.map(([c, n]) => `<option value="${c}"${c === prefix ? ' selected' : ''}>${c} ${esc(n)}</option>`).join('');
  return field(key, label,
    `<div class="pf-phone"><select id="${key}Pre" aria-label="Indicatif">${opts}</select><input id="${key}" type="tel" inputmode="tel" autocomplete="off" value="${esc(local)}" placeholder="97 00 00 00" maxlength="30"></div>`,
    { req });
};

export async function renderProspectForm(root, params) {
  const id = params[0] ? Number(params[0]) : null;
  const me = session.user || {};
  if (!id && me.role === 'assistante') { root.innerHTML = '<div class="alert alert-error">L’assistante ne peut pas créer de prospect.</div>'; return; }
  const admin = me.role === 'admin' || me.role === 'assistante';
  const [users, facets, existing] = await Promise.all([
    admin ? api.users() : Promise.resolve([]),
    api.prospects.facets().catch(() => ({ sectors: [], cities: [] })),
    id ? api.prospects.get(id) : null,
  ]);
  const p = existing || { qualification_status: 'A_VERIFIER', website_status: 'INCONNU', owner_id: me.id };
  const v = (k) => esc(p[k] ?? '');

  const sectors = [...new Set([...DEFAULT_SECTORS, ...(facets.sectors || []), ...(p.sector ? [p.sector] : [])])]
    .sort((a, b) => a.localeCompare(b, 'fr'));
  const sectorHtml =
    `<select id="sector"><option value="">Sélectionner un secteur</option>` +
    sectors.map((s) => `<option value="${esc(s)}"${s === p.sector ? ' selected' : ''}>${esc(cut(s))}</option>`).join('') +
    `<option value="__other">Autre…</option></select>` +
    `<input id="sectorOther" hidden maxlength="80" placeholder="Précisez le secteur" autocomplete="off">`;
  const cityList = (facets.cities || []).map((c) => `<option value="${esc(c)}"></option>`).join('');
  const countryNow = p.country || '';
  const countryNames = COUNTRY_GROUPS.flatMap(([, names]) => names).sort((a, b) => a.localeCompare(b, 'fr'));
  const countryHtml =
    `<input id="country" value="${esc(countryNow)}" maxlength="80" list="countryList" autocomplete="off" placeholder="Choisir ou écrire un pays">` +
    `<datalist id="countryList">${countryNames.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>`;
  const cityHtml =
    `<input id="city" value="${v('city')}" maxlength="255" list="cityDatalist" autocomplete="off" placeholder="Choisir ou écrire une ville">` +
    `<datalist id="cityDatalist"></datalist>`;
  const webOpts = Object.keys(WEB_LABELS).map((k) =>
    `<option value="${k}"${p.website_status === k ? ' selected' : ''}>${esc(WEB_LABELS[k])}</option>`).join('');

  const qualNow = p.qualification_status || 'A_VERIFIER';
  const segs = ['A_VERIFIER', 'VALIDE', 'REJETE'].map((k) => {
    const locked = !admin && (qualNow !== 'A_VERIFIER' || k !== 'A_VERIFIER');
    return `<label class="pf-seg-opt q-${k}"><input type="radio" name="qual" value="${k}"${qualNow === k ? ' checked' : ''}${locked ? ' disabled' : ''}><span>${esc(QUAL_LABELS[k])}</span></label>`;
  }).join('');
  const hint = admin ? ''
    : qualNow !== 'A_VERIFIER'
      ? '<p class="pf-hint">Ce prospect a déjà été qualifié par un administrateur.</p>'
      : '<p class="pf-hint">Seul un administrateur peut valider ou rejeter un prospect. Pour proposer une qualification, écrivez « Proposition : Validé » ou « Proposition : Rejeté » dans une observation.</p>';
  const ownerHtml = admin
    ? field('owner', 'Responsable', `<select id="owner">${users.map((u) => `<option value="${u.id}"${u.id === p.owner_id ? ' selected' : ''}>${esc(u.name)}</option>`).join('')}</select>`, { full: true })
    : '';
  const obsHtml = id
    ? '<p class="pf-hint pf-full">Les observations et commentaires se gèrent depuis la fiche du prospect.</p>'
    : field('observation', 'Observations', '<textarea id="observation" rows="4" maxlength="2000" placeholder="Ex. : contact très intéressé, à rappeler lundi…"></textarea>', { full: true });
  const listLabel = admin ? 'Prospects' : 'Mes prospects';

  root.innerHTML = `
    <div class="pf">
      <nav class="pf-crumb" aria-label="Fil d'Ariane">
        <a href="#/prospects">${listLabel}</a><span aria-hidden="true">›</span><span>${id ? 'Modifier le prospect' : 'Nouveau prospect'}</span>
      </nav>
      <form id="pform" novalidate>
        <div class="pf-alert" id="formError" role="alert" hidden></div>
        <section class="pf-card">
          <h2 class="pf-h"><span class="pf-num">1</span>Informations de l'entreprise</h2>
          <div class="pf-grid">
            ${field('company_name', "Nom de l'entreprise", `<input id="company_name" value="${v('company_name')}" maxlength="255" autocomplete="off">`, { req: true, full: true })}
            ${field('sector', "Secteur d'activité", sectorHtml, { req: true })}
            ${field('country', 'Pays', countryHtml)}
            ${field('city', 'Ville', cityHtml, { req: true })}
            ${field('address', 'Adresse', `<input id="address" value="${v('address')}" maxlength="255" autocomplete="off">`, { full: true })}
            ${field('description', "Description de l'activité", `<textarea id="description" rows="3" maxlength="2000">${v('description')}</textarea>`, { full: true })}
          </div>
        </section>
        <section class="pf-card">
          <h2 class="pf-h"><span class="pf-num">2</span>Contact</h2>
          <div class="pf-grid">
            ${field('contact_name', 'Nom du responsable', `<input id="contact_name" value="${v('contact_name')}" maxlength="255" autocomplete="off">`)}
            ${field('contact_position', 'Poste', `<input id="contact_position" value="${v('contact_position')}" maxlength="255" autocomplete="off">`)}
            ${phoneField('phone', 'Téléphone', true, p.contact_phone)}
            ${field('contact_email', 'E-mail', `<input id="contact_email" type="email" value="${v('contact_email')}" maxlength="255" autocomplete="off">`)}
            <div class="pf-warn pf-full" id="dupWarn" role="status" hidden></div>
            ${phoneField('wa', 'WhatsApp', false, p.contact_whatsapp)}
          </div>
        </section>
        <section class="pf-card">
          <h2 class="pf-h"><span class="pf-num">3</span>Site Internet</h2>
          <div class="pf-grid">
            ${field('website_url', 'Adresse du site', `<input id="website_url" value="${v('website_url')}" maxlength="255" placeholder="www.exemple.com" autocomplete="off">`)}
            ${field('website_status', 'Situation du site', `<select id="website_status">${webOpts}</select>`)}
          </div>
        </section>
        <section class="pf-card">
          <h2 class="pf-h"><span class="pf-num">4</span>Qualification</h2>
          <div class="pf-grid">
            <div class="pf-field pf-full"><label>Statut de qualification</label>
              <div class="pf-seg" role="radiogroup" aria-label="Statut de qualification">${segs}</div>${hint}</div>
            ${ownerHtml}
            ${obsHtml}
          </div>
        </section>
        <div class="pf-actions">
          <a class="pf-btn pf-btn-ghost" href="#/prospects${id ? `/${id}` : ''}">Annuler</a>
          <button class="pf-btn pf-btn-main" type="submit">${id ? 'Enregistrer les modifications' : 'Enregistrer le prospect'}</button>
        </div>
      </form>
    </div>`;

  const form = root.querySelector('#pform');
  const errBox = root.querySelector('#formError');
  const warn = root.querySelector('#dupWarn');
  const submitBtn = form.querySelector('button[type="submit"]');
  const label = submitBtn.textContent;
  const el = (k) => form.querySelector('#' + k);
  const val = (k) => el(k).value.trim();

  const sectorSel = el('sector');
  const sectorOther = el('sectorOther');
  sectorSel.addEventListener('change', () => {
    sectorOther.hidden = sectorSel.value !== '__other';
    if (!sectorOther.hidden) sectorOther.focus();
  });

  const countryIn = el('country');
  const cityDl = el('cityDatalist');
  const nk = (s) => Array.from(String(s || '').toLowerCase().normalize('NFD')).filter((c) => (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')).join('');
  const countryIndex = {};
  Object.keys(CITIES).forEach((n) => { countryIndex[nk(n)] = n; });
  function fillCities() {
    const known = countryIndex[nk(countryIn.value)];
    const list = (known ? CITIES[known] : (facets.cities || [])).slice().sort((a, b) => a.localeCompare(b, 'fr'));
    cityDl.innerHTML = list.map((c) => `<option value="${esc(c)}"></option>`).join('');
  }
  countryIn.addEventListener('input', fillCities);
  countryIn.addEventListener('change', fillCities);
  fillCities();
  function setErr(key, msg) {
    const box = form.querySelector(`[data-err="${key}"]`);
    if (box) box.textContent = msg;
    const ctl = key === 'sector' && !sectorOther.hidden ? sectorOther : el(key);
    if (ctl) ctl.classList.add('pf-bad');
  }
  function clearErrs() {
    form.querySelectorAll('.pf-err').forEach((b) => { b.textContent = ''; });
    form.querySelectorAll('.pf-bad').forEach((c) => c.classList.remove('pf-bad'));
  }
  form.addEventListener('input', (e) => {
    const key = (e.target.id || '').replace(/Pre$|Other$/, '');
    const box = form.querySelector(`[data-err="${key}"]`);
    if (box) box.textContent = '';
    e.target.classList.remove('pf-bad');
  });

  let dupReq = 0;
  async function checkDup() {
    const phone = joinPhone(el('phonePre').value, val('phone'));
    if (badPhone(val('phone')) || phone.replace(/\D/g, '').length < 8) { warn.hidden = true; return; }
    const my = ++dupReq;
    try {
      const { duplicates } = await api.prospects.duplicates(phone, id || undefined);
      if (my !== dupReq) return;
      if (!duplicates.length) { warn.hidden = true; return; }
      const mine = duplicates.filter((d) => d.mine);
      warn.innerHTML = mine.length
        ? `Une entreprise avec ce numéro existe déjà : ${mine.map((d) => `<a href="#/prospects/${Number(d.id)}">${esc(d.company_name)}</a>${d.city ? ` (${esc(d.city)})` : ''}`).join(', ')}.`
        : 'Une entreprise avec ce numéro existe déjà.';
      warn.hidden = false;
    } catch {
      warn.hidden = true;
    }
  }

  function collect() {
    return {
      company_name: val('company_name'),
      sector: sectorSel.value === '__other' ? val('sectorOther') : sectorSel.value,
      country: countryIndex[nk(val('country'))] || val('country'),
      city: val('city'),
      address: val('address'),
      description: val('description'),
      contact_name: val('contact_name'),
      contact_position: val('contact_position'),
      contact_phone: joinPhone(el('phonePre').value, val('phone')),
      contact_email: val('contact_email'),
      contact_whatsapp: joinPhone(el('waPre').value, val('wa')),
      website_url: val('website_url'),
      website_status: el('website_status').value,
    };
  }
  function check(b) {
    const e = {};
    if (!b.company_name) e.company_name = REQUIRED;
    if (!b.sector) e.sector = REQUIRED;
    if (!b.city) e.city = REQUIRED;
    if (!val('phone')) e.phone = REQUIRED;
    else if (badPhone(val('phone'))) e.phone = 'Numéro de téléphone invalide';
    if (b.contact_email && !/^\S+@\S+\.\S+$/.test(b.contact_email)) e.contact_email = 'Adresse e-mail invalide';
    if (val('wa') && badPhone(val('wa'))) e.wa = 'Numéro WhatsApp invalide';
    if (b.website_url && !safeUrl(b.website_url)) e.website_url = 'Adresse du site invalide';
    return e;
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    errBox.hidden = true;
    clearErrs();
    const body = collect();
    const errs = check(body);
    const order = ['company_name', 'sector', 'city', 'phone', 'contact_email', 'wa', 'website_url'];
    const first = order.find((k) => errs[k]);
    if (first) {
      Object.entries(errs).forEach(([k, m]) => setErr(k, m));
      const target = first === 'sector' && !sectorOther.hidden ? sectorOther : el(first);
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.focus({ preventScroll: true });
      return;
    }
    if (admin) {
      const checked = form.querySelector('input[name="qual"]:checked');
      body.qualification_status = checked ? checked.value : 'A_VERIFIER';
      body.owner_id = el('owner').value;
    }
    if (!id) body.observation = val('observation');
    if (!id) {
      try {
        const ph = joinPhone(el('phonePre').value, val('phone'));
        const phone = ph.split('').filter((c) => c >= '0' && c <= '9').length >= 8 ? ph : '';
        const r = await api.prospects.duplicates(phone, undefined, body.company_name, body.city);
        const list = (r && r.duplicates) || [];
        if (list.length) {
          const mine = list.filter((d) => d.mine);
          const detail = mine.length ? ' : ' + mine.map((d) => '« ' + d.company_name + ' »' + (d.city ? ' (' + d.city + ')' : '') + (d.owner_name ? ', fiche de ' + d.owner_name : '')).join(' ; ') : '';
          const ok = await confirmDialog('Une entreprise comme celle-ci existe déjà' + detail + '. Voulez-vous quand même l’enregistrer ?', 'Enregistrer quand même');
          if (!ok) return;
        }
      } catch (e) { /* la vérification ne doit jamais empêcher l'enregistrement */ }
    }
    submitBtn.disabled = true;
    submitBtn.textContent = 'Enregistrement…';
    try {
      const saved = id ? await api.prospects.update(id, body) : await api.prospects.create(body);
      toast(id ? 'Prospect modifié' : 'Prospect créé');
      location.hash = `#/prospects/${saved.id}`;
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
      errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      submitBtn.disabled = false;
      submitBtn.textContent = label;
    }
  });
}
