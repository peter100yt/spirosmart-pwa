// Conexão com o Supabase. Enquanto estiver em branco, o sistema funciona como antes:
// sem login e com os dados só neste navegador.
//
// Os dois valores são públicos por natureza (Settings > API Keys no painel do Supabase):
// quem protege os dados são as regras de acesso em supabase/schema.sql.
// NUNCA coloque aqui a chave "service_role" / "secret".
export const SUPABASE = {
  url: 'https://gfqlgjfagvglupqmejav.supabase.co', // ex.: https://abcdefgh.supabase.co
  chave: 'sb_publishable_1tq5QDPaMQL-xvpgpdbSUw_ZlHs-jTA', // chave publicável (sb_publishable_...) ou "anon"
};
