// Selthis — compositor do resultado. Puro: recebe o perfil que o motor descreveu (resultado.profile) e as regras de
// config/compose.json, e devolve só chaves de texto (os textos ficam em i18n). Não conhece tela, idioma nem dinheiro,
// e não muda nota, veredito nem conta: o motor já decidiu tudo isso antes.
import { matches } from './engine.mjs';

// Prefixo de cada parte nas chaves de i18n. A tela junta prefixo e chave; aqui ele serve só para perguntar a `has`.
const KEY = { pro: 'mirror.pro.', con: 'mirror.con.', math: 'card.math.', science: 'science.', tip: 'tip.', cross: 'tip.cross.' };

// Roteiro: chamada (script.<chave>.call) e conselho (script.<chave>.advice), escritos juntos. A chave mais específica
// é veredito, fio, intensidade do fio e contraponto; a cadeia de reserva tira o contraponto, depois a intensidade, e
// por fim troca o veredito pelo lado do corte. Sem nenhum roteiro, a tela usa a chamada e o conselho do veredito.
export function scriptKeys(profile, rules) {
  const P = profile, lead = P.lead, side = P.cut.side;
  const strength = !lead ? null
    : side === 'below' ? (lead.points <= rules.mirror.weakAtOrBelow ? 'strong' : 'mild')
    : (lead.points >= rules.mirror.strongAtOrAbove ? 'strong' : 'mild');
  const L = lead?.id ?? 'none', S = P.counter?.id ?? 'none';
  return [strength && `${P.title}.${L}.${strength}.${S}`, strength && `${P.title}.${L}.${strength}`, `${P.title}.${L}`, `${side}.${L}`].filter(Boolean);
}

// O que pesou, em par: a linha do fio (pair.<chave>.lead) e a do contraponto (pair.<chave>.counter), escritas juntas,
// a segunda respondendo à primeira. A chave é o lado do corte, o fio com a intensidade dele e o contraponto com a dele
// ("none" quando nenhuma resposta pesou do outro lado). Intensidade a favor: strong ou fair; contra: strong, soft ou a
// frase própria da opção (mirror.byIndex), como no espelho. Sem fio, ou com fio e contraponto na mesma pergunta, null.
export function pairKey(profile, rules) {
  const P = profile, m = rules.mirror, above = P.cut.side === 'above';
  if (!P.lead || P.lead.id === P.counter?.id) return null;
  const favor = p => (p.points >= m.strongAtOrAbove ? 'strong' : 'fair');
  const against = p => m.byIndex?.[p.id]?.[p.index] ?? (p.points <= m.weakAtOrBelow ? 'strong' : 'soft');
  const of = (p, isFavor) => `${p.id}.${isFavor ? favor(p) : against(p)}`;
  return `${P.cut.side}.${of(P.lead, above)}.${P.counter ? of(P.counter, !above) : 'none'}`;
}

// Uso de um recorrente, pela posição da opção (fração dos pontos), não pela quantidade: cada compra conta as vezes do
// seu jeito (uma vez por mês é o meio no salão e a ponta fraca no café), e o texto fala do uso em termos vagos.
function recurringUse(use, v) {
  return use.points >= v.recurringUse.habitAtOrAbove ? 'habit' : use.points <= v.recurringUse.unusedAtOrBelow ? 'unused' : 'regular';
}

// Fecho da conta séria (math.close.<conta>.<pagamento>.<uso>.<lado>): a conta que o recibo mostra (por ano, por dia ou o
// valor guardado), o jeito de pagar pela opção escolhida (rules.close.pay), o uso pela mesma régua do texto de hoje
// (rules.useRate, rules.recurringUse, rules.livedAtOrAbove) e o lado do corte. O texto só diz o que essas respostas dizem.
export function closeKey(profile, rules) {
  const P = profile, v = rules, by = id => P.answers.find(a => a.id === id);
  const recurring = P.kind === 'recurring';
  const pay = v.close.pay[recurring ? 'recurring' : 'once'][by('money').index];
  let use;
  if (P.kind === 'durable') {
    const rate = P.usesPerYear / 365;
    use = rate === 0 ? 'single' : rate < v.useRate.sometimes ? 'rare' : rate < v.useRate.often ? 'some' : 'often';
  } else if (recurring) use = recurringUse(by('use'), v);
  else use = by('use').points >= v.livedAtOrAbove ? 'lived' : 'half';
  return `${P.math}.${pay}.${use}.${P.cut.side}`;
}

// Os números da conta séria, sem fecho (math.figures.<chave>): por ano, por dia, por uso (pouco uso) ou de um uso só.
export function figuresKey(profile, rules) {
  if (profile.math !== 'perDay') return profile.math;
  const use = closeKey(profile, rules).split('.')[2];
  return use === 'single' ? 'single' : use === 'rare' ? 'perUse' : 'perDay';
}

/**
 * compose({ rules, profile, has }) → as chaves de cada parte do resultado.
 * pro, con: o espelho na tela ({ id, index, text }, ou null); math: o texto da conta séria; science: { fact, text, link } (link: a ligação science.link.<chave>, ou null), ou null;
 * about: de qual pergunta a ciência fala (null: a do veredito); tip: conselho de uma resposta (tip.<tip>);
 * cross: cruzamento de duas respostas (tip.cross.<cross>), só quando tip é null. Sem tip nem cross, vale o do veredito.
 * script: o roteiro (script.<script>.call e .advice), ou null; quando existe, a tela o usa no lugar da chamada e do
 * conselho (tip, cross ou o do veredito).
 * pair: o que pesou em par (pair.<pair>.lead e .counter), ou null; quando existe, a tela o usa no lugar de pro e con.
 * close, figures: o fecho da conta séria (math.close.<close>) e os números dela (math.figures.<figures>); sem os dois
 * textos, close é null e a tela volta ao texto inteiro de antes (card.math.<math>).
 * has(chave) diz se o texto existe (o pacote do resultado pode não ter chegado). Quando falta, cada parte desce a
 * cadeia de reserva até um texto que existe: a frase na intensidade da resposta cede à frase geral da pergunta,
 * o fecho da conta cede ao texto base dela, e a ciência e o conselho cedem aos do veredito. Sem has, tudo existe.
 */
export function compose({ rules, profile, has = () => true }) {
  const v = rules, P = profile;
  // A primeira chave da lista que existe, na parte dada; null se nenhuma existe.
  const first = (part, ...keys) => keys.find(k => k != null && has(KEY[part] + k)) ?? null;
  const byId = Object.fromEntries(P.answers.map(a => [a.id, a]));
  // Item de uma lista de regras que vale para esta resposta: mesma pergunta, opção listada, perfil da pergunta
  // ("keys") e tipo de compra ("kinds").
  const keyed = (list, p) => p ? list.find(x => x.dim === p.id && (!x.at || x.at.includes(p.index)) && (!x.keys || x.keys.includes(p.key)) && (!x.kinds || x.kinds.includes(P.kind))) : undefined;

  // Espelho na tela: a mesma linha de sempre, com a frase na intensidade da resposta.
  // A favor: resposta cheia (frase forte) ou boa (".fair"). Contra: bem fraca (frase forte) ou meio fraca (".soft").
  // v.mirror.byIndex troca a frase quando uma opção diz outra coisa (motivo: tédio ou consolo não é "pros outros verem").
  const pro = P.favor, con = P.against;
  const named = p => v.mirror.byIndex?.[p.id]?.[p.index];
  const side = (p, text) => (p && text ? { id: p.id, index: p.index, text } : null);
  const proText = pro && first('pro', pro.points >= v.mirror.strongAtOrAbove ? pro.id : `${pro.id}.fair`, pro.id);
  const conText = con && first('con', named(con) ? `${con.id}.${named(con)}` : con.points <= v.mirror.weakAtOrBelow ? con.id : `${con.id}.soft`, con.id);

  // A conta séria: o mesmo cálculo, com o texto que combina com o uso e com o jeito de pagar.
  const { debt, tight, costly } = P.pay;
  const moneyWeak = P.weak.some(p => p.id === 'money'); // o dinheiro pesou contra
  let tone = null;
  if (P.math === 'annual') {
    if (debt) tone = 'card';
    else if (tight && moneyWeak) tone = 'tight';
    else tone = { habit: 'habit', unused: 'unused' }[recurringUse(byId.use, v)] ?? null; // uso médio: sem frase própria
  } else {
    const durable = P.kind === 'durable';
    // Fração dos dias em que a coisa é usada: é ela que diz se o uso dilui o preço.
    const useRate = durable ? P.usesPerYear / 365 : null;
    const seldom = durable && useRate < v.useRate.sometimes;
    if (P.math === 'perDay') {
      if (useRate === 0) tone = 'single';
      else if (seldom) tone = 'rare';
      else if (debt) tone = 'later';
      else if (tight) tone = 'tight';
      else if (useRate < v.useRate.often) tone = 'fair';
    } else if (costly) tone = 'costly';
    else if (debt) tone = 'split';
    else if (tight) tone = 'tight';
    else if (seldom) tone = 'shelf';
    else if (!durable && byId.use.points >= v.livedAtOrAbove) tone = 'lived';
  }

  // A ciência fala do fio, quando ele tem um achado conferido (v.science); senão, da resposta mais fraca que tenha um.
  // O texto é a frase neutra do achado (science.<fact>.finding), e a ligação (science.link.<regra>.<lado do corte>)
  // aplica o achado à resposta. Sem a frase neutra, a resposta seguinte que tenha uma; sem nenhuma, o achado do
  // veredito, sem ligação, ou nada. Veredito secreto mantém a ciência e o conselho dele.
  const weak = P.weak;
  const ruleOf = p => { const x = keyed(v.science ?? [], p); return x && has(`science.${x.fact}.finding`) ? x : null; };
  const about = P.secret ? null : ruleOf(P.lead) ? P.lead : weak.find(ruleOf) ?? null;
  const hit = about && ruleOf(about);
  const own = first('science', P.science);
  const link = hit && `${hit.id}.${P.cut.side}`;
  const science = hit ? { fact: hit.fact, text: `${hit.fact}.finding`, link: has(`science.link.${link}`) ? link : null }
    : own ? { fact: P.science, text: own, link: null } : null;

  // Conselho final: fala de outra resposta bem fraca, que ainda não apareceu no espelho nem na ciência.
  // Sem nenhuma, vale o conselho do veredito (tip: null).
  const tipOf = p => { const x = keyed(v.tips, p); return x && first('tip', x.text); };
  const next = P.secret ? null : weak.find(p => p.id !== con?.id && p.id !== about?.id && p.points <= v.tipAtOrBelow && tipOf(p));

  // Cruzamento: quando o conselho seria o do veredito (igual para todos com aquele veredito), vale o primeiro
  // de v.crosses em que DUAS respostas da pessoa se reforçam ou se contradizem. Nunca toma o lugar do conselho
  // que já fala de uma resposta, nem o de um veredito secreto. `profiles` limita ao perfil do case.
  const cross = P.secret || next ? null : (v.crosses ?? []).find(x => (!x.profiles || x.profiles.includes(P.kind)) && matches(x.when, byId) && first('cross', x.id));

  // Roteiro: o primeiro da cadeia que tem chamada e conselho. Quando existe, ele toma o lugar da chamada e do conselho
  // do veredito, e também do conselho por resposta e do cruzamento (tip e cross continuam calculados, para a reserva).
  const script = scriptKeys(P, v).find(k => has(`script.${k}.call`) && has(`script.${k}.advice`)) ?? null;

  // O que pesou em par: só vale com as duas linhas à mão; senão, o espelho.
  const pk = pairKey(P, v);
  const pair = pk && has(`pair.${pk}.lead`) && has(`pair.${pk}.counter`) ? pk : null;
  // A conta séria: os números de sempre e um fecho pelo jeito de pagar, pelo uso e pelo lado do corte.
  const ck = closeKey(P, v), fk = figuresKey(P, v);
  const close = has(`math.close.${ck}`) && has(`math.figures.${fk}`) ? ck : null;

  return {
    script, pair, close, figures: fk,
    pro: side(pro, proText), con: side(con, conText),
    math: first('math', tone && `${P.math}.${tone}`, P.math),
    science,
    about: about?.id ?? null,
    tip: next ? tipOf(next) : null,
    cross: cross?.id ?? null,
  };
}
