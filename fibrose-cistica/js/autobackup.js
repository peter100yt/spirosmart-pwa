// Backup automático: configuração (só administradores) e script que guarda as cópias no Google Drive.
import { html, useState, useEffect } from '../vendor/preact-htm.module.js';
import { SUPABASE } from './config.js';
import { Icon, openModal, confirmDialog, tentar } from './ui.js';
import { chamar } from './auth.js';
import { FormSenha } from './login.js';
import { prepararChave } from './backup.js';

const DIA = 864e5;
let estado = null; // null = ainda não se sabe
const ouvintes = new Set();
export async function consultarCopia() {
  estado = await chamar('estado_copia');
  for (const f of ouvintes) f();
}
export function useCopia() {
  const [, forcar] = useState(0);
  useEffect(() => {
    const f = () => forcar((x) => x + 1);
    ouvintes.add(f);
    consultarCopia().catch(() => {});
    return () => ouvintes.delete(f);
  }, []);
  return estado;
}
/** desconhecido | desligada | aguardando | em-dia | parada */
export function situacao(c, agora = Date.now()) {
  if (!c) return 'desconhecido';
  if (!c.ligada) return 'desligada';
  const parada = agora - Date.parse(c.salvo_em || c.criado_em) > 2 * DIA;
  return parada ? 'parada' : c.salvo_em ? 'em-dia' : 'aguardando';
}

export const scriptDrive = (endereco, token) => `// FibroSmart: guarda uma cópia criptografada por dia no seu Google Drive.
// Não compartilhe este script: ele contém o código que autoriza baixar as cópias.
const ENDERECO = '${endereco}';
const TOKEN = '${token}';
const PASTA = 'FibroSmart - backups';
const NOME = /^(?:fibrosmart|registro-fc)-(\\d{4}-\\d{2})-\\d{2}-\\d{4}\\.json$/;

// Rode esta função uma vez: ela faz o primeiro backup e agenda os próximos.
function instalar() {
  fazerBackup();
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (t.getHandlerFunction() === 'fazerBackup') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('fazerBackup').timeBased().everyDays(1).atHour(3).create();
  console.log('PRONTO. O primeiro backup está no seu Drive e os próximos serão diários.');
}

function fazerBackup() {
  const texto = chamar('gerar');
  const copia = JSON.parse(texto);
  if (copia.format !== 'registro-fc-backup' || !copia.encrypted || !copia.data) throw new Error('O servidor não devolveu um backup válido.');
  const pasta = abrirPasta();
  const nome = 'fibrosmart-' + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd-HHmm') + '.json';
  const arquivo = pasta.createFile(nome, texto, 'application/json');
  if (arquivo.getBlob().getDataAsString() !== texto) throw new Error('O arquivo não foi gravado por inteiro no Drive.');
  chamar('confirmar');
  limparAntigos(pasta);
  console.log('Backup guardado: ' + nome);
}

function chamar(acao) {
  let erro = '';
  for (let i = 0; i < 3; i++) {
    if (i) Utilities.sleep(20000);
    try {
      const r = UrlFetchApp.fetch(ENDERECO, {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        payload: JSON.stringify({ acao: acao, token: TOKEN }),
      });
      if (r.getResponseCode() === 200) return r.getContentText('UTF-8');
      erro = 'resposta ' + r.getResponseCode();
      if (r.getResponseCode() === 401) { erro = 'este script foi substituído ou desligado no FibroSmart'; break; }
    } catch (e) { erro = e.message; }
  }
  throw new Error('Backup do FibroSmart não concluído: ' + erro + '.');
}

function abrirPasta() {
  const guardado = PropertiesService.getScriptProperties();
  const id = guardado.getProperty('pasta');
  if (id) {
    try {
      const p = DriveApp.getFolderById(id);
      if (!p.isTrashed()) return p;
    } catch (e) { /* pasta apagada: cria outra */ }
  }
  const nova = DriveApp.createFolder(PASTA);
  guardado.setProperty('pasta', nova.getId());
  return nova;
}

// Mantém as 30 cópias mais recentes e uma por mês dos 12 meses anteriores; as outras vão para a lixeira.
function limparAntigos(pasta) {
  const copias = [];
  const it = pasta.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (NOME.test(f.getName())) copias.push(f);
  }
  const data = (f) => f.getName().slice(-20); // aaaa-mm-dd-hhmm.json, igual nos nomes antigo e novo
  copias.sort((a, b) => (data(a) < data(b) ? 1 : -1));
  const meses = {};
  copias.slice(30).forEach((f) => {
    const mes = f.getName().match(NOME)[1];
    if (!meses[mes] && Object.keys(meses).length < 12) meses[mes] = true;
    else f.setTrashed(true);
  });
}
`;

const cabeca = (titulo, close) => html`<div class="modal-head"><h2>${titulo}</h2><button type="button" class="icon-btn" aria-label="Fechar" onClick=${close}><${Icon} name="x" /></button></div>`;

function ScriptPronto({ close, script }) {
  const [ok, setOk] = useState(false);
  const copiar = async () => {
    try { await navigator.clipboard.writeText(script); } catch { document.getElementById('script-drive').select(); document.execCommand('copy'); }
    setOk(true);
  };
  return html`<div class="modal-form">
    ${cabeca('Ligar ao Google Drive', close)}
    <div class="modal-body stack">
      <ol class="passos">
        <li>Copie o script abaixo. <b>Ele só aparece agora</b> e não deve ser compartilhado.</li>
        <li>Abra <a href="https://script.google.com/create" target="_blank" rel="noopener">script.google.com</a> com a conta Google que vai guardar as cópias, apague o que estiver escrito e cole.</li>
        <li>Clique em <b>Salvar</b> (disquete) e depois em <b>Executar</b>, com a função <b>instalar</b> selecionada.</li>
        <li>Autorize o acesso ao Drive. O Google avisa que o app não foi verificado, porque o script é seu: escolha <b>Avançado</b> e depois <b>Acessar</b>.</li>
        <li>Quando aparecer <b>PRONTO</b>, volte aqui e confira o horário do último backup.</li>
      </ol>
      <textarea id="script-drive" class="input codigo" readonly rows="7" aria-label="Script do Google" onFocus=${(e) => e.target.select()} value=${script}></textarea>
    </div>
    <div class="modal-foot"><span class="spacer"></span><button class="btn" onClick=${close}>Fechar</button>
      <button class="btn btn-primary" autofocus onClick=${copiar}><${Icon} name=${ok ? 'check' : 'clipboard'} size=${16} /> ${ok ? 'Copiado' : 'Copiar script'}</button></div>
  </div>`;
}

function configurar(refazendo) {
  openModal((close) => html`<div class="modal-form">${cabeca('Senha das cópias', close)}
    <div class="modal-body stack">
      <p>As cópias são criptografadas com esta senha, que não fica guardada em nenhum lugar. <b>Sem ela, não é possível restaurar os dados.</b> Anote em local seguro e use uma diferente da senha de entrada.</p>
      ${refazendo && html`<p class="hint">O script atual deixa de funcionar e as cópias antigas continuam abrindo com a senha antiga.</p>`}
      <${FormSenha} botao="Continuar" aoSalvar=${async (senha) => {
        try {
          const { sal, iteracoes, chave } = await prepararChave(senha);
          const token = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join('');
          const resumo = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
          await chamar('configurar_copia', { p_sal: sal, p_iteracoes: iteracoes, p_chave: chave, p_token_hash: [...new Uint8Array(resumo)].map((x) => x.toString(16).padStart(2, '0')).join('') });
          close();
          openModal((fechar) => html`<${ScriptPronto} close=${fechar} script=${scriptDrive(`${SUPABASE.url}/functions/v1/backup`, token)} />`, { size: 'md' });
          consultarCopia().catch(() => {});
          return null;
        } catch (e) { return e.message; }
      }} />
    </div></div>`, { size: 'sm' });
}

const quando = (d) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function BackupAutomatico() {
  const c = useCopia();
  const s = situacao(c);
  const desligar = async () => {
    if (!(await confirmDialog({ title: 'Desligar o backup automático', message: 'O script para de receber cópias novas. As que já estão no Google Drive continuam lá.\n\nPara o Google não avisar sobre falhas, apague também o script em script.google.com.', confirm: 'Desligar', danger: true }))) return;
    await tentar(async () => { await chamar('desligar_copia'); await consultarCopia(); }, 'Backup automático desligado.');
  };
  return html`<section class="card" id="copia-automatica">
    <div class="card-head"><h3><${Icon} name="refresh" size=${17} /> Backup automático</h3>
      ${s === 'em-dia' && html`<span class="badge badge-ok">em dia</span>`}${s === 'aguardando' && html`<span class="badge badge-warn">aguardando o primeiro</span>`}${s === 'parada' && html`<span class="badge badge-warn">parado</span>`}</div>
    <p>Uma cópia criptografada por dia no Google Drive, sem depender de ninguém lembrar.</p>
    ${c?.salvo_em && html`<p class="muted small">Última cópia: ${quando(c.salvo_em)}, com ${c.salvo_n.patients} paciente${c.salvo_n.patients === 1 ? '' : 's'} e ${c.salvo_n.records} registro${c.salvo_n.records === 1 ? '' : 's'}.</p>`}
    ${s === 'aguardando' && html`<p class="muted small">Falta executar o script no Google. Se você não o copiou, configure de novo.</p>`}
    ${s === 'parada' && html`<p class="hint warn">Nenhuma cópia chegou nos últimos 2 dias. Abra script.google.com e veja o erro em Execuções, ou configure de novo.</p>`}
    <div class="row-actions">
      ${c?.ligada ? html`<button class="btn" onClick=${() => configurar(true)}>Configurar de novo</button><button class="btn btn-ghost-danger" onClick=${desligar}>Desligar</button>`
        : html`<button class="btn btn-primary" disabled=${!c} onClick=${() => configurar(false)}>Configurar</button>`}
    </div>
  </section>`;
}
