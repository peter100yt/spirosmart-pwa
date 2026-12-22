// Dados no servidor (Supabase): mesma interface do armazenamento local em db.js.
// Os dados ficam só na memória da página; nada de paciente é gravado no navegador.
const PAGINA = 1000;
const LOTE = 1500;
const FOLGA_MS = 2 * 60 * 1000; // relê os últimos minutos para não perder gravações simultâneas

export class ErroServidor extends Error {
  constructor(e) {
    const t = `${e?.message || ''} ${e?.code || ''}`;
    let m = 'O servidor não respondeu como esperado. Tente de novo em instantes.';
    let conflito = false;
    if (/conflito_versao/.test(t)) { m = 'Outra pessoa alterou estes dados enquanto você editava. Feche, abra de novo para ver a versão atual e refaça a alteração.'; conflito = true; }
    else if (/paciente_excluido/.test(t)) { m = 'Este paciente foi excluído por outra pessoa.'; conflito = true; }
    else if (/42501|sem_permissao/.test(t)) m = 'Seu perfil permite apenas consultar.';
    else if (/PGRST30[13]|JWT/i.test(t)) m = 'Sua sessão terminou. Entre novamente.';
    else if (/fetch|network|load failed/i.test(t)) m = 'Sem conexão com o servidor. Nada foi salvo: verifique a internet e tente de novo.';
    super(m);
    this.conflito = conflito;
  }
}

const doPaciente = (l) => ({ ...l.dados, id: l.id, _v: l.versao });
const doRegistro = (l) => ({ ...l.dados, id: l.id, patientId: l.paciente_id, _v: l.versao });
const semInternos = ({ _v, id, patientId, ...dados }) => dados;

export function criarServidor(cliente, usuarioId, aoMudarAcesso) {
  let marca = null; // horário (do servidor) da última alteração já lida

  async function ler(tabela, colunas, desde) {
    const linhas = [];
    let ultimo = '';
    for (;;) {
      let q = cliente.from(tabela).select(colunas).gt('id', ultimo).order('id').limit(PAGINA);
      q = desde ? q.gte('atualizado_em', desde) : q.is('excluido_em', null);
      const { data, error } = await q;
      if (error) throw new ErroServidor(error);
      if (!data.length) return linhas; // o servidor pode limitar a página; só o vazio encerra
      if (data[data.length - 1].id === ultimo) throw new ErroServidor({ message: 'paginação sem avanço' });
      linhas.push(...data);
      ultimo = data[data.length - 1].id;
    }
  }
  async function lerTudo(desde) {
    const base = 'id, dados, versao, excluido_em, atualizado_em';
    const [pacientes, registros] = await Promise.all([ler('pacientes', base, desde), ler('registros', `${base}, paciente_id`, desde)]);
    for (const l of pacientes) if (!marca || l.atualizado_em > marca) marca = l.atualizado_em;
    for (const l of registros) if (!marca || l.atualizado_em > marca) marca = l.atualizado_em;
    return { pacientes, registros };
  }
  async function gravar(args) {
    const { data, error } = await cliente.rpc('gravar', args);
    if (error) throw new ErroServidor(error);
    return data;
  }
  const chaveMeta = `fc-meta-${usuarioId}`;

  return {
    remoto: true,
    async load() {
      marca = null;
      const { pacientes, registros } = await lerTudo(null);
      let meta = {};
      try { meta = JSON.parse(localStorage.getItem(chaveMeta)) || {}; } catch { /* sem preferências */ }
      return { patients: pacientes.map(doPaciente), records: registros.map(doRegistro), meta };
    },
    /** alterações feitas por outras pessoas desde a última leitura */
    async novidades() {
      const { data, error } = await cliente.from('membros').select('nome, papel, ativo').eq('user_id', usuarioId).maybeSingle();
      if (error) throw new ErroServidor(error);
      aoMudarAcesso(data);
      if (!data?.ativo) return null;
      const desde = marca ? new Date(new Date(marca).getTime() - FOLGA_MS).toISOString() : '1970-01-01T00:00:00Z';
      const { pacientes, registros } = await lerTudo(desde);
      const vivos = (l) => l.filter((x) => !x.excluido_em), mortos = (l) => l.filter((x) => x.excluido_em).map((x) => x.id);
      return { patients: vivos(pacientes).map(doPaciente), records: vivos(registros).map(doRegistro), delPatients: mortos(pacientes), delRecords: mortos(registros) };
    },
    /** grava em lotes; cada lote é tudo ou nada. Devolve as versões por id */
    async write({ patients, records, delPatients, delRecords }) {
      const versoes = new Map();
      const linhaP = (p) => ({ id: p.id, versao: p._v ?? 0, dados: semInternos(p) });
      const linhaR = (r) => ({ id: r.id, paciente_id: r.patientId, versao: r._v ?? 0, dados: semInternos(r) });
      const fila = [...patients.map((p) => ['p', p]), ...records.map((r) => ['r', r])]; // pacientes antes dos registros
      let i = 0;
      do {
        const lote = fila.slice(i, i + LOTE);
        const v = await gravar({
          p_pacientes: lote.filter((x) => x[0] === 'p').map((x) => linhaP(x[1])),
          p_registros: lote.filter((x) => x[0] === 'r').map((x) => linhaR(x[1])),
          p_excluir_pacientes: i === 0 ? delPatients : [],
          p_excluir_registros: i === 0 ? delRecords : [],
        });
        for (const m of [v.pacientes, v.registros]) for (const [id, n] of Object.entries(m)) versoes.set(id, n);
        i += LOTE;
      } while (i < fila.length);
      return versoes;
    },
    async setMeta(meta) {
      try { localStorage.setItem(chaveMeta, JSON.stringify(meta)); } catch { /* sem espaço: ignora */ }
    },
  };
}
