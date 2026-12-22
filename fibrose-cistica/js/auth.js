// Login, sessão e permissões (Supabase Auth). Só entra em ação quando js/config.js está preenchido.
import { useState, useEffect } from '../vendor/preact-htm.module.js';
import { SUPABASE } from './config.js';
import * as db from './db.js';
import { criarServidor } from './remote.js';
import { closeAllModals } from './ui.js';

export const comLogin = !!(SUPABASE.url && SUPABASE.chave);

// fase: carregando | fora | sem-acesso | erro | dentro
const estado = { fase: comLogin ? 'carregando' : 'dentro', usuario: null, nome: '', papel: comLogin ? null : 'admin', erro: '' };
const ouvintes = new Set();
function mudar(p) { Object.assign(estado, p); for (const f of ouvintes) f(); }
export function useAuth() {
  const [, forcar] = useState(0);
  useEffect(() => { const f = () => forcar((x) => x + 1); ouvintes.add(f); return () => ouvintes.delete(f); }, []);
  return estado;
}
export const podeEditar = () => estado.papel === 'admin' || estado.papel === 'editor';
export const ehAdmin = () => estado.papel === 'admin';

// "Manter conectado": sessão no navegador; sem marcar, ela termina ao fechar a aba
const MANTER = 'fc-manter';
const armazenamento = {
  getItem: (k) => sessionStorage.getItem(k) ?? localStorage.getItem(k),
  setItem: (k, v) => {
    const fica = localStorage.getItem(MANTER) === '1';
    (fica ? localStorage : sessionStorage).setItem(k, v);
    (fica ? sessionStorage : localStorage).removeItem(k);
  },
  removeItem: (k) => { sessionStorage.removeItem(k); localStorage.removeItem(k); },
};

let cliente = null;
function carregarBiblioteca() {
  if (window.supabase) return Promise.resolve();
  return new Promise((ok, falha) => {
    const s = document.createElement('script');
    s.src = 'vendor/supabase.js';
    s.onload = ok;
    s.onerror = () => falha(new Error('Não foi possível carregar o módulo de login.'));
    document.head.appendChild(s);
  });
}

const semRede = (e) => /fetch|network|load failed/i.test(e?.message || '') || e?.name === 'AuthRetryableFetchError';
export function mensagem(e) {
  if (semRede(e)) return 'Sem conexão com o servidor. Verifique a internet e tente de novo.';
  const c = e?.code || '';
  if (c === 'invalid_credentials' || /invalid login/i.test(e?.message)) return 'E-mail ou senha incorretos.';
  if (e?.status === 429 || /rate_limit/.test(c)) return 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.';
  if (c === 'weak_password') return 'Senha muito fraca. Use pelo menos 10 caracteres, misturando letras e números.';
  if (c === 'same_password') return 'A nova senha precisa ser diferente da atual.';
  if (c === 'otp_expired' || /(link|token).*(expired|invalid)/i.test(e?.message || '')) return 'Este link expirou ou já foi usado. Peça um novo ao administrador.';
  if (c === 'user_banned') return 'Este acesso está bloqueado.';
  return 'Não foi possível concluir. Tente de novo em instantes.';
}

/** depois de autenticar: confere se a pessoa faz parte da equipe e busca os dados */
async function abrirSistema(sessao) {
  try {
    const { data, error } = await cliente.from('membros').select('nome, papel, ativo').eq('user_id', sessao.user.id).maybeSingle();
    if (error) throw error;
    if (!data?.ativo) { mudar({ fase: 'sem-acesso', usuario: sessao.user, papel: null }); return; }
    db.usar(criarServidor(cliente, sessao.user.id, aoMudarAcesso));
    mudar({ usuario: sessao.user, nome: data.nome, papel: data.papel });
    await db.load();
    mudar({ fase: 'dentro', erro: '' });
  } catch (e) {
    console.error(e);
    mudar({ fase: 'erro', erro: semRede(e) ? mensagem(e) : 'Não foi possível abrir os dados do servidor. Tente de novo em instantes.' });
  }
}

/** o servidor informou que o perfil mudou (ou foi desativado) durante o uso */
function aoMudarAcesso(m) {
  if (!m?.ativo) { fecharTudo(); mudar({ fase: 'sem-acesso', papel: null }); } else if (m.papel !== estado.papel || m.nome !== estado.nome) mudar({ papel: m.papel, nome: m.nome });
}

function fecharTudo() {
  closeAllModals();
  db.limparMemoria(); // nenhum dado de paciente fica na página depois de sair
}

export async function iniciar() {
  if (!comLogin) return;
  mudar({ fase: 'carregando' });
  try {
    await carregarBiblioteca();
    if (!cliente) {
      cliente = window.supabase.createClient(SUPABASE.url, SUPABASE.chave, {
        auth: { storage: armazenamento, storageKey: 'fc-sessao', detectSessionInUrl: false, persistSession: true, autoRefreshToken: true },
      });
      cliente.auth.onAuthStateChange((evento) => {
        // saiu nesta ou em outra aba, ou a sessão deixou de valer
        if (evento === 'SIGNED_OUT' && estado.fase !== 'fora') { fecharTudo(); mudar({ fase: 'fora', usuario: null, papel: null, nome: '' }); }
      });
    }
    const { data, error } = await cliente.auth.getSession();
    if (error && semRede(error)) throw error;
    if (data.session) await abrirSistema(data.session); else mudar({ fase: 'fora' });
  } catch (e) {
    mudar({ fase: 'erro', erro: semRede(e) ? mensagem(e) : e.message });
  }
}

/** devolve mensagem de erro ou null */
export async function entrar(email, senha, manter) {
  if (manter) localStorage.setItem(MANTER, '1'); else localStorage.removeItem(MANTER);
  const { data, error } = await cliente.auth.signInWithPassword({ email: email.trim(), password: senha });
  if (error) return mensagem(error);
  await abrirSistema(data.session);
  return null;
}

export async function sair() {
  fecharTudo();
  await cliente.auth.signOut({ scope: 'local' }).catch(() => {});
  armazenamento.removeItem('fc-sessao');
  localStorage.removeItem(MANTER);
  mudar({ fase: 'fora', usuario: null, papel: null, nome: '' });
}

/** convite ou nova senha: o código só é gasto quando a pessoa envia o formulário */
let codigoUsado = null;
export async function definirSenha(senha, tipo, codigo) {
  if (codigo && codigoUsado !== codigo) {
    localStorage.removeItem(MANTER);
    const r = await cliente.auth.verifyOtp({ type: tipo === 'invite' ? 'invite' : 'recovery', token_hash: codigo });
    if (r.error) return mensagem(r.error);
    codigoUsado = codigo;
    fecharTudo(); // se havia outra pessoa conectada nesta aba
    mudar({ fase: 'fora', usuario: null, papel: null, nome: '' });
  }
  const { error } = await cliente.auth.updateUser({ password: senha });
  if (error) return mensagem(error);
  if (codigo) await abrirSistema((await cliente.auth.getSession()).data.session);
  return null;
}

/** chama uma função do banco; em caso de falha, o erro já vem com texto para a tela */
export async function chamar(funcao, args) {
  const { data, error } = await cliente.rpc(funcao, args);
  if (error) throw new Error(error.code === '42501' ? 'Só administradores podem fazer isso.' : mensagem(error));
  return data;
}

// ---------------------------------------------------------------- equipe ----
export async function listarEquipe() {
  const { data, error } = await cliente.from('membros').select('user_id, email, nome, papel, ativo').order('nome');
  if (error) throw new Error(mensagem(error));
  return data;
}
export async function alterarMembro(user_id, campos) {
  const { data, error } = await cliente.from('membros').update(campos).eq('user_id', user_id).select('user_id');
  if (error) throw new Error(/ultimo_admin/.test(error.message) ? 'É preciso manter pelo menos um administrador ativo.' : mensagem(error));
  if (!data.length) throw new Error('Você não tem permissão para alterar a equipe.');
  if (user_id === estado.usuario?.id) db.sync().catch(() => {});
}
const ERROS_EQUIPE = {
  ja_existe: 'Esta pessoa já está na equipe. Para um novo acesso, use "Link de nova senha".',
  email_invalido: 'Confira o formato do e-mail.', sem_permissao: 'Só administradores podem fazer isso.', sessao: 'Sua sessão terminou. Entre novamente.',
};
/** devolve o endereço a ser enviado para a pessoa */
export async function gerarLink(corpo) {
  const { data, error } = await cliente.functions.invoke('equipe', { body: corpo });
  if (error) {
    const r = await error.context?.json?.().catch(() => null);
    throw new Error(ERROS_EQUIPE[r?.erro] || (semRede(error) ? mensagem(error) : 'Não foi possível gerar o link. Confira se a função "equipe" está publicada no Supabase.'));
  }
  // o código vai depois do "#", que não é enviado a servidores nem gasto por prévias de mensagens
  return `${location.origin}${location.pathname}#/acesso/${data.tipo === 'invite' ? 'convite' : 'senha'}/${data.codigo}`;
}
