// Selthis — o que cada tela diz: o jeito de escrever (createSay) e os textos prontos do resultado, da doação e do cartão do veredito, a partir do
// resultado do motor (engine.mjs) e das chaves que o compositor escolheu (compose.mjs).
// Aqui só há contas puras: nada de DOM e nenhum dado lido da página. Quem chama entrega `say`, os textos e os números
// no idioma e na moeda da pessoa: { t, num, cur, money, list, pointsText, form, locale }. Assim o mesmo código roda no
// navegador e nos testes, que percorrem todo idioma atrás de texto faltando antes que isso apareça numa tela.

// O `say` de quem chama: os textos e os números no idioma e na moeda da pessoa. A página (page.mjs) e a skill dos assistentes
// de IA (integrations/ai/selthis.mjs) montam o dela aqui, então escrevem igual: o mesmo resultado, com as mesmas palavras e os mesmos
// números, no site e na conversa. messages: os textos do idioma (id -> texto; o objeto pode ganhar textos depois, como o
// pacote do resultado). wallet: a moeda e a máscara (createMoney, em money.mjs). currency(): a moeda da pessoa na hora.
export function createSay({ locale, messages, wallet, currency }) {
  const t = (id, vars = {}) => {
    const text = messages[id];
    if (typeof text !== 'string') throw new Error(`TEXT_MISSING:${id}`);
    return text.replace(/\{(\w+)\}/g, (_, k) => String(vars[k]));
  };
  const has = id => typeof messages[id] === 'string';
  // Os números usam a máscara da moeda da pessoa ("1.234,5" no real, "1,234.5" no dólar).
  const nf = (opts, code = currency()) => wallet.numberFormat(opts, code);
  const num = (n, digits = 0) => nf({ maximumFractionDigits: digits }).format(n);
  const money = (n, code, sig = 2) => wallet.rounded(n, code, sig);
  const cur = n => wallet.exact(n, currency());
  const list = items => { try { return new Intl.ListFormat(locale, { type: 'conjunction' }).format(items); } catch { return items.join(', '); } };
  // A forma de plural do idioma para um número ("one", "few", "other"…): cada texto com contagem tem as seis no EN.
  const plural = new Intl.PluralRules(locale);
  const form = n => plural.select(n);
  // Pontos por extenso ("1 ponto", "4 pontos"), com a forma de plural do idioma (result.points.<forma>).
  const pointsText = n => t(`result.points.${form(n)}`, { n: num(n) });
  // O que views.mjs precisa para escrever.
  const say = { t, num, cur, money, list, pointsText, form, locale };
  return { t, has, nf, num, say };
}

// Japonês e chinês emendam as frases sem espaço.
const joint = locale => (/^(ja|zh)/.test(locale) ? '' : ' ');

// "Nº 8 de 21", ou o número do veredito secreto.
export const titleNoOf = ({ t, num }, r) => (r.secret
  ? t('result.secretNo', { n: num(r.secret.no), total: num(r.secret.total) })
  : t('result.titleNo', { n: num(r.title.no), total: num(r.title.total) }));
// Espelho da imagem compartilhada e do veredito recebido: a frase geral de cada pergunta (o código não leva
// as respostas). Sem resposta de peso de um lado, sai a frase "none": a linha nunca fica vazia.
export const mirrorLines = ({ t }, mirror) => [
  t('result.mirror.pro', { text: t(`mirror.pro.${mirror.pro ?? 'none'}`) }),
  !(mirror.con && mirror.con === mirror.pro) && t('result.mirror.con', { text: t(`mirror.con.${mirror.con ?? 'none'}`) }),
].filter(Boolean);
// Até três autores, todos; mais que isso, o primeiro e "et al." no idioma.
const authorsOf = ({ t, list }, f) => (f.authors.length > 3 ? t('card.etAl', { name: f.authors[0] }) : list(f.authors));

// ---- A tela do resultado. r: o que evaluate devolveu; voice: o que compose devolveu; caseCfg: a compra; science: os achados. ----
export function resultView(say, { r, voice, caseCfg: c, science }) {
  const { t, num, cur, pointsText, form, locale } = say;
  const m = r.metrics;
  const recurring = m.priceUnit !== 'once';
  // Linhas do recibo, na moeda da pessoa.
  const rows = [
    ...(m.priceUnit === 'once' ? [[t('result.priceLabel'), cur(m.price)]] : []),
    ...(m.priceUnit === 'each' ? [[t('result.eachLabel'), cur(m.price)]] : []),
    ...(recurring ? [[t('result.monthLabel'), cur(m.monthly)], [t('result.yearLabel'), cur(m.annual)]] : []),
  ];
  // A conta é a mesma de sempre (r.card.math); voice.math escolhe o texto em volta, conforme o uso
  // e o jeito de pagar que a pessoa contou.
  // Com o fecho escrito para o pagamento, o uso e o lado do corte (voice.close), os números vêm de math.figures e o fecho
  // logo depois, na mesma linha (sem espaço entre frases em japonês e chinês); sem ele, o texto inteiro de antes.
  const mathValues = {
    futureValue: () => ({ fv: cur(m.futureValue), years: num(m.doublingYears) }),
    annual: () => ({ annual: cur(m.annual), fv: cur(m.futureValue) }),
    perDay: () => ({ years: num(c.lifespanYears), perDay: cur(m.perDay), uses: num(m.uses), perUse: cur(m.perUse) }),
  }[r.card.math]();
  const mathText = voice.close
    ? t(`math.figures.${voice.figures}`, mathValues) + joint(locale) + t(`math.close.${voice.close}`)
    : t(`card.math.${voice.math}`, mathValues);
  const fact = voice.science && science.find(f => f.id === voice.science.fact);
  // O que pesou: o par escrito junto (o fio e, respondendo a ele, o contraponto), se houver; senão, as linhas do
  // espelho, com a frase na intensidade da resposta (voice.pro.text) e também com o lado do fio primeiro.
  // A imagem compartilhada continua com a frase geral da pergunta: o código do veredito não leva as respostas.
  const cut = r.profile.cut, below = cut.side === 'below';
  const proLine = t('result.mirror.pro', { text: t(`mirror.pro.${voice.pro?.text ?? 'none'}`) });
  const conLine = !(voice.con && voice.con.id === voice.pro?.id) && t('result.mirror.con', { text: t(`mirror.con.${voice.con?.text ?? 'none'}`) });
  const spoken = voice.pair ? [t(`pair.${voice.pair}.lead`), t(`pair.${voice.pair}.counter`)]
    : (below ? [conLine, proLine] : [proLine, conLine]).filter(Boolean);
  const metrics = [
    t('metric.price', { amount: cur(m.price) }),
    // As vezes e os usos com a palavra no plural certo: "1 vez", "4 vezes".
    m.priceUnit === 'each' && t(`metric.monthly.${form(m.usesPerMonth)}`, { price: cur(m.price), uses: num(m.usesPerMonth, 2), amount: cur(m.monthly) }),
    m.annual !== null && t('metric.annual', { amount: cur(m.annual) }),
    m.perUse !== null && m.priceUnit !== 'each' && t(`metric.perUse.${form(m.uses)}`, { amount: cur(m.perUse), uses: num(m.uses) }),
    m.priceUnit === 'once'
      ? t('metric.saved.once', { price: cur(m.price), fv: cur(m.futureValue), gain: cur(m.opportunity) })
      : t('metric.saved.recurring', { monthly: cur(m.monthly), fv: cur(m.futureValue), gain: cur(m.opportunity) }),
    // Custos escondidos conforme a resposta: nada, já incluídos, estimativa, ou estimativa "ou mais".
    { none: t('metric.hidden.none'), counted: t('metric.hidden.counted'),
      extra: m.hidden > 0 && t(`metric.hidden.${m.hiddenPer}`, { amount: cur(m.hidden) }),
      more: m.hidden > 0 && t(`metric.hidden.more.${m.hiddenPer}`, { amount: cur(m.hidden) }) }[m.hiddenKind],
  ].filter(Boolean);
  // Veredito secreto, quando sai, toma o lugar do numerado (nome, piada, dica, emoji e cor).
  const T = r.secret ?? r.title, body = t(`title.${T.id}.body`);
  // Chamada e conselho: o roteiro, se houver; senão, a chamada do veredito e o conselho de sempre.
  // Os pontos até o corte (faltam, abaixo de 70) ou acima dele (sobram) entram já com a palavra no plural certo.
  const scriptVars = { [below ? 'missing' : 'extra']: pointsText(Math.abs(cut.distance)) };
  return {
    verdict: r.verdict, secret: Boolean(r.secret), color: T.color, emoji: T.emoji, titleIcon: T.icon,
    no: titleNoOf(say, r), tier: t(`verdict.${r.verdict}.name`), title: t(`title.${T.id}.name`), body,
    call: voice.script ? t(`script.${voice.script}.call`, scriptVars) : body,
    advice: voice.script ? t(`script.${voice.script}.advice`, scriptVars)
      : t(voice.tip ? `tip.${voice.tip}` : voice.cross ? `tip.cross.${voice.cross}` : `title.${T.id}.tip`),
    locks: r.locks.map(l => t(`lock.${l}`)),
    // Os extremos (nº 1 e nº 21) ganham fogos de artifício com uma palavra.
    fireworks: r.secret ? null : T.no === 1 ? t('fireworks.nobel') : T.no === T.total ? t('fireworks.partner') : null,
    item: t(`cases.${c.id}.name`), rows, scoreLabel: t('result.scoreLabel'), score: `${r.score}/100`,
    spoken, mathTitle: t('card.math.title'), mathText,
    science: fact ? {
      title: t('card.science.title'),
      text: t(`science.${voice.science.text}`) + (voice.science.link ? joint(locale) + t(`science.link.${voice.science.link}`) : ''),
      source: t('card.source', { authors: authorsOf(say, fact), year: fact.year }),
    } : null,
    // A nota de verdade: os pontos de cada resposta, a soma e a trava, se houver.
    explain: {
      toggle: t('explain.toggle'), how: t('explain.how'),
      points: r.breakdown.map(b => t('explain.row', { dim: t(`dim.${b.id}`), points: num(b.points, 1), max: num(b.max) })),
      sum: t('explain.sum', { q: num(r.qScore, 1) }),
      capped: r.locks.length && r.score < Math.round(r.qScore) ? t('explain.capped', { score: num(r.score) }) : null,
      moneyTitle: t('explain.moneyTitle'), metrics, estimates: t('explain.estimates'),
    },
    share: t('result.share'), again: t('result.again'),
  };
}

// ---- A doação, no fim do resultado. Pix só para quem está usando uma moeda da lista dele (reais), em qualquer idioma;
// os outros vão direto aos links, e cada link leva o nome que tem em config/donations.json. Para quem não usa a moeda do
// link, a frase diz também o mínimo na moeda de referência (donations.reference: cerca de US$ 5), que é o que a pessoa conhece;
// o valor do link ({min}) é o que a página de doação mostra. generous: a piada de quem quase não precisa e paga com folga (engine.mjs). ----
export function donateView({ t, money }, { generous, donations, currency }) {
  const pix = donations.enabled && donations.pix?.enabled && donations.pix.currencies.includes(currency) ? donations.pix : null;
  return {
    text: t(`donate.${generous ? 'generous' : 'text'}${pix ? 'Pix' : ''}`, { min: money(donations.minimum, donations.currency, 3), ref: money(donations.reference.amount, donations.reference.currency, 3) }),
    soon: donations.enabled ? null : t('donate.soon'),
    button: t('donate.button'), links: donations.links,
    pix: pix && { qr: pix.qr, payload: pix.payload, label: t('donate.pix'), alt: t('donate.pixAlt'), hint: t('donate.pixHint'), copy: t('donate.pixCopy'), copied: t('donate.pixCopied') },
  };
}

// ---- O cartão do veredito (card.mjs desenha). Três origens: o resultado de agora, um código recebido e o exemplo. ----
// site: { host, url } da página, para o endereço e o link de quem recebe.
const cardText = ({ t }, view) => ({
  ...view,
  // código de verificação: quem recebe confere em selthis.com
  codeLine: view.code ? t('result.code', { code: view.code }) : null,
});
export function resultCard(say, { r, view, caseCfg: c, code, site }) {
  const { t, num } = say, link = `${site.url}#v=${code}`, cta = t('result.shareCta', { total: num(r.title.total) });
  return {
    ...cardText(say, {
      verdict: r.verdict, tier: view.tier, color: view.color, emoji: view.emoji, no: view.no,
      title: view.title, body: view.body, item: view.item, icon: c.icon,
      rows: [...view.rows, [view.scoreLabel, view.score, true]],
      mirror: mirrorLines(say, r.mirror), cta, domain: site.host, code,
    }),
    // O texto vai junto como legenda: a marca aparece mesmo antes de abrirem a imagem.
    caption: `${view.emoji} ${view.title} · ${cta} ${link}`, saved: t('result.shareSaved'),
  };
}
// Cartão de um veredito lido do código (d, de readVerdictCode): sem preço (ele nunca vai no código), só a nota.
export function codeCard(say, { d, caseCfg: c, site }) {
  const { t, num } = say, shown = d.secret ?? d.title;
  return cardText(say, {
    verdict: d.verdict, tier: t(`verdict.${d.verdict}.name`), color: shown.color, emoji: shown.emoji, no: titleNoOf(say, d),
    title: t(`title.${shown.id}.name`), body: t(`title.${shown.id}.body`),
    item: t(`cases.${c.id}.name`), icon: c.icon,
    rows: [[t('result.scoreLabel'), `${d.score}/100`, true]],
    mirror: mirrorLines(say, d.mirror),
    cta: t('result.shareCta', { total: num(d.title.total) }), domain: site.host, code: d.code,
  });
}
// O exemplo da tela inicial: o último veredito (nº 21), numa roupa, com nota 4.
export function exampleCard(say, { titles, caseCfg: c, site }) {
  const { t, num } = say, T = titles[titles.length - 1];
  return cardText(say, {
    verdict: 'fantasy', tier: t('verdict.fantasy.name'), color: T.color, emoji: T.emoji,
    no: t('result.titleNo', { n: num(titles.length), total: num(titles.length) }),
    title: t(`title.${T.id}.name`), body: t(`title.${T.id}.body`),
    item: t(`cases.${c.id}.name`), icon: c.icon,
    rows: [[t('result.scoreLabel'), `${num(4)}/100`, true]],
    mirror: [t('result.mirror.con', { text: t('mirror.con.need') }), t('result.mirror.con', { text: t('mirror.con.motive') })],
    cta: t('result.shareCta', { total: num(titles.length) }), domain: site.host,
  });
}
// O cartão dito em palavras, para leitor de tela: o nome do veredito e a chamada dele.
export const cardLabel = (view) => `${view.title}. ${view.body}`;
