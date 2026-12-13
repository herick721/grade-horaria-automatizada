// Nomes de disciplinas para exibição. O catálogo do case vem em "Title Case" sem acentos
// ("Fisica Ii", "Bancos De Dados"); as ementas vêm em maiúsculas. Aqui deixamos tudo no mesmo padrão.

const SMALL_WORDS = new Set(['a', 'à', 'ao', 'aos', 'as', 'às', 'com', 'da', 'das', 'de', 'do', 'dos', 'e', 'em', 'na', 'nas', 'no', 'nos', 'o', 'os', 'ou', 'p', 'para', 'pela', 'pelo', 'por', 'sem', 'um', 'uma'])
const ROMAN = /^(?:x{0,3})(?:ix|iv|v?i{0,3})$/i

// Palavras frequentes no catálogo que chegam sem acento. Só a forma sem acento é trocada.
const ACCENTS = Object.fromEntries(`
academica acadêmica|algebra álgebra|alemao alemão|america américa|analise análise|analitica analítica|area área|areas áreas
avancada avançada|avancadas avançadas|avancado avançado|avancados avançados|basica básica|basicas básicas|basico básico|basicos básicos
biblica bíblica|biologica biológica|bilingue bilíngue|calculo cálculo|cenicas cênicas|chines chinês|ciencia ciência|ciencias ciências
classica clássica|conteudo conteúdo|contemporanea contemporânea|contemporaneo contemporâneo|critica crítica|dinamica dinâmica
economica econômica|economico econômico|edificios edifícios|eletrica elétrica|eletronica eletrônica|energetica energética|espaco espaço
estagio estágio|estatistica estatística|estrategia estratégia|estrategica estratégica|etica ética|fenomenos fenômenos|filosofica filosófica
financas finanças|fisica física|fisicas físicas|fonetica fonética|frances francês|genetica genética|geologica geológica|gestao gestão
grafica gráfica|graficos gráficos|gramatica gramática|hidraulica hidráulica|historia história|historica histórica|informatica informática
ingles inglês|japones japonês|juridica jurídica|juridico jurídico|laboratorio laboratório|laboratorios laboratórios|linguistica linguística
lingua língua|logica lógica|logistica logística|matematica matemática|materia matéria|mecanica mecânica|metalurgica metalúrgica
metodo método|metodos métodos|midia mídia|midias mídias|modulo módulo|musica música|negocio negócio|negocios negócios|nivel nível
numerica numérica|numericos numéricos|optica óptica|organica orgânica|inorganica inorgânica|pedagogicas pedagógicas|pedagogico pedagógico
poetica poética|politica política|politicas políticas|portugues português|pratica prática|praticas práticas|praticos práticos
psicanalise psicanálise|psicologica psicológica|publico público|publicitario publicitário|quantica quântica|quimica química
quimicos químicos|retorica retórica|robotica robótica|saude saúde|semantica semântica|seminario seminário|seminarios seminários
servico serviço|sintese síntese|solidos sólidos|sustentavel sustentável|sustentaveis sustentáveis|tecnica técnica|tecnicas técnicas
tecnologica tecnológica|tecnologico tecnológico|tematicos temáticos|teologica teológica|teorica teórica|teoricos teóricos|termica térmica
termodinamica termodinâmica|topicos tópicos|tributario tributário|variavel variável|variaveis variáveis|varias várias
analogica analógica|atmosferica atmosférica|diferencas diferenças|eletricas elétricas|evolucionaria evolucionária|humanitarias humanitárias
inferencia inferência|petroleo petróleo|pocos poços|potencia potência|series séries|unitarias unitárias`
  .trim().split(/[|\n]/).map((pair) => pair.trim().split(' ')))

function accent(lower) {
  if (ACCENTS[lower]) return ACCENTS[lower]
  if (lower.length < 4) return lower
  // Terminações regulares: "Introducao" → "Introdução", "Relacoes" → "Relações", "Extensao" → "Extensão".
  return lower.replace(/cao$/, 'ção').replace(/coes$/, 'ções').replace(/(?<![ç])ao(s?)$/, 'ão$1').replace(/(?<![ç])oes$/, 'ões')
}

/** "Fisica Ii" → "Física II"; "Bancos De Dados" → "Bancos de Dados"; "CONTROLE DE SISTEMAS" → "Controle de Sistemas". */
export function displayName(name) {
  if (!name) return name
  const text = name.trim().replace(/\s+/g, ' ')
  const shouting = text === text.toLocaleUpperCase('pt-BR')
  // Já tem palavras em minúscula ("Gestao de Pessoas"): respeita a caixa e só corrige acentos e algarismos romanos.
  const cased = !shouting && /\s\p{Ll}/u.test(text)
  const parts = text.split(/(\s+|[/:(),.-])/)
  const last = parts.findLastIndex((part) => /\p{L}|\d/u.test(part))
  let first = true
  return parts.map((word, index) => {
    if (!/\p{L}|\d/u.test(word)) { if (word === ':') first = true; return word }
    const isFirst = first
    first = false
    if (/\d/.test(word)) return word.toLocaleUpperCase('pt-BR')
    if (ROMAN.test(word)) return word.toUpperCase()
    // Siglas já escritas em maiúsculas num nome que não está todo em maiúsculas (ex.: "CB-CTC", "IA").
    if (!shouting && word.length > 1 && word === word.toLocaleUpperCase('pt-BR')) return word
    const plain = word.toLocaleLowerCase('pt-BR'), lower = accent(plain)
    if (cased) return lower === plain ? word : word[0] === plain[0] ? lower : lower.charAt(0).toLocaleUpperCase('pt-BR') + lower.slice(1)
    if (!isFirst && index !== last && SMALL_WORDS.has(lower)) return lower
    return lower.charAt(0).toLocaleUpperCase('pt-BR') + lower.slice(1)
  }).join('')
}
