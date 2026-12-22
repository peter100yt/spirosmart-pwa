// Ponto de entrada: barra superior, rotas e inicialização.
import { html, render, useEffect, useState } from '../vendor/preact-htm.module.js';
import * as db from './db.js';
import { useRoute } from './router.js';
import { Icon, ModalHost, toast } from './ui.js';
import { PatientList, ReportPage, DataPage } from './pages.js';
import { DashboardPage } from './dashboard.js';
import { PatientPage } from './patient.js';
import { LoginPage, AcessoPage, AvisoAcesso } from './login.js';
import { EquipePage, ContaMenu, DadosLocais } from './team.js';
import { comLogin, iniciar, useAuth, ehAdmin } from './auth.js';
import { useCopia, consultarCopia, situacao } from './autobackup.js';

const WEEK = 7 * 864e5;

function needsBackup(copia) {
  const { meta, patients } = db.store;
  if (!patients.size || !ehAdmin()) return false; // com login, o backup fica a cargo do administrador
  if (copia === 'em-dia' || (comLogin && copia === 'desconhecido')) return false;
  if (copia === 'parada') return true;
  if (!meta.lastBackup) return true;
  return (meta.lastChange || 0) > meta.lastBackup && Date.now() - meta.lastBackup > WEEK;
}

/** aviso na barra; com login, considera também o backup automático */
function AvisoBackup({ copia }) {
  if (!needsBackup(copia)) return null;
  const texto = copia === 'parada' ? 'Backup automático parado' : 'Backup pendente';
  return html`<a class="backup-pill" href="#/dados" title=${copia === 'parada' ? 'Nenhuma cópia nova nos últimos 2 dias' : 'Há alterações sem backup'}><${Icon} name="alert" size=${15} /><span>${texto}</span></a>`;
}
const AvisoBackupServidor = () => html`<${AvisoBackup} copia=${situacao(useCopia())} />`;

function TopBar({ route }) {
  const a = route.parts[0];
  const link = (href, label, icon, on) => html`<a class=${'nav-link' + (on ? ' on' : '')} href=${href} aria-current=${on ? 'page' : null}><${Icon} name=${icon} size=${17} /><span>${label}</span></a>`;
  return html`<header class="topbar">
    <div class="topbar-in">
      <a class="brand" href="#/" aria-label="FibroSmart — início">
        <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="var(--primary)"/><path d="M15 8c-3 0-6 4-6 10 0 3 1.4 5 3.5 5 2 0 2.5-1.7 2.5-4V8zM17 8c3 0 6 4 6 10 0 3-1.4 5-3.5 5-2 0-2.5-1.7-2.5-4V8z" fill="#fff"/></svg>
        <span class="brand-t">FibroSmart</span>
      </a>
      <nav class="nav">
        ${link('#/', 'Painel', 'dash', !a)}
        ${link('#/pacientes', 'Pacientes', 'users', a === 'pacientes' || a === 'p')}
        ${link('#/relatorio', 'Relatório anual', 'report', a === 'relatorio')}
        ${link('#/dados', 'Dados e backup', 'db', a === 'dados')}
        ${comLogin && ehAdmin() && link('#/equipe', 'Equipe', 'shield', a === 'equipe')}
      </nav>
      ${!comLogin ? html`<${AvisoBackup} />` : ehAdmin() && html`<${AvisoBackupServidor} />`}
      ${comLogin && html`<${ContaMenu} />`}
    </div>
  </header>`;
}

function App() {
  const [, setRev] = useState(0);
  const [error, setError] = useState(null);
  const route = useRoute();
  const auth = useAuth();
  useEffect(() => {
    const unsub = db.subscribe(setRev);
    if (comLogin) iniciar(); else db.load().catch((e) => setError(e));
    return unsub;
  }, []);
  // com login configurado, nada do sistema aparece antes de entrar
  if (comLogin) {
    if (auth.fase === 'carregando') return html`<div class="loading">Carregando…</div>`;
    if (route.parts[0] === 'acesso' && route.parts[2]) return html`<${AcessoPage} key=${route.parts[2]} tipo=${route.parts[1]} codigo=${route.parts[2]} />`;
    if (auth.fase === 'fora') return html`<${LoginPage} />`;
    if (auth.fase !== 'dentro') return html`<${AvisoAcesso} />`;
  } else if (route.parts[0] === 'login') return html`<${LoginPage} />`;
  if (error) {
    return html`<div class="page"><div class="empty"><h3>Não foi possível abrir o banco de dados local</h3><p class="muted">${String(error.message || error)}</p>
      <p class="muted small">Verifique se o navegador não está em modo privativo/anônimo e se o armazenamento de sites está permitido.</p></div></div>`;
  }
  if (!db.store.ready) return html`<div class="loading">Carregando…</div>`;
  const [a, b, c] = route.parts;
  let page;
  if (!a) page = html`<${DashboardPage} />`;
  else if (a === 'pacientes') page = html`<${PatientList} />`;
  else if (a === 'p' && b) page = html`<${PatientPage} id=${b} tab=${c} key=${b} />`;
  else if (a === 'relatorio') page = html`<${ReportPage} />`;
  else if (a === 'dados') page = html`<${DataPage} />`;
  else if (a === 'equipe' && comLogin && ehAdmin()) page = html`<${EquipePage} />`;
  else page = html`<${DashboardPage} />`;
  return html`<${TopBar} route=${route} /><main id="main">${comLogin && html`<${DadosLocais} />`}${page}</main><${ModalHost} />`;
}

// O sistema mudou de endereço. Quem ainda tem pacientes só neste navegador continua aqui até enviá-los ao
// servidor, porque o endereço novo não enxerga esses dados.
const NOVO_ENDERECO = 'https://fibrosmart.pages.dev/';
async function mudouDeEndereco() {
  if (location.hostname !== 'peter100yt.github.io') return false;
  try {
    if ((await db.lerLocal()).patients.length) return false;
  } catch { return false; }
  location.replace(NOVO_ENDERECO + location.hash);
  return true;
}
mudouDeEndereco().then((mudou) => { if (!mudou) render(html`<${App} />`, document.getElementById('app')); });

// com servidor: traz as alterações da equipe ao voltar para a aba e a cada 2 minutos
if (comLogin) {
  const atualizar = () => {
    if (document.visibilityState !== 'visible') return;
    db.sync().catch(() => {});
    if (db.store.ready && ehAdmin()) consultarCopia().catch(() => {});
  };
  document.addEventListener('visibilitychange', atualizar);
  setInterval(atualizar, 2 * 60 * 1000);
}

// --------------------------------------------------- service worker (offline) ----
let updateRequested = false;
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      const offer = (w) => toast('Nova versão do FibroSmart disponível.', { action: 'Atualizar', onAction: () => { updateRequested = true; w.postMessage('skipWaiting'); }, timeout: 0 });
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
      });
    }).catch(() => {});
    // recarrega apenas quando o usuário aceitou a atualização (não na 1ª instalação)
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (updateRequested) { updateRequested = false; location.reload(); } });
  });
}
