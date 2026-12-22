// Equipe (#/equipe, só administradores), menu da conta e envio dos dados que estavam só neste navegador.
import { html, useState, useEffect } from '../vendor/preact-htm.module.js';
import * as db from './db.js';
import { Icon, toast, openModal, confirmDialog, tentar } from './ui.js';
import { useAuth, podeEditar, sair, definirSenha, listarEquipe, alterarMembro, gerarLink } from './auth.js';
import { CampoAcesso, FormSenha, emailValido } from './login.js';
import { patientKey, planRecords } from './xlsx-import.js';

export const PAPEIS = {
  admin: { label: 'Administrador', desc: 'Edita os dados e gerencia a equipe' },
  editor: { label: 'Editor', desc: 'Consulta, registra, edita e exclui' },
  leitor: { label: 'Só consulta', desc: 'Vê tudo, mas não altera nada' },
};

function LinkGerado({ close, link, nome, convite }) {
  const [ok, setOk] = useState(false);
  const copiar = async () => {
    try { await navigator.clipboard.writeText(link); } catch { document.getElementById('link-acesso').select(); document.execCommand('copy'); }
    setOk(true);
  };
  return html`<div class="modal-form">
    <div class="modal-head"><h2>${convite ? 'Convite criado' : 'Link de nova senha'}</h2><button type="button" class="icon-btn" aria-label="Fechar" onClick=${close}><${Icon} name="x" /></button></div>
    <div class="modal-body stack">
      <p>Envie este link para <b>${nome}</b> por um canal seguro (WhatsApp ou e-mail pessoal). Ao abrir, a pessoa cria a própria senha.</p>
      <div class="copy-row"><input id="link-acesso" class="input" readonly value=${link} aria-label="Link de acesso" onFocus=${(e) => e.target.select()} />
        <button class="btn btn-primary" autofocus onClick=${copiar}><${Icon} name=${ok ? 'check' : 'clipboard'} size=${16} /> ${ok ? 'Copiado' : 'Copiar'}</button></div>
      <p class="hint">Funciona uma única vez e vale por tempo limitado (1 hora, se a configuração do Supabase não foi alterada). Se expirar, gere outro em "Link de nova senha".</p>
    </div>
    <div class="modal-foot"><span class="spacer"></span><button class="btn" onClick=${close}>Fechar</button></div>
  </div>`;
}
const mostrarLink = (link, nome, convite) => openModal((close) => html`<${LinkGerado} close=${close} link=${link} nome=${nome} convite=${convite} />`, { size: 'md' });

function Convidar({ close, aoCriar }) {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [papel, setPapel] = useState('editor');
  const [errors, setErrors] = useState({});
  const [enviando, setEnviando] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (enviando) return;
    const errs = {};
    if (!nome.trim()) errs.nome = 'Informe o nome.';
    if (!emailValido(email)) errs.email = 'Confira o formato do e-mail.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setEnviando(true);
    try {
      const link = await gerarLink({ acao: 'convidar', nome, email, papel });
      close();
      aoCriar();
      mostrarLink(link, nome.trim(), true);
    } catch (x) { setErrors({ geral: x.message }); setEnviando(false); }
  };
  return html`<form class="modal-form" onSubmit=${submit} noValidate>
    <div class="modal-head"><h2>Convidar para a equipe</h2><button type="button" class="icon-btn" aria-label="Fechar" onClick=${close}><${Icon} name="x" /></button></div>
    <div class="modal-body stack">
      <${CampoAcesso} id="conv-nome" label="Nome" valor=${nome} aoMudar=${setNome} erro=${errors.nome} autocomplete="off" />
      <${CampoAcesso} id="conv-email" label="E-mail" tipo="email" valor=${email} aoMudar=${setEmail} erro=${errors.email} autocomplete="off" autocapitalize="none" />
      <fieldset class="papeis"><legend class="field-label">Perfil</legend>
        ${Object.entries(PAPEIS).map(([k, p]) => html`<label class=${'papel' + (papel === k ? ' on' : '')} key=${k}><input type="radio" name="papel" checked=${papel === k} onChange=${() => setPapel(k)} /><span><b>${p.label}</b><small>${p.desc}</small></span></label>`)}
      </fieldset>
      ${errors.geral && html`<p class="form-error" role="alert">${errors.geral}</p>`}
    </div>
    <div class="modal-foot"><span class="spacer"></span><button type="button" class="btn" onClick=${close}>Cancelar</button>
      <button type="submit" class="btn btn-primary" disabled=${enviando}>${enviando ? 'Criando…' : 'Criar convite'}</button></div>
  </form>`;
}

export function EquipePage() {
  const eu = useAuth();
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState('');
  const carregar = () => listarEquipe().then((l) => { setLista(l); setErro(''); }, (e) => setErro(e.message));
  useEffect(() => { carregar(); }, []);

  const mudarPapel = async (m, papel) => { await tentar(() => alterarMembro(m.user_id, { papel }), `${m.nome || m.email} agora é ${PAPEIS[papel].label.toLowerCase()}.`); carregar(); };
  const mudarAtivo = async (m) => {
    if (m.ativo && !(await confirmDialog({ title: 'Remover acesso', message: `${m.nome || m.email} deixa de ver o sistema imediatamente. O que já registrou continua salvo, e o acesso pode ser devolvido depois.`, confirm: 'Remover acesso', danger: true }))) return;
    await tentar(() => alterarMembro(m.user_id, { ativo: !m.ativo }), m.ativo ? 'Acesso removido.' : 'Acesso devolvido.');
    carregar();
  };
  const novaSenha = (m) => tentar(async () => mostrarLink(await gerarLink({ acao: 'nova_senha', user_id: m.user_id }), m.nome || m.email, false));

  return html`<div class="page narrow">
    <div class="page-head"><div><h1>Equipe</h1><p class="muted">Quem pode entrar no sistema e o que cada um pode fazer.</p></div>
      <div class="page-actions"><button class="btn btn-primary" onClick=${() => openModal((close) => html`<${Convidar} close=${close} aoCriar=${carregar} />`, { size: 'sm' })}><${Icon} name="plus" size=${16} /> Convidar</button></div></div>
    ${erro && html`<p class="form-error">${erro}</p>`}
    ${!lista && !erro && html`<p class="muted">Carregando…</p>`}
    ${lista && html`<ul class="equipe">${lista.map((m) => html`<li key=${m.user_id} class=${m.ativo ? '' : 'inativo'}>
      <div class="eq-nome"><b>${m.nome || m.email}</b>${m.user_id === eu.usuario?.id && html` <span class="badge">você</span>`}${!m.ativo && html` <span class="badge badge-warn">sem acesso</span>`}<small>${m.email}</small></div>
      <select class="input input-sm" aria-label=${`Perfil de ${m.nome || m.email}`} value=${m.papel} disabled=${!m.ativo} onChange=${(e) => mudarPapel(m, e.target.value)}>
        ${Object.entries(PAPEIS).map(([k, p]) => html`<option value=${k}>${p.label}</option>`)}</select>
      <div class="eq-acoes">${m.ativo && html`<button class="btn btn-sm" onClick=${() => novaSenha(m)}>Link de nova senha</button>`}
        ${m.user_id !== eu.usuario?.id && html`<button class=${'btn btn-sm' + (m.ativo ? ' btn-ghost-danger' : '')} onClick=${() => mudarAtivo(m)}>${m.ativo ? 'Remover acesso' : 'Devolver acesso'}</button>`}</div>
    </li>`)}</ul>
    <dl class="papeis-ajuda">${Object.values(PAPEIS).map((p) => html`<div><dt>${p.label}</dt><dd>${p.desc}.</dd></div>`)}</dl>`}
  </div>`;
}

// ---------------------------------------------------------- menu da conta ----
export function ContaMenu() {
  const { nome, usuario, papel } = useAuth();
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    if (!aberto) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setAberto(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [aberto]);
  const trocar = () => {
    setAberto(false);
    openModal((close) => html`<div class="modal-form"><div class="modal-head"><h2>Trocar senha</h2><button type="button" class="icon-btn" aria-label="Fechar" onClick=${close}><${Icon} name="x" /></button></div>
      <div class="modal-body"><${FormSenha} botao="Salvar nova senha" aoSalvar=${async (s) => { const f = await definirSenha(s); if (!f) { close(); toast('Senha alterada.', { kind: 'ok' }); } return f; }} /></div></div>`, { size: 'sm' });
  };
  return html`<div class="menu-wrap conta">
    <button class="btn conta-btn" aria-haspopup="menu" aria-expanded=${aberto} aria-label=${`Conta de ${nome || usuario?.email}`} onClick=${() => setAberto(!aberto)}><${Icon} name="user" size=${16} /><span>${(nome || usuario?.email || '').split(/[\s@]/)[0]}</span></button>
    ${aberto && html`<div class="menu-backdrop" onClick=${() => setAberto(false)}></div>
      <div class="menu" role="menu">
        <div class="conta-id"><b>${nome || usuario?.email}</b><small>${usuario?.email}</small><small>${PAPEIS[papel]?.label}</small></div>
        <button role="menuitem" class="menu-item" onClick=${trocar}>Trocar senha</button>
        <button role="menuitem" class="menu-item" onClick=${sair}>Sair</button>
      </div>`}
  </div>`;
}

// ------------------------------------- dados que estavam só neste navegador ----
/** junta os pacientes locais aos do servidor; o que já está no servidor prevalece */
function planoDeEnvio({ patients, records }) {
  const porChave = new Map([...db.store.patients.values()].map((p) => [patientKey(p), p]));
  return patients.map((p) => {
    const recs = records.filter((r) => r.patientId === p.id);
    const mesmo = db.store.patients.get(p.id);
    if (mesmo) return { patient: mesmo, records: recs.filter((r) => !db.store.records.has(r.id)) };
    const gemeo = porChave.get(patientKey(p));
    if (!gemeo) return { patient: p, records: recs };
    // mesmo paciente já cadastrado a partir de outro computador
    const { records: juntos } = planRecords(db.patientRecords(gemeo.id), recs.map(({ id, ...r }) => r), 'completar');
    return { patient: { ...p, ...gemeo }, records: juntos.map((r) => ({ ...r, id: r.id || db.uid(), patientId: gemeo.id })) };
  });
}

export function DadosLocais() {
  const [dados, setDados] = useState(null);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => { db.lerLocal().then((d) => setDados(d.patients.length ? d : null), () => {}); }, []);
  if (!dados) return null;
  const n = dados.patients.length, quantos = `${n} paciente${n === 1 ? '' : 's'}`;
  const enviar = async () => {
    const ok = await confirmDialog({
      title: 'Enviar para o servidor', confirm: 'Enviar',
      message: `${quantos} e ${dados.records.length} registros serão enviados para o servidor da equipe e, depois de confirmados, apagados deste navegador.\n\nO que já estiver no servidor não é sobrescrito.`,
    });
    if (!ok) return;
    setEnviando(true);
    const feito = await tentar(async () => { await db.bulkImport(planoDeEnvio(dados)); await db.apagarLocal(); }, `${quantos} no servidor. Os dados foram apagados deste navegador.`);
    setEnviando(false);
    if (feito) setDados(null);
  };
  return html`<div class="aviso-local" role="region" aria-label="Dados neste navegador"><${Icon} name="alert" size=${18} />
    <p><b>Há ${quantos} salvo${n === 1 ? '' : 's'} só neste navegador, sem proteção por senha.</b> ${podeEditar() ? 'Envie para o servidor para que a equipe veja e o login passe a protegê-los.' : 'Peça a um editor ou administrador que entre neste computador e envie para o servidor.'}</p>
    ${podeEditar() && html`<button class="btn btn-primary btn-sm" disabled=${enviando} onClick=${enviar}>${enviando ? 'Enviando…' : 'Enviar para o servidor'}</button>`}
  </div>`;
}
