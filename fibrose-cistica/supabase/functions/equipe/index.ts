// Edge Function "equipe": convites e links de nova senha, só para administradores.
// Roda no servidor porque criar contas exige a chave de serviço, que nunca vai para o navegador.
// Publicar com verificação de JWT desligada (verify_jwt = false): a função valida o usuário abaixo.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import { corsHeaders as cors } from 'npm:@supabase/supabase-js@2.120.0/cors';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: quem } = await admin.auth.getUser(token);
    if (!quem?.user) return json({ erro: 'sessao' }, 401);
    const { data: eu } = await admin.from('membros').select('papel, ativo').eq('user_id', quem.user.id).maybeSingle();
    if (!eu?.ativo || eu.papel !== 'admin') return json({ erro: 'sem_permissao' }, 403);

    const corpo = await req.json().catch(() => ({}));

    if (corpo.acao === 'convidar') {
      const email = String(corpo.email ?? '').trim().toLowerCase();
      const nome = String(corpo.nome ?? '').trim().slice(0, 120);
      const papel = ['admin', 'editor', 'leitor'].includes(corpo.papel) ? corpo.papel : 'leitor';
      if (!/^\S+@\S+\.\S+$/.test(email)) return json({ erro: 'email_invalido' }, 400);
      const { data: ja } = await admin.from('membros').select('user_id').eq('email', email).maybeSingle();
      if (ja) return json({ erro: 'ja_existe' }, 409);

      let tipo: 'invite' | 'recovery' = 'invite';
      let r = await admin.auth.admin.generateLink({ type: 'invite', email });
      if (r.error && (r.error.code === 'email_exists' || r.error.status === 422)) {
        // conta criada antes no painel do Supabase, mas ainda fora da equipe
        tipo = 'recovery';
        r = await admin.auth.admin.generateLink({ type: 'recovery', email });
      }
      if (r.error || !r.data.user) return json({ erro: 'falha', detalhe: r.error?.message }, 500);
      const { error } = await admin.from('membros').insert({ user_id: r.data.user.id, email, nome, papel, convidado_por: quem.user.id });
      if (error) return json({ erro: 'falha', detalhe: error.message }, 500);
      return json({ tipo, codigo: r.data.properties.hashed_token });
    }

    if (corpo.acao === 'nova_senha') {
      const { data: m } = await admin.from('membros').select('email').eq('user_id', String(corpo.user_id ?? '')).maybeSingle();
      if (!m) return json({ erro: 'nao_encontrado' }, 404);
      const r = await admin.auth.admin.generateLink({ type: 'recovery', email: m.email });
      if (r.error) return json({ erro: 'falha', detalhe: r.error.message }, 500);
      return json({ tipo: 'recovery', codigo: r.data.properties.hashed_token });
    }
    return json({ erro: 'acao_invalida' }, 400);
  } catch (e) {
    console.error(e);
    return json({ erro: 'falha' }, 500);
  }
});
