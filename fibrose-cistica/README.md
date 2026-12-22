# FibroSmart — acompanhamento de pacientes com fibrose cística

> **Mudou de lugar.** O sistema fica em https://fibrosmart.pages.dev e o código no repositório `fibrosmart`.
> Esta cópia só redireciona quem abre o link antigo; não receberá novidades.

Sistema web (PWA, funciona offline) que substitui a planilha individual por paciente
(abas DADOS, Antropometria, Internamentos, Exacerbação/Erradicação, Laboratório, Culturas,
Imagem, Modulador, Função Pulmonar e Peak Flow) por um cadastro único com **vários pacientes**.

Endereço após a publicação: `<seu-site>/fibrose-cistica/`

## Primeiros passos

1. **Importar as planilhas atuais** — em *Pacientes › Importar planilhas* (ou *Dados e backup*),
   selecione um ou vários arquivos `.xlsx` de uma vez. O sistema mostra uma prévia por arquivo
   (nº de registros de cada aba e avisos) antes de gravar. No Google Planilhas, use
   *Arquivo › Fazer download › Microsoft Excel (.xlsx)*. O modelo atual e o antigo são aceitos.
   Se o paciente já existir (mesmo nome + data de nascimento), o padrão é **atualizar**: registros da
   mesma seção e data são completados e o que só está no sistema é mantido. Também dá para substituir
   as seções da planilha (dinamometria e sentar/levantar são preservados).
2. O **sexo** vem da aba PeakFlow ("Sexo do paciente"). Se estiver em branco, preencha em **Cadastro**:
   ele é necessário para escores-Z, peak flow e caminhada previstos. Confira também a forma de diagnóstico,
   que a planilha traz apenas como "TNN/TARDIO".
3. Nas consultas seguintes, use **Registrar consulta**: uma única tela com a data e as seções
   que serão lançadas (antropometria, espirometria, cultura, laboratório, visita do modulador…).
   Seções deixadas em branco são ignoradas.

Atalhos: `/` busca paciente · `Enter` avança para o próximo campo (como na planilha) ·
`Ctrl+Enter` salva · `Esc` fecha.

## Painel (tela inicial)

Resume o serviço: pacientes em acompanhamento e em modulador, exacerbações e internações do ano,
VEF1 e Z IMC médios, **pontos de atenção por paciente**, VEF1 médio por ano, variação após o início do
modulador, germes da última cultura, faixa etária e genótipo, além da dica do dia e de um guia rápido.

Os pontos de atenção usam rotinas de referência (cultura e espirometria a cada 3 meses, antropometria a
cada 3 meses, laboratório anual, TGO/TGP em modulador a cada 3 meses nos primeiros 18 meses e anualmente
depois, avaliação oftalmológica anual em menores de 18 anos em modulador, Z IMC/E/I ≤ −1 ou ≤ −2 e queda de
10 pontos no VEF1). Os limites ficam em `LIMITES`, no início de `js/dashboard.js`, e devem ser ajustados ao
protocolo do serviço.

## O que é calculado automaticamente

| Item | Como |
|---|---|
| Idade em cada registro | data de nascimento × data do registro |
| IMC | peso / estatura² |
| Escores-Z (E/I, IMC/I, P/I até 10 anos, P/A até 5 anos) | método LMS da OMS — Padrões 2006 (0–5 anos) e Referência 2007 (5–19 anos). Se o valor for digitado, o digitado prevalece; os calculados aparecem em itálico |
| % do previsto e resposta ao broncodilatador | pré-BD/previsto, pós-BD/previsto e (pós − pré)/pré. Se o BD% for digitado, o digitado prevalece |
| Dias de internação | alta − admissão + 1 (ou até hoje, se sem alta) |
| Peak flow | previsto pela altura, como na planilha: masc. 5,3 × altura − 433; fem. 4,4 × altura − 324 (ou digitado); faixas 80% / 50% |
| Teste de caminhada | distância predita = 622,461 − 1,846 × idade + 61,503 × sexo (masc. = 1), a mesma equação da planilha, quando não informada |
| Visitas do modulador | peso, Z, VEF1/CVF % prev., cultura, suor e exames são trazidos do registro **mais próximo** da data da visita (até 6 meses) |
| Seguimento no ano | erradicações, exacerbações, tratamento oral/IV (episódios e dias), internações (por exacerbação e por outras causas), germes isolados |
| Controle de exames | data e tempo desde a última cultura, espirometria, laboratório, imagem, TC de tórax, elastase, teste do suor e avaliação oftalmológica |

Os registros são sempre ordenados por data automaticamente.

Os formulários usam as mesmas regras de validação da planilha (datas futuras, estatura em cm de 30 a 220,
peso até 200 kg, tratamento de 1 a 365 dias, alta não anterior à admissão etc.). Na importação, valores fora
da faixa são trazidos e listados nos avisos. Os limites ficam em `js/schema.js` (`min`, `max`, `noFuture`).

## Relatório anual e pesquisa

* **Relatório anual** — uma linha por paciente com os indicadores do ano (antropometria,
  melhor VEF1, microbiologia, exacerbações, internações, medicamentos), exportável para Excel,
  com opção de exportar sem nome/prontuário. Serve de base para o envio ao GBEFC.
* **Exportar base para pesquisa** (*Dados e backup*) — Excel com uma aba por tipo de registro
  (formato longo), código do paciente, idade em anos decimais, meses desde o início do modulador,
  colunas 0/1 por germe e dicionário de variáveis. Opção de **pseudonimizar** (remove nome,
  prontuário, naturalidade, data de nascimento e observações gerais).
* **Excel do paciente** — botão *Excel* na página do paciente (resumo + todas as abas).

## Onde ficam os dados — leia

Depende de `js/config.js`:

* **Em branco (sem login):** os dados ficam somente no navegador em uso (IndexedDB). Outro computador não vê
  os mesmos dados, e limpar os dados do site apaga os registros. Qualquer pessoa com acesso ao navegador
  abre o sistema.
* **Preenchido (com login):** os dados ficam no Supabase da equipe e são carregados só depois do login.
  Nada de paciente é gravado no navegador. É preciso internet.

Com login, ligue o **backup automático** (abaixo). Sem login, **faça backups regularmente** em
*Dados e backup › Baixar backup* (com senha, AES-256).
São dados sensíveis de saúde (LGPD): guarde backups e exportações em local seguro e combine com o
serviço o uso do servidor em nuvem.

## Login e equipe

| Perfil | Pode |
|---|---|
| Administrador | tudo, inclusive convidar, mudar perfis, remover acessos, substituir ou apagar a base |
| Editor | consultar, registrar, editar e excluir |
| Só consulta | ver e exportar, sem alterar nada |

* **Convidar:** *Equipe › Convidar* gera um link de uso único, enviado por WhatsApp ou e-mail; a pessoa cria a
  própria senha. Quem esqueceu a senha recebe um "Link de nova senha" na mesma tela.
* **Remover acesso** vale na hora, inclusive para quem está com o sistema aberto (em até 2 minutos).
* Se duas pessoas editarem o mesmo registro, a segunda é avisada em vez de sobrescrever a primeira.
* As permissões são aplicadas no banco (`supabase/schema.sql`), não só na tela. Exclusões podem ser
  revertidas e toda alteração fica na tabela `auditoria` (quem, quando, antes e depois), visível ao administrador.

### Backup automático

Em *Dados e backup › Backup automático*, o administrador cria uma senha e recebe um script para colar em
script.google.com. Uma vez por dia o script pede a cópia à função `backup`, guarda na pasta
"FibroSmart - backups" do Google Drive e confirma ao sistema, que mostra a data da última cópia e avisa
se ficar 2 dias sem nenhuma. Ficam as 30 cópias mais recentes e uma por mês dos 12 meses anteriores.

* A cópia já sai do servidor criptografada (AES-256). A senha não é guardada em lugar nenhum: **sem ela, não
  há como restaurar**. O servidor guarda só a chave derivada dela, que nenhum usuário consegue ler.
* Para restaurar: baixe o arquivo do Drive e use *Restaurar backup*.
* As contas de usuário e o histórico (`auditoria`) não entram na cópia.

### Ativar (uma vez)

1. Em [supabase.com](https://supabase.com), crie a conta e um projeto na região **South America (São Paulo)**.
2. *SQL Editor*: cole e rode todo o `supabase/schema.sql`.
3. *Edge Functions*: crie a função `equipe` com o conteúdo de `supabase/functions/equipe/index.ts` e
   **desligue** "Verify JWT" (a própria função confere quem chama).
   Faça o mesmo com a função `backup` (`supabase/functions/backup/index.ts`).
4. *Authentication*: desligue "Allow new users to sign up", use senha mínima de 10 caracteres e, se quiser que
   os links de convite durem um dia, aumente "Email OTP Expiration" para 86400.
5. *Authentication › Users › Add user*: crie o primeiro administrador (e-mail, senha e "Auto Confirm").
   Depois, no SQL Editor: `select public.definir_admin('email', 'Nome');`
6. Copie a URL do projeto e a chave **publicável** (*Settings › API Keys*) para `js/config.js`, suba `VERSION`
   em `sw.js` e publique. Essas duas informações são públicas; a chave `secret`/`service_role` **nunca** vai aqui.
7. Entre como administrador em cada computador que já tinha pacientes e clique em **Enviar para o servidor**.

O plano gratuito pausa projetos sem uso por cerca de uma semana (basta reativar no painel) e não guarda
cópias de segurança: mantenha os backups.

## Publicação / atualização

Arquivos estáticos — não há etapa de build. Basta publicar a pasta junto com o restante do site
(GitHub Pages, Netlify, Vercel…).
**Ao publicar uma nova versão, altere `VERSION` em `sw.js`** para que os aparelhos que já usam
o sistema recebam a atualização (aparece o aviso “Nova versão disponível — Atualizar”).

No Cloudflare Pages: conecte o repositório, deixe o comando de build vazio, use `fibrose-cistica` como
diretório de saída e `main` como branch de produção. Cada publicação na `main` atualiza os dois endereços.
Os cabeçalhos ficam em `_headers`.

## Estrutura

```
index.html, sw.js, manifest.webmanifest, css/app.css, icons/
js/schema.js        campos de todas as seções (formulários, tabelas, exportação saem daqui)
js/calc.js          idade, IMC, % previsto, indicadores anuais, “registro mais próximo”
js/growth.js        escores-Z OMS  (tabelas em js/growth-data.js, geradas por tools/build-growth-data.py)
js/db.js            dados em memória, gravados no servidor ou no IndexedDB
js/xlsx-import.js   leitura das planilhas no modelo atual
js/autobackup.js    backup automático no Google Drive (configuração e script)
js/xlsx-export.js   exportações Excel;  js/backup.js  backup JSON (com senha opcional)
js/dashboard.js     painel (regras de atenção e indicadores)
js/config.js        endereço do servidor (em branco = sem login)
js/auth.js          login, sessão e permissões;  js/remote.js  dados no servidor
js/login.js         telas de login e de criação de senha;  js/team.js  equipe e conta
supabase/           banco de dados (schema.sql) e função de convites
js/app.js, pages.js, patient.js, forms.js, charts.js, ui.js, router.js   interface
vendor/             Preact + htm, Chart.js, ExcelJS, supabase-js (licenças MIT/Apache na mesma pasta)
```

Tabelas de crescimento: Organização Mundial da Saúde — WHO Child Growth Standards (2006) e
WHO Growth Reference 5–19 anos (2007), obtidas via pacote `@pedi-growth/core` (MIT), uso não
comercial com atribuição à OMS.
