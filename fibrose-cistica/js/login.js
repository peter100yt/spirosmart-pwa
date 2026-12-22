// Página de login (#/login) — somente a parte visual.
// Ainda não há autenticação: a página não protege o sistema nem envia ou guarda o que é digitado.
import { html, useState, useEffect, useRef } from '../vendor/preact-htm.module.js';
import { Icon } from './ui.js';

/** curva fluxo-volume (espirometria) usada como ilustração do painel */
function FlowVolume() {
  return html`<svg class="login-curve" viewBox="0 0 560 420" fill="none" aria-hidden="true">
    <g class="lc-grid">
      <path d="M60 20V400M160 20V400M260 20V400M360 20V400M460 20V400" />
      <path d="M20 60H540M20 140H540M20 300H540M20 380H540" />
    </g>
    <path class="lc-axis" d="M20 220H540M60 20V400" />
    <path class="lc-ref" d="M60 220C68 120 84 44 112 38C150 32 330 150 480 220C462 330 372 384 270 384C160 384 78 330 60 220Z" />
    <path class="lc-main" pathLength="1" d="M60 220C67 138 82 84 106 78C136 72 214 178 420 220C404 310 330 350 246 350C150 350 74 306 60 220Z" />
  </svg>`;
}

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [ver, setVer] = useState(false);
  const [errors, setErrors] = useState({});
  const [aviso, setAviso] = useState(false);
  const first = useRef(null);
  // foca o e-mail só com mouse; no celular o teclado cobriria a tela
  useEffect(() => { if (window.matchMedia('(pointer: fine)').matches) first.current?.focus(); }, []);

  const submit = (e) => {
    e.preventDefault();
    const errs = {};
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) errs.email = email.trim() ? 'Confira o formato do e-mail.' : 'Informe seu e-mail.';
    if (!senha) errs.senha = 'Informe sua senha.';
    setErrors(errs);
    // ponto de integração: chamar aqui o serviço de autenticação
    setAviso(!Object.keys(errs).length);
  };

  return html`<div class="login">
    <aside class="login-brand">
      <div class="login-logo">
        <svg width="36" height="36" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#fff" /><path d="M15 8c-3 0-6 4-6 10 0 3 1.4 5 3.5 5 2 0 2.5-1.7 2.5-4V8zM17 8c3 0 6 4 6 10 0 3-1.4 5-3.5 5-2 0-2.5-1.7-2.5-4V8z" fill="var(--login-panel)" /></svg>
        <span>Registro FC</span>
      </div>
      <${FlowVolume} />
      <p class="login-tag">Acompanhamento de pacientes com fibrose cística</p>
    </aside>

    <main class="login-main">
      <form class="login-form" onSubmit=${submit} noValidate>
        <h1>Entrar</h1>
        <p class="login-sub">Use o e-mail cadastrado pelo serviço.</p>

        <div class=${'field' + (errors.email ? ' has-error' : '')}>
          <label class="field-label" for="login-email">E-mail</label>
          <input ref=${first} id="login-email" class="input" type="email" inputmode="email" autocomplete="username" autocapitalize="none" spellcheck=${false}
            value=${email} onInput=${(e) => { setEmail(e.target.value); setAviso(false); }} aria-invalid=${errors.email ? 'true' : null} aria-describedby=${errors.email ? 'login-email-erro' : null} />
          ${errors.email && html`<span class="hint" id="login-email-erro">${errors.email}</span>`}
        </div>

        <div class=${'field' + (errors.senha ? ' has-error' : '')}>
          <label class="field-label" for="login-senha">Senha</label>
          <div class="login-pass">
            <input id="login-senha" class="input" type=${ver ? 'text' : 'password'} autocomplete="current-password"
              value=${senha} onInput=${(e) => { setSenha(e.target.value); setAviso(false); }} aria-invalid=${errors.senha ? 'true' : null} aria-describedby=${errors.senha ? 'login-senha-erro' : null} />
            <button type="button" class="icon-btn" aria-label=${ver ? 'Ocultar senha' : 'Mostrar senha'} title=${ver ? 'Ocultar senha' : 'Mostrar senha'} onClick=${() => setVer(!ver)}><${Icon} name=${ver ? 'eyeOff' : 'eye'} /></button>
          </div>
          ${errors.senha && html`<span class="hint" id="login-senha-erro">${errors.senha}</span>`}
        </div>

        <div class="login-row">
          <label class="toggle"><input type="checkbox" /> Manter conectado</label>
          <button type="button" class="link-btn" onClick=${() => setAviso(true)}>Esqueci minha senha</button>
        </div>

        <button type="submit" class="btn btn-primary btn-lg login-submit">Entrar</button>
        <div role="status">${aviso && html`<p class="login-note"><${Icon} name="lock" size=${16} /><span>O login ainda não está ativo. Esta é a prévia visual da página.</span></p>`}</div>
      </form>
      <p class="login-foot">Acesso restrito à equipe autorizada.</p>
    </main>
  </div>`;
}
