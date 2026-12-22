// Telas de acesso: login (#/login), criação de senha por link (#/acesso/...) e avisos de acesso.
import { html, useState, useEffect, useRef } from '../vendor/preact-htm.module.js';
import { Icon } from './ui.js';
import { comLogin, entrar, sair, iniciar, definirSenha, useAuth } from './auth.js';
import { navigate } from './router.js';

export const SENHA_MIN = 10;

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

/** painel da marca + área de conteúdo, comum a todas as telas de acesso */
function Moldura({ children }) {
  return html`<div class="login">
    <aside class="login-brand">
      <div class="login-logo">
        <svg width="36" height="36" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#fff" /><path d="M15 8c-3 0-6 4-6 10 0 3 1.4 5 3.5 5 2 0 2.5-1.7 2.5-4V8zM17 8c3 0 6 4 6 10 0 3-1.4 5-3.5 5-2 0-2.5-1.7-2.5-4V8z" fill="var(--login-panel)" /></svg>
        <span>Registro FC</span>
      </div>
      <${FlowVolume} />
      <p class="login-tag">Acompanhamento de pacientes com fibrose cística</p>
    </aside>
    <main class="login-main">${children}<p class="login-foot">Acesso restrito à equipe autorizada.</p></main>
  </div>`;
}

/** campo com rótulo e erro; senha ganha o botão de mostrar/ocultar */
export function CampoAcesso({ id, label, erro, dica, valor, aoMudar, tipo = 'text', foco, ...resto }) {
  const [ver, setVer] = useState(false);
  const ref = useRef(null);
  // foca só com mouse; no celular o teclado cobriria a tela
  useEffect(() => { if (foco && window.matchMedia('(pointer: fine)').matches) ref.current?.focus(); }, []);
  const senha = tipo === 'password';
  const campo = html`<input ref=${ref} id=${id} class="input" type=${senha && ver ? 'text' : tipo} value=${valor} onInput=${(e) => aoMudar(e.target.value)}
    aria-invalid=${erro ? 'true' : null} aria-describedby=${erro || dica ? `${id}-msg` : null} ...${resto} />`;
  return html`<div class=${'field' + (erro ? ' has-error' : '')}>
    <label class="field-label" for=${id}>${label}</label>
    ${senha ? html`<div class="login-pass">${campo}
      <button type="button" class="icon-btn" aria-label=${ver ? 'Ocultar senha' : 'Mostrar senha'} title=${ver ? 'Ocultar senha' : 'Mostrar senha'} onClick=${() => setVer(!ver)}><${Icon} name=${ver ? 'eyeOff' : 'eye'} /></button></div>` : campo}
    ${(erro || dica) && html`<span class="hint" id=${`${id}-msg`}>${erro || dica}</span>`}
  </div>`;
}

export const emailValido = (e) => /^\S+@\S+\.\S+$/.test(e.trim());

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [manter, setManter] = useState(false);
  const [errors, setErrors] = useState({});
  const [aviso, setAviso] = useState('');
  const [enviando, setEnviando] = useState(false);
  const limpar = () => { setAviso(''); setErrors({}); };

  const submit = async (e) => {
    e.preventDefault();
    if (enviando) return;
    const errs = {};
    if (!emailValido(email)) errs.email = email.trim() ? 'Confira o formato do e-mail.' : 'Informe seu e-mail.';
    if (!senha) errs.senha = 'Informe sua senha.';
    setErrors(errs);
    setAviso('');
    if (Object.keys(errs).length) return;
    if (!comLogin) { setAviso('O login ainda não está ativo. Esta é a prévia visual da página.'); return; }
    setEnviando(true);
    let falha;
    try { falha = await entrar(email, senha, manter); } catch { falha = 'Não foi possível entrar. Tente de novo em instantes.'; }
    if (falha) { setErrors({ geral: falha }); setSenha(''); setEnviando(false); } // ao entrar, a tela é trocada
  };

  return html`<${Moldura}>
    <form class="login-form" onSubmit=${submit} noValidate>
      <h1>Entrar</h1>
      <p class="login-sub">Use o e-mail cadastrado pelo serviço.</p>
      <${CampoAcesso} id="login-email" label="E-mail" tipo="email" foco=${true} valor=${email} aoMudar=${(v) => { setEmail(v); limpar(); }} erro=${errors.email} inputmode="email" autocomplete="username" autocapitalize="none" spellcheck=${false} />
      <${CampoAcesso} id="login-senha" label="Senha" tipo="password" valor=${senha} aoMudar=${(v) => { setSenha(v); limpar(); }} erro=${errors.senha} autocomplete="current-password" />
      <div class="login-row">
        <label class="toggle"><input type="checkbox" checked=${manter} onChange=${(e) => setManter(e.target.checked)} /> Manter conectado</label>
        <button type="button" class="link-btn" onClick=${() => { setErrors({}); setAviso('Peça ao administrador do sistema um link para criar uma nova senha.'); }}>Esqueci minha senha</button>
      </div>
      <button type="submit" class="btn btn-primary btn-lg login-submit" disabled=${enviando}>${enviando ? 'Entrando…' : 'Entrar'}</button>
      <div role="alert">${errors.geral && html`<p class="login-note is-error"><${Icon} name="alert" size=${16} /><span>${errors.geral}</span></p>`}</div>
      <div role="status">${aviso && html`<p class="login-note"><${Icon} name="lock" size=${16} /><span>${aviso}</span></p>`}</div>
    </form>
  </${Moldura}>`;
}

/** campos "nova senha" + "repita", usados no link de acesso e na troca de senha */
export function FormSenha({ aoSalvar, botao }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [errors, setErrors] = useState({});
  const [enviando, setEnviando] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (enviando) return;
    const errs = {};
    if (a.length < SENHA_MIN) errs.a = `Use pelo menos ${SENHA_MIN} caracteres.`;
    else if (a !== b) errs.b = 'As senhas não são iguais.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setEnviando(true);
    let falha;
    try { falha = await aoSalvar(a); } catch { falha = 'Não foi possível salvar. Tente de novo em instantes.'; }
    if (falha) { setErrors({ geral: falha }); setEnviando(false); }
  };
  return html`<form class="login-fields" onSubmit=${submit} noValidate>
    <${CampoAcesso} id="nova-senha" label="Nova senha" tipo="password" foco=${true} valor=${a} aoMudar=${(v) => { setA(v); setErrors({}); }} erro=${errors.a} dica=${`Pelo menos ${SENHA_MIN} caracteres.`} autocomplete="new-password" />
    <${CampoAcesso} id="repetir-senha" label="Repita a senha" tipo="password" valor=${b} aoMudar=${(v) => { setB(v); setErrors({}); }} erro=${errors.b} autocomplete="new-password" />
    <button type="submit" class="btn btn-primary btn-lg login-submit" disabled=${enviando}>${enviando ? 'Salvando…' : botao}</button>
    <div role="alert">${errors.geral && html`<p class="login-note is-error"><${Icon} name="alert" size=${16} /><span>${errors.geral}</span></p>`}</div>
  </form>`;
}

/** #/acesso/convite/<código> ou #/acesso/senha/<código> */
export function AcessoPage({ tipo, codigo }) {
  const convite = tipo === 'convite';
  const salvar = async (senha) => {
    const falha = await definirSenha(senha, convite ? 'invite' : 'recovery', codigo);
    if (!falha) navigate('/');
    return falha;
  };
  return html`<${Moldura}><div class="login-form">
    <h1>${convite ? 'Crie sua senha' : 'Nova senha'}</h1>
    <p class="login-sub">${convite ? 'Ela será usada com seu e-mail para entrar no Registro FC.' : 'A senha anterior deixa de valer.'}</p>
    <${FormSenha} aoSalvar=${salvar} botao=${convite ? 'Criar senha e entrar' : 'Salvar e entrar'} />
  </div></${Moldura}>`;
}

/** conta sem perfil ativo na equipe, ou servidor indisponível */
export function AvisoAcesso() {
  const { fase, erro, usuario } = useAuth();
  const semAcesso = fase === 'sem-acesso';
  return html`<${Moldura}><div class="login-form">
    <h1>${semAcesso ? 'Sem acesso' : 'Sem conexão'}</h1>
    <p class="login-sub">${semAcesso ? `A conta ${usuario?.email || ''} não está liberada para o Registro FC. Fale com o administrador do sistema.` : erro}</p>
    ${!semAcesso && html`<button class="btn btn-primary btn-lg login-submit" onClick=${iniciar}>Tentar de novo</button>`}
    ${usuario || semAcesso ? html`<button class="btn btn-lg login-submit" onClick=${sair}>Sair desta conta</button>` : ''}
  </div></${Moldura}>`;
}
