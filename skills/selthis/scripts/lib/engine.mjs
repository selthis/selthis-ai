// Selthis — núcleo de cálculo e dos códigos que vão nos links (#v=, #r=, #p=). Puro, determinístico, sem DOM, sem rede.
// Roda igual no navegador e no Node (node --test). Os números vêm de config/.
// Dinheiro: o preço que a pessoa digita, na moeda dela; o núcleo não conhece moedas, só números.

export const DIMENSIONS = ['need', 'urgency', 'substitute', 'use', 'money', 'wait', 'hidden', 'motive', 'regret', 'alternatives'];

// Perfil usado por cada dimensão que muda de opções conforme o case.
export function profileKey(dimId, caseCfg) {
  if (dimId === 'use') return caseCfg.profile; // durable | recurring | experience
  if (dimId === 'money') return caseCfg.profile === 'recurring' ? 'recurring' : 'once';
  return null;
}

export function dimension(weights, dimId, caseCfg) {
  const dim = weights.dimensions.find(d => d.id === dimId);
  if (!dim) throw new Error(`DIMENSION_UNKNOWN:${dimId}`);
  const key = profileKey(dimId, caseCfg);
  const variant = key ? dim.byProfile[key] : dim;
  if (!variant) throw new Error(`PROFILE_UNKNOWN:${dimId}:${key}`);
  return { id: dim.id, weight: dim.weight, key, ...variant, lowNeedAtOrBelow: dim.lowNeedAtOrBelow };
}

// Juros compostos com taxa real anual.
export function futureValue(amount, rate, years) {
  return amount * Math.pow(1 + rate, years);
}
// Aportes mensais iguais durante `years`, taxa real anual convertida para mensal.
export function futureValueMonthly(monthly, rate, years) {
  const r = Math.pow(1 + rate, 1 / 12) - 1;
  const n = years * 12;
  return r === 0 ? monthly * n : monthly * ((Math.pow(1 + r, n) - 1) / r);
}
// Regra do 72: anos aproximados para dobrar.
export function doublingYears(rate) {
  return 72 / (rate * 100);
}

function pick(list, index, label) {
  if (!Number.isInteger(index) || index < 0 || index >= list.length) throw new Error(`ANSWER_OUT_OF_RANGE:${label}:${index}`);
  return list[index];
}

// Combinação de respostas (vereditos secretos aqui; cruzamentos do conselho final no compositor): cada pergunta
// de `when` precisa estar numa das opções listadas (índice da opção, 0 = a primeira; "last" = a última).
// `byId` liga cada pergunta a { index, count }. Pergunta que não existe é erro de config, não "não bateu".
export function matches(when, byId) {
  return Object.entries(when).every(([id, opts]) => {
    const p = byId[id];
    if (!p) throw new Error(`DIMENSION_UNKNOWN:${id}`);
    return opts.some(o => (o === 'last' ? p.count - 1 : o) === p.index);
  });
}

// Faixa (veredito ou veredito numerado) em que a nota cai. As faixas cobrem 0 a 100 sem buracos (testado);
// se a config deixar um buraco, o erro diz qual nota ficou de fora, em vez de estourar mais adiante.
function bandIndex(bands, score) {
  const i = bands.findIndex(b => score >= b.from && score <= b.to);
  if (i < 0) throw new Error(`BAND_MISSING:${score}`);
  return i;
}
// Como um veredito numerado ou secreto sai no resultado e no código compartilhado: sempre com o mesmo formato.
// emoji: para a imagem e a legenda de quem compartilha; icon: o desenho em traço que a tela do resultado mostra.
const titleAt = (list, i) => ({ id: list[i].id, no: i + 1, total: list.length, emoji: list[i].emoji, icon: list[i].icon, color: list[i].color });

// Respostas -> pontos. A nota é só isso: o preço não entra, quem diz se aperta é a pessoa.
function scoreParts(weights, caseCfg, answers) {
  return DIMENSIONS.map(id => {
    const dim = dimension(weights, id, caseCfg);
    return { id, weight: dim.weight, points: pick(dim.options, answers[id], id), dim, index: answers[id], count: dim.options.length };
  });
}
// O que a resposta sobre o dinheiro diz do jeito de pagar (marcas da config, por opção).
function payment(money) {
  const flag = name => Boolean(money.dim[name]?.[money.index]);
  return { debt: flag('debt'), tight: flag('tight'), costly: flag('costly') };
}
// Travas do bom senso: desejo (necessidade baixa) que aperta o orçamento ou vira dívida não passa do teto.
function locksOf({ lowNeed, tight, debt }) {
  const locks = [];
  if (tight && lowNeed) locks.push('expensiveWish');
  if (debt && lowNeed) locks.push('debtWish');
  return locks;
}
// Um dos 21 vereditos colecionáveis: só depende da nota, então segue a mesma ordem dela.
// Contra atalho: marcar tudo na mesma posição (a primeira, a última ou qualquer outra) não rende
// o nº 1 nem o nº 21. Os extremos pedem pelo menos minVaried respostas fora da posição mais marcada
// e fora da ponta (primeira opção para o nº 1, última para o nº 21).
function numberedTitle(titles, parts, score) {
  const list = titles.list, last = list.length - 1;
  const { minVaried } = titles.extremes;
  const count = {};
  for (const p of parts) count[p.index] = (count[p.index] ?? 0) + 1;
  const offMode = parts.length - Math.max(...Object.values(count));
  const offFirst = parts.filter(p => p.index !== 0).length;
  const offLast = parts.filter(p => p.index !== p.dim.options.length - 1).length;
  let i = bandIndex(list, score);
  if (i === 0 && (offFirst < minVaried || offMode < minVaried)) i = 1;
  if (i === last && (offLast < minVaried || offMode < minVaried)) i = last - 1;
  return i;
}
// A nota: soma das respostas, travas do bom senso e o limite de 0 a 100.
function scoreOf(weights, caseCfg, answers) {
  const parts = scoreParts(weights, caseCfg, answers);
  const byId = Object.fromEntries(parts.map(p => [p.id, p]));
  const qScore = parts.reduce((sum, p) => sum + p.weight * p.points, 0);
  const lowNeed = byId.need.points <= byId.need.dim.lowNeedAtOrBelow;
  const { debt, tight } = payment(byId.money);
  const locks = locksOf({ lowNeed, tight, debt });
  const capped = locks.length ? Math.min(Math.round(qScore), weights.locks.cap) : Math.round(qScore);
  const score = Math.max(0, Math.min(100, capped));
  return { parts, byId, qScore, lowNeed, debt, tight, locks, score };
}
// Quantas vezes a resposta de uso vale nas contas: por mês nos recorrentes, por ano nos duráveis, na ordem das opções.
// A compra cujas opções falam de outras frequências tem a sua régua (config/cases: usesPerMonth ou usesPerYear);
// as demais usam a do perfil (config/weights.json). Nas experiências, nenhuma.
export function usesOf(caseCfg, use) {
  const at = key => (caseCfg[key] ?? use.dim[key])[use.index];
  return {
    perMonth: caseCfg.profile === 'recurring' ? at('usesPerMonth') : null,
    perYear: caseCfg.profile === 'durable' ? at('usesPerYear') : null,
  };
}
// Métricas, na moeda digitada (todas estimativas).
function metricsOf({ weights, caseCfg, byId, price }) {
  const { realRate: rate, years } = weights.finance;
  const recurring = caseCfg.profile === 'recurring', durable = caseCfg.profile === 'durable';
  const use = byId.use;
  const { perMonth: usesPerMonth, perYear } = usesOf(caseCfg, use);
  const monthly = recurring ? (caseCfg.priceUnit === 'each' ? price * usesPerMonth : price) : null;
  const base = recurring ? monthly : price; // o que a pessoa paga: por mês nos recorrentes, uma vez nos demais
  const paid = recurring ? monthly * 12 * years : price;
  const saved = recurring ? futureValueMonthly(monthly, rate, years) : futureValue(price, rate, years);
  const metrics = {
    price,
    priceUnit: recurring ? caseCfg.priceUnit : 'once',
    monthly,
    annual: recurring ? monthly * 12 : null,
    tenYears: recurring ? paid : null,
    futureValue: saved,
    opportunity: saved - paid,
    doublingYears: doublingYears(rate),
    // Custos escondidos seguem a resposta da pessoa: "quase nenhum" e "já contei" não somam nada;
    // "não contei" soma a estimativa típica do case; a última opção, 1,5 vez ela.
    hidden: base * caseCfg.hiddenPct * byId.hidden.dim.extra[byId.hidden.index],
    hiddenKind: byId.hidden.dim.kind[byId.hidden.index],
    hiddenPer: caseCfg.hiddenPer,
    usesPerMonth,
    uses: null,
    perUse: null,
    perDay: null,
  };
  if (durable) {
    metrics.uses = perYear > 0 ? perYear * caseCfg.lifespanYears : 1;
    metrics.perDay = price / (caseCfg.lifespanYears * 365);
  } else if (recurring && usesPerMonth > 0) {
    metrics.uses = usesPerMonth; // por mês
  }
  if (metrics.uses) metrics.perUse = base / metrics.uses;
  return metrics;
}
// Qual conta o recibo mostra: por ano nos recorrentes; por dia de uso no durável de que a pessoa precisa; senão, o valor guardado.
function mathOf(caseCfg, need) {
  if (caseCfg.profile === 'recurring') return 'annual';
  if (caseCfg.profile === 'durable' && need.index <= 1) return 'perDay';
  return 'futureValue';
}
// Espelho: o que mais pesou a favor e contra, nas palavras da própria pessoa.
// Só conta resposta que pesa de verdade: a favor, a que vale pelo menos metade dos pontos da pergunta;
// contra, a que vale no máximo metade (weights.mirror.solid). Sem nenhuma assim, o lado fica null e a tela e a
// imagem compartilhada mostram a frase "none" (mirror.pro.none / mirror.con.none). No empate, vale a primeira pergunta.
function mirrorOf(parts, solid) {
  const heaviest = (list, weightOf) => list.reduce((best, p) => (weightOf(p) > (best ? weightOf(best) : 0) ? p : best), null);
  return {
    pro: heaviest(parts.filter(p => p.points >= solid), p => p.weight * p.points),
    con: heaviest(parts.filter(p => p.points <= solid), p => p.weight * (1 - p.points)),
  };
}

/**
 * evaluate({ weights, caseCfg, answers })
 * answers.price: preço digitado (> 0), na moeda da pessoa. Nos recorrentes, por vez (priceUnit "each")
 * ou por mês ("month"). As demais respostas são índices das opções.
 * Todo dinheiro do resultado sai na mesma moeda do preço.
 */
export function evaluate({ weights, caseCfg, answers }) {
  const price = answers.price;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) throw new Error(`ANSWER_OUT_OF_RANGE:price:${price}`);

  const { parts, byId, qScore, lowNeed, debt, tight, locks, score } = scoreOf(weights, caseCfg, answers);
  const verdict = weights.verdicts[bandIndex(weights.verdicts, score)].id;

  const no = numberedTitle(weights.titles, parts, score);
  const numbered = weights.titles.list[no];
  // Veredito secreto: uma combinação rara de respostas troca o veredito numerado por um secreto.
  // A nota e o veredito (Selthis, 72 horas, desejo) não mudam. Vale o primeiro da lista que bater.
  const secrets = weights.titles.secrets ?? [];
  const s = secrets.findIndex(x => matches(x.when, byId));
  const secret = s < 0 ? null : titleAt(secrets, s);

  const metrics = metricsOf({ weights, caseCfg, byId, price });
  const math = mathOf(caseCfg, byId.need);
  const { pro, con } = mirrorOf(parts, weights.mirror.solid);
  const profile = profileOf({ weights, caseCfg, answers, parts, byId, score, math, pro, con, secret: Boolean(secret),
    title: secret ? secret.id : numbered.id, science: (secret ? secrets[s].science : numbered.science) ?? null });

  return {
    score, verdict, title: titleAt(weights.titles.list, no), secret,
    qScore, raw: qScore, // raw: a nota antes das travas e do arredondamento (hoje, igual à soma das respostas)
    lowNeed, debt, tight, locks, metrics,
    // De onde vem a nota: pontos de cada resposta (peso × fração da opção), somando qScore.
    breakdown: parts.map(p => ({ id: p.id, max: p.weight, points: p.weight * p.points })),
    card: { math },
    mirror: { pro: pro?.id ?? null, con: con?.id ?? null },
    // Perfil do resultado: fatos das respostas para o compositor (src/compose.mjs) escolher os textos.
    profile,
    // Piada da generosidade: quem quase não precisa, paga com folga e ainda assim não levou o "é seu".
    generous: verdict !== 'selthis' && lowNeed && byId.money.index === 0,
  };
}

// ---- Perfil do resultado: o que as respostas dizem, em fatos, para o compositor (src/compose.mjs) escolher os textos. ----
// Nada aqui é texto, e nada aqui muda nota, veredito ou conta.
function profileOf({ weights, caseCfg, answers, parts, byId, score, math, pro, con, secret, title, science }) {
  // Cada resposta, sem a config da pergunta: posição, quantas opções, peso, fração dos pontos e perfil da pergunta.
  const all = parts.map(p => ({ id: p.id, index: p.index, count: p.count, weight: p.weight, points: p.points, key: p.dim.key }));
  const of = p => (p ? all.find(a => a.id === p.id) : null);
  // Respostas que pesaram contra, da mais fraca (menor fração dos pontos) para a menos fraca; no empate, a que tirou mais pontos.
  const loss = p => p.weight * (1 - p.points);
  const weak = parts.filter(p => p.points <= weights.mirror.solid).sort((a, b) => a.points - b.points || loss(b) - loss(a)).map(of);
  // Corte: onde começa o "Selthis: isto é seu". Abaixo dele, o fio é o que mais pesou contra; a partir dele, o que mais pesou a favor.
  const at = weights.verdicts.find(v => v.id === 'selthis').from;
  const side = score >= at ? 'above' : 'below';
  return {
    // title: o veredito que sai na tela (o secreto, se houver; senão o numerado); science: o achado dele.
    kind: caseCfg.profile, math, secret, title, science,
    answers: all, favor: of(pro), against: of(con), weak,
    pay: payment(byId.money),
    usesPerYear: usesOf(caseCfg, byId.use).perYear, // dos recorrentes, o compositor usa a posição da opção
    cut: { at, side, distance: score - at },
    lead: of(side === 'below' ? con : pro),
    counter: of(side === 'below' ? pro : con),
  };
}
// ---- Código do veredito: vai no link e na imagem compartilhada, para quem recebe ver e conferir. ----
// Leva só o resultado (compra, nota, veredito numerado, secreto e o que mais pesou a favor e contra),
// nunca o preço nem as respostas. Formato: "<case>.<5 caracteres><3 de conferência>", ex.: "clothes.0k3x91ab".
// A conferência não é segredo (o site é aberto): ela pega erro de digitação e código editado, e o site
// recusa combinações que o Selthis nunca produz, como um nº 1 com nota 35.
const CODE = /^([a-z][a-z-]*)\.([0-9a-z]{5})([0-9a-z]{3})$/;
function codeCheck(str) {
  let h = 2166136261;
  for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return (h % 46656).toString(36).padStart(3, '0');
}
// O corpo do código é um número em bases mistas: nota (0–100), veredito numerado, secreto (0 = nenhum) e os dois
// lados do espelho (uma pergunta ou "nenhuma"). Cada base é o teto do que cabe; a config tem de caber nelas (testado).
export const CODE_ROOM = { titles: 32, secrets: 8, mirror: DIMENSIONS.length + 1 };
const NO_DIM = DIMENSIONS.length;
const dimNo = id => (id === null ? NO_DIM : DIMENSIONS.indexOf(id));
const dimOf = k => (k === NO_DIM ? null : DIMENSIONS[k]);
export function verdictCode(caseId, r) {
  let n = r.score;
  n = n * CODE_ROOM.titles + (r.title.no - 1);
  n = n * CODE_ROOM.secrets + (r.secret ? r.secret.no : 0);
  n = n * CODE_ROOM.mirror + dimNo(r.mirror.pro);
  n = n * CODE_ROOM.mirror + dimNo(r.mirror.con);
  const body = `${caseId}.${n.toString(36).padStart(5, '0')}`;
  return body + codeCheck(body);
}
// Aceita o código ou o link inteiro (com "#v=..."). Devolve o veredito ou null, se não for um código válido.
// Faixas de antes, guardadas só como "onde começa cada título" (do nº 1 ao último); cada uma vai até o começo da anterior.
export function earlierBands(titles) {
  return (titles.earlier ?? []).map(e => e.from.map((from, i) => ({ from, to: i === 0 ? 100 : e.from[i - 1] - 1 })));
}
export function readVerdictCode(input, { weights, caseIds }) {
  const raw = String(input ?? '').trim().toLowerCase().replace(/\s+/g, '');
  const code = raw.includes('#v=') ? raw.slice(raw.indexOf('#v=') + 3) : raw;
  const m = CODE.exec(code);
  if (!m || !caseIds.includes(m[1]) || codeCheck(`${m[1]}.${m[2]}`) !== m[3]) return null;
  let n = parseInt(m[2], 36);
  const take = base => { const digit = n % base; n = Math.floor(n / base); return digit; };
  const con = take(CODE_ROOM.mirror), pro = take(CODE_ROOM.mirror), sec = take(CODE_ROOM.secrets), no = take(CODE_ROOM.titles);
  const score = n;
  const list = weights.titles.list, secrets = weights.titles.secrets ?? [];
  if (score > 100 || no >= list.length || sec > secrets.length || pro > NO_DIM || con > NO_DIM) return null;
  // O veredito numerado segue a nota; nos extremos, a regra contra atalho pode dar o vizinho.
  // Vale com as faixas de hoje ou com as de antes (titles.earlier): um link já compartilhado não quebra.
  const last = list.length - 1;
  const fits = bands => { const expected = bandIndex(bands, score); return no === expected || (expected === 0 && no === 1) || (expected === last && no === last - 1); };
  if (![list, ...earlierBands(weights.titles)].some(fits)) return null;
  return {
    caseId: m[1], code, score,
    verdict: weights.verdicts[bandIndex(weights.verdicts, score)].id,
    title: titleAt(list, no),
    secret: sec ? titleAt(secrets, sec - 1) : null,
    mirror: { pro: dimOf(pro), con: dimOf(con) },
  };
}

// ---- Links que vêm de fora do site (integrações), com a compra, a moeda e o preço. Como o código do veredito (acima), é
// só texto de link: puro. Tudo fica depois do "#", parte do endereço que o navegador nunca manda ao servidor; e a página
// limpa o endereço assim que o lê. O formato é simples de propósito: um assistente sem rodar código também consegue montá-lo.
//
// #r= (resultado, de um assistente de IA): r=1/<compra>/<moeda>/<preço>/<respostas>, ex.: "#r=1/phone/BRL/3500/2103121011".
// #p= (começar, da extensão de navegador): p=1/<compra>/<moeda>/<preço>, ex.: "#p=1/phone/BRL/3500"; o teste abre na
// primeira das 10 perguntas, com a compra e o preço que a pessoa confirmou.
// 1: a versão do formato. Moeda: o código ISO (BRL, USD…), da tabela de moedas do site. Preço: na moeda, com ponto
// para os centavos (12.9). Respostas: um algarismo por pergunta, na ordem de DIMENSIONS, a posição da opção (0 = a
// primeira).
export const HANDOFF_VERSION = 1;
const HANDOFF_PREFIX = 'r=';
const START_PREFIX = 'p=';
const HANDOFF_PRICE = /^(?!0+(?:\.0+)?$)\d{1,12}(?:\.\d{1,3})?$/;

// O preço em texto, sem expoente nem zeros sobrando: 3500, 12.9, 0.5.
const handoffPrice = price => String(Number(price.toFixed(3)));

// Moedas que o site conhece (config/currencies.json): as das regiões.
export const knownCurrencies = currencies => new Set(Object.values(currencies.byRegion));

// O começo comum aos dois links: "<versão>/<compra>/<moeda>/<preço>". Quem monta confere o que escreve.
function headOf({ caseId, currency, price }) {
  if (typeof price !== 'number' || !HANDOFF_PRICE.test(handoffPrice(price))) throw new Error(`HANDOFF_PRICE:${price}`);
  if (!/^[a-z][a-z-]*$/.test(caseId) || !/^[A-Z]{3}$/.test(currency)) throw new Error(`HANDOFF_ID:${caseId}:${currency}`);
  return `${HANDOFF_VERSION}/${caseId}/${currency}/${handoffPrice(price)}`;
}
// Lê o trecho (com ou sem "#") com o prefixo dado e confere o começo comum contra a config: { caseCfg, caseId, currency,
// price, rest } ou null; rest são os pedaços que sobram depois do preço.
function readHead(input, prefix, { cases, currencies }) {
  const raw = String(input ?? '').trim().replace(/^#/, '');
  if (!raw.startsWith(prefix)) return null;
  const [version, caseId, currency, priceRaw, ...rest] = raw.slice(prefix.length).split('/');
  if (version !== String(HANDOFF_VERSION) || priceRaw === undefined) return null;
  const caseCfg = Object.hasOwn(cases, caseId) ? cases[caseId] : null;
  if (!caseCfg || !knownCurrencies(currencies).has(currency) || !HANDOFF_PRICE.test(priceRaw)) return null;
  return { caseCfg, caseId, currency, price: Number(priceRaw), rest };
}

// O trecho depois do "#" (sem ele): "r=1/phone/BRL/3500/2103121011".
// O link que sai daqui é sempre um que readHandoff aceita (com a mesma config).
export function handoffHash({ caseId, currency, price, answers }) {
  const head = headOf({ caseId, currency, price });
  const digits = DIMENSIONS.map(id => {
    const i = answers[id];
    if (!Number.isInteger(i) || i < 0 || i > 9) throw new Error(`HANDOFF_ANSWER:${id}:${i}`);
    return i;
  }).join('');
  return `${HANDOFF_PREFIX}${head}/${digits}`;
}

// Lê o link do resultado e confere tudo contra a config: { caseId, currency, price, answers } ou null.
// answers já vem no formato do motor ({ price, need: 0, … }). Nada de meio-termo: um pedaço errado invalida o link.
export function readHandoff(input, { weights, cases, currencies }) {
  const head = readHead(input, HANDOFF_PREFIX, { cases, currencies });
  if (!head || head.rest.length !== 1) return null;
  const { caseCfg, caseId, currency, price, rest: [digits] } = head;
  if (!new RegExp(`^\\d{${DIMENSIONS.length}}$`).test(digits)) return null;
  const answers = { price };
  for (const [i, id] of DIMENSIONS.entries()) {
    const index = Number(digits[i]);
    if (index >= dimension(weights, id, caseCfg).options.length) return null;
    answers[id] = index;
  }
  return { caseId, currency, price, answers };
}

// O link de começar: "p=1/phone/BRL/3500". O que sai daqui é sempre um link que readStart aceita.
export const startHash = ({ caseId, currency, price }) => `${START_PREFIX}${headOf({ caseId, currency, price })}`;
// Lê o link de começar: { caseId, currency, price } ou null.
export function readStart(input, { cases, currencies }) {
  const head = readHead(input, START_PREFIX, { cases, currencies });
  if (!head || head.rest.length) return null;
  const { caseId, currency, price } = head;
  return { caseId, currency, price };
}

// Só a compra, para quando o resto do link (#r= ou #p=) não vale: assim a pessoa ainda cai no teste certo.
export function handoffCase(input, { cases }) {
  const m = /^#?[rp]=\d+\/([a-z][a-z-]*)(?:\/|$)/.exec(String(input ?? '').trim());
  return m && Object.hasOwn(cases, m[1]) ? m[1] : null;
}

// Preço digitado como no caixa eletrônico: só algarismos, que entram pelos centavos.
// "8" = 0,08; "800" = 8,00; com moedas sem centavos (iene, won), cada algarismo é unidade.
// Aceita algarismos arábicos e de largura total; ignora o resto (pontos, vírgulas, símbolos).
export function digitsOnly(input) {
  return String(input ?? '')
    .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[\uFF10-\uFF19]/g, d => String(d.charCodeAt(0) - 0xFF10))
    .replace(/\D/g, '').replace(/^0+/, '').slice(0, 12);
}
export function atmAmount(digits, fractionDigits) {
  return digits ? Number(digits) / 10 ** fractionDigits : 0;
}
