import { api, session } from '../api.js';
import { esc, APP_NAME } from '../utils.js';

const svg = (d) =>
  `<svg class="lg-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MAIL = svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>');
const LOCK = svg('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>');
const EYE = svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>');
const EYE_OFF = svg('<path d="M17.94 17.94A10.9 10.9 0 0 1 12 19c-6.5 0-10-7-10-7a18 18 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.1 9.1 0 0 1 12 5c6.5 0 10 7 10 7a18 18 0 0 1-2.16 3.19"/><path d="M1 1l22 22"/>');

// "2A SIDOF SERVICES" -> "2A SIDOF" + "SERVICES"
const words = APP_NAME.split(' ');
const NAME_LAST = words.pop();
const NAME_MAIN = words.join(' ');

export function renderLogin(root, onDone) {
  document.title = `Connexion · ${APP_NAME}`;
  root.innerHTML = `
    <div class="lg">
      <aside class="lg-brand">
        <h1 class="lg-name"><span>${esc(NAME_MAIN)}</span> <span class="lg-accent">${esc(NAME_LAST)}</span></h1>
        <p class="lg-tagline">Gérez vos prospects<br>en toute simplicité</p>
      </aside>

      <main class="lg-panel">
        <div class="lg-card">
          <h2>Connexion</h2>
          <p class="lg-sub">Accédez à votre espace</p>

          <form id="lgForm" novalidate>
            <div id="lgError" aria-live="polite"></div>

            <div class="lg-field">
              <label for="lgEmail">Adresse e-mail</label>
              <div class="lg-input">
                ${MAIL}
                <input id="lgEmail" type="email" autocomplete="username" inputmode="email" placeholder="prenom.nom@entreprise.fr" required>
              </div>
            </div>

            <div class="lg-field">
              <label for="lgPwd">Mot de passe</label>
              <div class="lg-input">
                ${LOCK}
                <input id="lgPwd" type="password" autocomplete="current-password" placeholder="Votre mot de passe" required>
                <button type="button" class="lg-eye" id="lgEye" aria-label="Afficher le mot de passe" aria-pressed="false">${EYE}</button>
              </div>
            </div>

            <button class="lg-submit" id="lgSubmit" type="submit">Se connecter</button>
          </form>

        </div>
        <footer class="lg-foot">© ${new Date().getFullYear()} ${esc(APP_NAME)}</footer>
      </main>
    </div>`;



  const form = root.querySelector('#lgForm');
  const emailEl = root.querySelector('#lgEmail');
  const pwdEl = root.querySelector('#lgPwd');
  const eye = root.querySelector('#lgEye');
  const btn = root.querySelector('#lgSubmit');
  const errBox = root.querySelector('#lgError');

  const showError = (msg) => { errBox.innerHTML = `<div class="lg-error" role="alert">${esc(msg)}</div>`; };

  eye.addEventListener('click', () => {
    const show = pwdEl.type === 'password';
    pwdEl.type = show ? 'text' : 'password';
    eye.innerHTML = show ? EYE_OFF : EYE;
    eye.setAttribute('aria-pressed', String(show));
    eye.setAttribute('aria-label', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.innerHTML = '';
    const email = emailEl.value.trim();
    const password = pwdEl.value;
    if (!email || !password) {
      showError('Saisissez votre adresse e-mail et votre mot de passe.');
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Connexion…';
    try {
      const r = await api.login(email, password);
      session.save(r.token, r.user || {});
      if (!r.user) {
        const me = await api.me();
        session.save(r.token, me.user || me);
      }
      onDone();
    } catch (err) {
      showError(err.message);
      btn.disabled = false;
      btn.textContent = 'Se connecter';
    }
  });

  emailEl.focus();
}
