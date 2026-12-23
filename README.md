# GradeLIA — Grade Horária Automatizada

Assistente de horários para o Case 3 do LIA Impact Lab (PUC-Rio). Escolha disciplinas, bloqueie compromissos e compare grades válidas ordenadas pelas suas preferências. Uma turma entra sempre por inteiro, com todos os encontros semanais.

**Estado em 02/10/2026:** aplicação publicada no GitHub Pages via workflow dedicado e validação em CI.

## Executar

Requisitos: Node.js **22.12+** e npm. Nenhuma chave de API, senha, banco de dados ou serviço pago é necessária.

```bash
git clone https://github.com/herick721/grade-horaria-automatizada.git
cd grade-horaria-automatizada
git switch feature
npm ci
npm run dev
```

Abra o endereço informado pelo Vite, normalmente `http://localhost:5173/grade-horaria-automatizada/`. Os CSVs oficiais estão versionados: o JSON da oferta é gerado automaticamente antes de desenvolver, testar ou compilar.

```bash
npm run lint
npm test
npm run build
npm run preview
```

`dist/` contém o aplicativo estático publicado no GitHub Pages. O workflow de CI executa lint, testes e build; o workflow de Pages publica o site a cada push na `main`. Para experimentar rapidamente, clique em **Experimentar um exemplo**.

Site: <https://herick721.github.io/grade-horaria-automatizada/>

## Funcionalidades

- Oferta atual (2027.1) direto do microhorário da PUC-Rio, com vagas por destino e hora da última atualização, além das históricas 2025.2 e 2026.1; busca por nome ou código, sem distinção de acentos/caixa.
- Até 12 disciplinas, uma turma completa de cada; turma específica pode ser fixada.
- Bloqueios por dia ou de segunda a sexta, horário e nome opcionais; até 60 blocos.
- Pesos de 0 a 5 para intervalos, dias no campus, início cedo/tarde e fim cedo; cinco perfis e ajustes personalizados.
- Até oito grades com horários distintos, métricas e pontuação explicada.
- Grade de segunda a sexta (o sábado aparece só quando há aula ou bloqueio nele), duração proporcional, cores por disciplina e detalhes de todos os encontros ao clicar. Cada alternativa mostra os dias de aula e o que muda em relação à mais alinhada.
- Mudar bloqueios ou preferências mantém a grade na tela e oferece "Atualizar grades".
- Configuração salva neste navegador, exportação JSON e estilo de impressão.
- Tema claro e escuro (segue o sistema, com botão para trocar), fonte Inter embutida no site e layout pensado para celular.
- Apresentação na primeira visita (reabre pelo botão "?"): como funciona, escolha do curso e o que acontece com os dados. O site não tem cadastro nem rastreamento; tudo fica no `localStorage` do navegador.
- Explicações de incompatibilidade e aviso quando a busca não é exaustiva.

### Meu progresso

Aba para saber o que você já pode cursar (endereço direto: `#progresso`).

- Escolha curso e currículo, marque as disciplinas cursadas (uma a uma ou o período inteiro) e veja créditos cumpridos.
- Cada disciplina aparece como **cursada**, **liberada**, **liberada com co-requisito** ou **bloqueada**, com o que falta.
- Pré-requisitos com combinações de "e"/"ou", mínimo de créditos e nivelamentos; co-requisitos exigem cursar junto ou já ter cursado (ex.: INF1040 com INF1010 e INF1018).
- Ao abrir uma disciplina: requisitos cumpridos destacados, o que ela libera ao ser concluída e onde mais aparece como requisito.
- Grupos de optativas com membros conhecidos mostram quais opções estão liberadas.
- Um clique envia as liberadas escolhidas (e seus co-requisitos) ao gerador, que já monta as grades com a oferta selecionada.
- Opcional: colar o texto da página "Falta Cursar" do SAU para marcar automaticamente o que já foi cumprido.

Cursos incluídos (todos do CTC, currículo atual de cada um): Ciência da Computação, Engenharias Ambiental, Civil, de Computação, de Controle e Automação, de Materiais e Nanotecnologia, de Produção (ênfases FAR, SPR e POA), Elétrica (ênfases ESC e SEE), Mecânica e Química, Física, Inteligência Artificial, Matemática, Matemática Aplicada e Computacional, Química e Sistemas de Informação.

Currículos e requisitos ficam em `data/progress/` (`curriculos.json` e `requisitos.json`), copiados das [páginas de cursos](https://www.puc-rio.br/ensinopesq/ccg/cursos.html) e das [ementas](https://www.puc-rio.br/ferramentas/ementas/ementa.aspx?cd=INF1040) da PUC-Rio. Para conferir ou atualizar requisitos e listas dos grupos de optativas direto das ementas (precisa de acesso a puc-rio.br; atrás de proxy, use `NODE_USE_ENV_PROXY=1`):

```bash
node scripts/update-requisitos.mjs           # mostra diferenças
node scripts/update-requisitos.mjs --write   # grava
npm test                                     # valida expressões, créditos e grupos
```

Disciplinas que só aparecem em grupos de optativas usam o nome da ementa, que às vezes vem abreviado. Na geração dos dados (`scripts/names.mjs`), os nomes passam por um ajuste de caixa, preposições, algarismos romanos e acentos frequentes ("Fisica Ii" → "Física II"), e a oferta usa o mesmo nome da aba Meu Progresso quando a disciplina está nos currículos.

## Dados e interpretação

### Oferta atual: microhorário

`scripts/update-oferta.mjs` abre a consulta pública do [microhorário](https://www.puc-rio.br/microhorario), busca toda a graduação e usa o botão "Baixar" em CSV (três requisições, sem login). O resultado vai para `data/oferta/<periodo>.json`, uma turma por linha, sem nome de professor.

```bash
node scripts/update-oferta.mjs           # mostra o que mudaria
node scripts/update-oferta.mjs --write   # grava
```

O workflow de Pages roda esse script de hora em hora, das 7h às 23h, e publica o site com a oferta nova, sem criar commits. Quando a PUC abrir outro período, ele aparece sozinho e vira o padrão. Planilha incompleta ou com formato diferente é recusada, e o site continua com a última versão publicada. `data/oferta/` guarda uma cópia usada no desenvolvimento e como reserva; vale regravá-la de vez em quando. O GitHub desativa agendamentos após 60 dias sem commits no repositório: se isso acontecer, reative em **Actions → Deploy no GitHub Pages**.

As vagas são o **total oferecido** por destino, não quantas ainda estão livres. Turmas sem horário fixo ficam de fora. O `robots.txt` do microhorário pede que robôs não acessem o site; por isso a consulta é uma só por hora. Se a PUC pedir para parar, remova o `schedule` de `.github/workflows/pages.yml`.

### Ofertas históricas: Impact Lab

Usamos os CSVs do [repositório oficial do Impact Lab](https://github.com/igor-peres/impact-lab-sieng2026). Cópias intactas e README da fonte ficam em `data/raw/`; hashes SHA-256 e exclusões em [quality-report.json](data/quality-report.json). Recorte extraído em 17/08/2026: **não é a oferta atual de matrícula**.

| Tratamento | Resultado |
| --- | ---: |
| Linhas originais da oferta | 74.381 |
| Turmas `(periodo, turma_id)` | 4.947 |
| Blocos temporais distintos antes das exclusões | 7.952 |
| Turmas utilizáveis | 4.943 |
| Blocos utilizáveis | 7.942 |
| Códigos sem correspondência no catálogo | 927 |
| 2026.1: disciplinas / turmas utilizáveis | 1.348 / 2.520 |
| 2025.2: disciplinas / turmas utilizáveis | 1.363 / 2.423 |

Agrupamos os encontros da turma, deduplicamos `(dia, início, fim)` e rejeitamos sobreposição interna. Quatro turmas foram excluídas sem alterar os originais: `TEO3235-1FW` (2025.2), `ART1028-18D`, `ECO1352-2JA` e `ENG4922-3VA` (2026.1). Sem catálogo, mostramos a abreviação oficial. Professor e sala são identificadores anônimos, não aparecem como dados reais. Vagas repetidas não são disponibilidade nem demanda.

## Motor e pontuação

React + TypeScript + Vite; preparação dos CSVs em Node.js. O motor roda em **Web Worker**, com busca em profundidade, ordenação pelas disciplinas com menos opções e poda por incompatibilidade. Alterar a configuração cancela a busca anterior e invalida seus resultados.

Choques, bloqueios e turmas fixadas são obrigatórios. Intervalos adjacentes são permitidos. Entre grades válidas, menor custo é melhor:

```text
custo = horas de intervalo na semana × peso_intervalos
      + número de dias com aula × peso_dias
      + penalidade de início × peso_início
      + média das horas de saída × peso_fim

penalidade de início:
  cedo   = média das horas de início nos dias com aula
  tarde  = 24 − média das horas de início nos dias com aula
  neutro = 0
```

As médias consideram somente dias com aula; horários destacados nos cartões são o primeiro e último da semana. Intervalo é tempo vazio **entre** aulas do mesmo dia. Empates usam intervalos, dias e identificador estável. Créditos contam uma vez por turma, não por encontro.

Limite: **1.000.000 nós ou aproximadamente 3,5 segundos**, com checagem periódica. Busca completa: melhores grades pelos critérios. Busca limitada: melhores **encontradas**, sem garantia de ótimo ou prova de impossibilidade. Turmas diferentes com horários idênticos não ocupam vários cartões; a contagem de combinações continua incluindo essas turmas.

## Estrutura

```text
data/raw/                 CSVs oficiais preservados
data/quality-report.json  Auditoria da normalização
data/oferta/               Oferta do microhorário (cópia de reserva)
scripts/update-oferta.mjs  Microhorário → data/oferta/
scripts/prepare-data.mjs   CSV e data/oferta/ → public/data/offering.json
src/solver.ts              Restrições, métricas e busca
src/solver.worker.ts       Execução em segundo plano
src/ui.tsx                 Calendário e ícones
src/App.tsx                Configuração e fluxo do aluno
src/progress.ts            Pré/co-requisitos, liberadas e o que cada disciplina libera
src/Progress.tsx           Aba Meu Progresso
data/progress/             Currículos e requisitos (PUC-Rio)
scripts/update-requisitos.mjs  Atualiza requisitos a partir das ementas
tests/solver.test.ts       Testes de dados e motor
tests/progress.test.ts     Testes de requisitos e dados curriculares
tests/oferta.test.ts       Testes da leitura do microhorário
docs/                     Documentação editável
```

## Limites e privacidade

Não efetiva matrícula nem verifica vagas livres. A aba Meu Progresso usa pré-requisitos copiados das ementas, mas não conhece equivalências, quebras de pré-requisito, nivelamentos reais nem o histórico oficial: confira no SAU. Sem login, chamadas a modelos de IA, analytics ou envio de preferências a servidor: baixa a oferta e calcula localmente. Armazenamento local pode ser limpo/desativado pelo navegador; a aplicação funciona sem ele.

## Documentação e entrega

- [Roteiro](docs/ROTEIRO.md), preservando o planejamento anterior à construção.
- [AI Log](docs/AI_LOG.md), decisões e erros realmente encontrados.
- [Relatório Final](docs/RELATORIO_FINAL.md), sete respostas e pendências.
- [Validação](docs/VALIDACAO.md), evidências e limites dos testes.
- [Publicação](docs/PUBLICACAO.md), configuração do deploy no GitHub Pages.

