-- Registro FC — banco de dados no Supabase.
-- Rode este arquivo inteiro no SQL Editor (pode ser rodado de novo sem perder dados).
-- Depois: crie o primeiro usuário em Authentication > Users e rode
--   select public.definir_admin('email-do-administrador', 'Nome');

-- ------------------------------------------------------------ equipe ----
create table if not exists public.membros (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  email         text not null,
  nome          text not null default '',
  papel         text not null default 'leitor' check (papel in ('admin', 'editor', 'leitor')),
  ativo         boolean not null default true,
  convidado_por uuid,
  criado_em     timestamptz not null default now()
);

-- Papel de quem está fazendo a requisição; nulo = sem acesso.
create or replace function public.papel_atual() returns text
language sql stable security definer set search_path = '' as $$
  select m.papel from public.membros m where m.user_id = (select auth.uid()) and m.ativo
$$;

-- ------------------------------------------------- pacientes e registros ----
create table if not exists public.pacientes (
  id             text primary key,
  dados          jsonb not null check (jsonb_typeof(dados) = 'object'),
  versao         integer not null default 0,
  excluido_em    timestamptz,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid
);

create table if not exists public.registros (
  id             text primary key,
  paciente_id    text not null references public.pacientes (id) on delete cascade,
  dados          jsonb not null check (jsonb_typeof(dados) = 'object'),
  versao         integer not null default 0,
  excluido_em    timestamptz,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid
);
create index if not exists registros_paciente_idx on public.registros (paciente_id);
create index if not exists registros_atualizado_idx on public.registros (atualizado_em);
create index if not exists pacientes_atualizado_idx on public.pacientes (atualizado_em);

-- Histórico: quem mudou o quê e quando (só administradores leem, ninguém altera).
create table if not exists public.auditoria (
  id          bigint generated always as identity primary key,
  quando      timestamptz not null default clock_timestamp(),
  quem        uuid,
  quem_email  text,
  tabela      text not null,
  registro_id text not null,
  acao        text not null,
  antes       jsonb,
  depois      jsonb
);
create index if not exists auditoria_registro_idx on public.auditoria (tabela, registro_id);

-- Impede que uma pessoa sobrescreva sem ver a alteração feita por outra.
create or replace function public.controlar_versao() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if old.excluido_em is null and new.versao is distinct from old.versao then
      raise exception 'conflito_versao' using errcode = 'PT409';
    end if;
    new.versao := old.versao + 1;
    new.criado_em := old.criado_em;
  end if;
  new.atualizado_em := clock_timestamp();
  new.atualizado_por := (select auth.uid());
  return new;
end $$;

create or replace function public.registrar_auditoria() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_antes  jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_depois jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  v_linha  jsonb := coalesce(v_depois, v_antes);
  v_acao   text := case tg_op when 'INSERT' then 'criou' when 'DELETE' then 'apagou' else 'alterou' end;
begin
  if tg_op = 'UPDATE' and (v_antes ->> 'excluido_em') is null and (v_depois ->> 'excluido_em') is not null then v_acao := 'excluiu'; end if;
  if tg_op = 'UPDATE' and (v_antes ->> 'excluido_em') is not null and (v_depois ->> 'excluido_em') is null then v_acao := 'restaurou'; end if;
  insert into public.auditoria (quem, quem_email, tabela, registro_id, acao, antes, depois)
  values (
    (select auth.uid()),
    (select m.email from public.membros m where m.user_id = (select auth.uid())),
    tg_table_name, coalesce(v_linha ->> 'id', v_linha ->> 'user_id'), v_acao, v_antes, v_depois
  );
  return null;
end $$;

-- Sempre deve sobrar pelo menos um administrador ativo.
create or replace function public.proteger_ultimo_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.membros where papel = 'admin' and ativo) then
    raise exception 'ultimo_admin' using errcode = 'PT409';
  end if;
  return null;
end $$;

drop trigger if exists versao on public.pacientes;
create trigger versao before insert or update on public.pacientes for each row execute function public.controlar_versao();
drop trigger if exists versao on public.registros;
create trigger versao before insert or update on public.registros for each row execute function public.controlar_versao();
drop trigger if exists auditoria on public.pacientes;
create trigger auditoria after insert or update or delete on public.pacientes for each row execute function public.registrar_auditoria();
drop trigger if exists auditoria on public.registros;
create trigger auditoria after insert or update or delete on public.registros for each row execute function public.registrar_auditoria();
drop trigger if exists auditoria on public.membros;
create trigger auditoria after insert or update or delete on public.membros for each row execute function public.registrar_auditoria();
drop trigger if exists ultimo_admin on public.membros;
create trigger ultimo_admin after update or delete on public.membros for each statement execute function public.proteger_ultimo_admin();

-- ------------------------------------------------------------ gravação ----
-- Uma única porta de escrita: tudo ou nada, respeitando as permissões de quem chama.
create or replace function public.gravar(
  p_pacientes jsonb default '[]', p_registros jsonb default '[]',
  p_excluir_pacientes text[] default '{}', p_excluir_registros text[] default '{}'
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_pacientes jsonb;
  v_registros jsonb;
begin
  if coalesce(public.papel_atual(), '') not in ('admin', 'editor') then
    raise exception 'sem_permissao' using errcode = '42501';
  end if;

  update public.registros set excluido_em = now()
   where excluido_em is null and (id = any (p_excluir_registros) or paciente_id = any (p_excluir_pacientes));
  update public.pacientes set excluido_em = now()
   where excluido_em is null and id = any (p_excluir_pacientes);

  with g as (
    insert into public.pacientes (id, dados, versao, excluido_em)
    select x ->> 'id', x -> 'dados', coalesce((x ->> 'versao')::integer, 0), null
      from jsonb_array_elements(p_pacientes) x
    on conflict (id) do update set dados = excluded.dados, versao = excluded.versao, excluido_em = null
    returning id, versao
  ) select coalesce(jsonb_object_agg(id, versao), '{}') into v_pacientes from g;

  if exists (
    select 1 from jsonb_array_elements(p_registros) x
      join public.pacientes p on p.id = x ->> 'paciente_id' where p.excluido_em is not null
  ) then
    raise exception 'paciente_excluido' using errcode = 'PT409';
  end if;

  with g as (
    insert into public.registros (id, paciente_id, dados, versao, excluido_em)
    select x ->> 'id', x ->> 'paciente_id', x -> 'dados', coalesce((x ->> 'versao')::integer, 0), null
      from jsonb_array_elements(p_registros) x
    on conflict (id) do update set paciente_id = excluded.paciente_id, dados = excluded.dados, versao = excluded.versao, excluido_em = null
    returning id, versao
  ) select coalesce(jsonb_object_agg(id, versao), '{}') into v_registros from g;

  return jsonb_build_object('pacientes', v_pacientes, 'registros', v_registros);
end $$;

-- Primeiro administrador: só roda pelo SQL Editor do painel do Supabase.
create or replace function public.definir_admin(p_email text, p_nome text default '') returns text
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from auth.users where lower(email) = lower(trim(p_email));
  if v_id is null then raise exception 'Crie antes o usuário % em Authentication > Users', p_email; end if;
  insert into public.membros as m (user_id, email, nome, papel, ativo) values (v_id, lower(trim(p_email)), trim(p_nome), 'admin', true)
  on conflict (user_id) do update set papel = 'admin', ativo = true, nome = coalesce(nullif(excluded.nome, ''), m.nome);
  return 'Administrador definido: ' || p_email;
end $$;

-- ---------------------------------------------------------- permissões ----
alter table public.membros enable row level security;
alter table public.pacientes enable row level security;
alter table public.registros enable row level security;
alter table public.auditoria enable row level security;

-- nada para visitantes; para quem entrou, só o necessário (sem apagar de vez)
revoke all on public.membros, public.pacientes, public.registros, public.auditoria from anon, authenticated;
grant select on public.membros, public.pacientes, public.registros, public.auditoria to authenticated;
grant update (nome, papel, ativo) on public.membros to authenticated;
grant insert, update on public.pacientes, public.registros to authenticated;
grant select, insert, update on public.membros to service_role;

revoke all on function public.papel_atual(), public.gravar(jsonb, jsonb, text[], text[]), public.definir_admin(text, text),
  public.controlar_versao(), public.registrar_auditoria(), public.proteger_ultimo_admin() from public, anon, authenticated;
grant execute on function public.papel_atual(), public.gravar(jsonb, jsonb, text[], text[]) to authenticated;

drop policy if exists "ver a si mesmo ou, se admin, a equipe" on public.membros;
create policy "ver a si mesmo ou, se admin, a equipe" on public.membros for select to authenticated
  using (user_id = (select auth.uid()) or (select public.papel_atual()) = 'admin');
drop policy if exists "admin altera a equipe" on public.membros;
create policy "admin altera a equipe" on public.membros for update to authenticated
  using ((select public.papel_atual()) = 'admin') with check ((select public.papel_atual()) = 'admin');

drop policy if exists "equipe lê" on public.pacientes;
create policy "equipe lê" on public.pacientes for select to authenticated using ((select public.papel_atual()) is not null);
drop policy if exists "equipe lê" on public.registros;
create policy "equipe lê" on public.registros for select to authenticated using ((select public.papel_atual()) is not null);
drop policy if exists "editores criam" on public.pacientes;
create policy "editores criam" on public.pacientes for insert to authenticated with check ((select public.papel_atual()) in ('admin', 'editor'));
drop policy if exists "editores criam" on public.registros;
create policy "editores criam" on public.registros for insert to authenticated with check ((select public.papel_atual()) in ('admin', 'editor'));
drop policy if exists "editores alteram" on public.pacientes;
create policy "editores alteram" on public.pacientes for update to authenticated
  using ((select public.papel_atual()) in ('admin', 'editor')) with check ((select public.papel_atual()) in ('admin', 'editor'));
drop policy if exists "editores alteram" on public.registros;
create policy "editores alteram" on public.registros for update to authenticated
  using ((select public.papel_atual()) in ('admin', 'editor')) with check ((select public.papel_atual()) in ('admin', 'editor'));

drop policy if exists "admin lê o histórico" on public.auditoria;
create policy "admin lê o histórico" on public.auditoria for select to authenticated using ((select public.papel_atual()) = 'admin');

-- ------------------------------------------------- backup automático ----
-- O navegador do administrador transforma a senha em chave; a senha em si nunca chega aqui.
-- Ninguém lê esta tabela pela API: só as funções abaixo.
create table if not exists public.copia_automatica (
  id          integer primary key default 1 check (id = 1),
  sal         text not null,
  iteracoes   integer not null,
  chave       text not null,
  token_hash  text not null,
  criado_em   timestamptz not null default now(),
  criado_por  uuid,
  gerado_em   timestamptz,
  gerado_n    jsonb,
  salvo_em    timestamptz,
  salvo_n     jsonb
);
alter table public.copia_automatica enable row level security;
revoke all on public.copia_automatica from public, anon, authenticated, service_role;

create or replace function public.configurar_copia(p_sal text, p_iteracoes integer, p_chave text, p_token_hash text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.papel_atual(), '') <> 'admin' then raise exception 'sem_permissao' using errcode = '42501'; end if;
  if length(decode(p_chave, 'base64')) <> 32 or length(decode(p_sal, 'base64')) < 16
     or p_iteracoes < 100000 or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'copia_invalida' using errcode = 'PT400';
  end if;
  insert into public.copia_automatica as c (id, sal, iteracoes, chave, token_hash, criado_por)
  values (1, p_sal, p_iteracoes, p_chave, p_token_hash, (select auth.uid()))
  on conflict (id) do update set sal = excluded.sal, iteracoes = excluded.iteracoes, chave = excluded.chave,
    token_hash = excluded.token_hash, criado_por = excluded.criado_por, criado_em = now(),
    gerado_em = null, gerado_n = null, salvo_em = null, salvo_n = null;
  insert into public.auditoria (quem, quem_email, tabela, registro_id, acao)
  values ((select auth.uid()), (select m.email from public.membros m where m.user_id = (select auth.uid())), 'copia_automatica', '1', 'configurou');
end $$;

create or replace function public.desligar_copia() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.papel_atual(), '') <> 'admin' then raise exception 'sem_permissao' using errcode = '42501'; end if;
  delete from public.copia_automatica where id = 1;
  insert into public.auditoria (quem, quem_email, tabela, registro_id, acao)
  values ((select auth.uid()), (select m.email from public.membros m where m.user_id = (select auth.uid())), 'copia_automatica', '1', 'desligou');
end $$;

create or replace function public.estado_copia() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(public.papel_atual(), '') <> 'admin' then raise exception 'sem_permissao' using errcode = '42501'; end if;
  return coalesce(
    (select jsonb_build_object('ligada', true, 'criado_em', c.criado_em, 'salvo_em', c.salvo_em, 'salvo_n', c.salvo_n)
       from public.copia_automatica c where c.id = 1),
    jsonb_build_object('ligada', false));
end $$;

-- Chamadas só pela Edge Function "backup". Nulo = token desconhecido.
create or replace function public.gerar_copia(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.copia_automatica;
  v_pacientes jsonb;
  v_registros jsonb;
  v_n jsonb;
begin
  select * into c from public.copia_automatica where id = 1 and token_hash = p_token_hash;
  if not found then return null; end if;
  -- um único comando, para pacientes e registros serem do mesmo instante
  select
    (select coalesce(jsonb_agg(p.dados || jsonb_build_object('id', p.id) order by p.id), '[]')
       from public.pacientes p where p.excluido_em is null),
    (select coalesce(jsonb_agg(r.dados || jsonb_build_object('id', r.id, 'patientId', r.paciente_id) order by r.id), '[]')
       from public.registros r where r.excluido_em is null)
    into v_pacientes, v_registros;
  v_n := jsonb_build_object('patients', jsonb_array_length(v_pacientes), 'records', jsonb_array_length(v_registros));
  update public.copia_automatica set gerado_em = now(), gerado_n = v_n where id = 1;
  return jsonb_build_object('sal', c.sal, 'iteracoes', c.iteracoes, 'chave', c.chave, 'conteudo', jsonb_build_object(
    'format', 'registro-fc-backup', 'version', 1, 'exportedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'counts', v_n, 'patients', v_pacientes, 'records', v_registros)::text);
end $$;

create or replace function public.confirmar_copia(p_token_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.copia_automatica set salvo_em = now(), salvo_n = gerado_n
   where id = 1 and token_hash = p_token_hash and gerado_em is not null;
  return found;
end $$;

revoke all on function public.configurar_copia(text, integer, text, text), public.desligar_copia(), public.estado_copia(),
  public.gerar_copia(text), public.confirmar_copia(text) from public, anon, authenticated, service_role;
grant execute on function public.configurar_copia(text, integer, text, text), public.desligar_copia(), public.estado_copia() to authenticated;
grant execute on function public.gerar_copia(text), public.confirmar_copia(text) to service_role;
