// Edge Function "backup": entrega a cópia dos dados já criptografada ao script que a guarda no Google Drive.
// Publicar com verificação de JWT desligada (verify_jwt = false): quem chama prova que pode pelo token do script.
// O arquivo tem o mesmo formato do "Baixar backup" e é restaurado pelo próprio sistema (js/backup.js).
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const b64 = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000) as unknown as number[]);
  return btoa(s);
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ erro: 'metodo' }, 405);
  try {
    const corpo = await req.json().catch(() => ({}));
    const token = String(corpo?.token ?? '');
    if (!/^[0-9a-f]{64}$/.test(token)) return json({ erro: 'token' }, 401);
    const resumo = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
    const p_token_hash = [...resumo].map((x) => x.toString(16).padStart(2, '0')).join('');

    if (corpo.acao === 'confirmar') {
      const { data, error } = await admin.rpc('confirmar_copia', { p_token_hash });
      if (error) throw error;
      return data ? json({ ok: true }) : json({ erro: 'token' }, 401);
    }
    if (corpo.acao !== 'gerar') return json({ erro: 'acao_invalida' }, 400);

    const { data: c, error } = await admin.rpc('gerar_copia', { p_token_hash });
    if (error) throw error;
    if (!c) return json({ erro: 'token' }, 401);
    const chave = await crypto.subtle.importKey('raw', Uint8Array.from(atob(c.chave), (x) => x.charCodeAt(0)), 'AES-GCM', false, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const dados = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chave, new TextEncoder().encode(c.conteudo));
    return json({
      format: 'registro-fc-backup',
      version: 1,
      encrypted: true,
      exportedAt: new Date().toISOString(),
      kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: c.iteracoes, salt: c.sal },
      cipher: { name: 'AES-GCM', iv: b64(iv) },
      data: b64(new Uint8Array(dados)),
    });
  } catch (e) {
    console.error((e as Error)?.message ?? 'erro'); // nunca registrar dados de pacientes
    return json({ erro: 'falha' }, 500);
  }
});
