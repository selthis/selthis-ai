#!/usr/bin/env node
// Selthis — o script da skill dos assistentes de IA (Claude, ChatGPT, Gemini e outros). Roda na máquina do assistente, com Node, sem
// rede e sem pacotes: lê os dados do pacote (data/) e usa os mesmos módulos do site (motor, compositor, textos e moeda),
// então o resultado da conversa é o mesmo do site, palavra por palavra. O site continua sendo a fonte: toda resposta
// termina com o link do resultado completo no Selthis, a doação e o aviso de que não é conselho financeiro.
//
// No repositório, os módulos vêm de ../../src/; no pacote (tools/skill.mjs), de ./lib/, e os dados, de ../data/.
//
//   node selthis.mjs languages
//   node selthis.mjs version <idioma>
//   node selthis.mjs cases <idioma>
//   node selthis.mjs questions <idioma> <compra>
//   node selthis.mjs result <idioma> <compra> <moeda> <preço> <respostas> [--detail]
//
// <idioma>: o código (pt-BR) ou o endereço (pt-br). <respostas>: um algarismo por pergunta, a posição da opção (0 = A).
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DIMENSIONS, evaluate, handoffHash, readHandoff } from './lib/engine.mjs';
import { compose } from './lib/compose.mjs';
import { createSay, resultView, donateView } from './lib/views.mjs';
import { createMoney } from './lib/money.mjs';

const LETTERS = 'ABCDEFGHIJ';
// Notas para o assistente (em inglês, entre colchetes): a pessoa não as lê; o resto sai no idioma dela.
const note = text => `[for the assistant] ${text}`;

class UsageError extends Error {}
const fail = message => { throw new UsageError(message); };

// load(caminho) devolve o JSON de data/<caminho>.json. Quem chama decide de onde (arquivos do pacote ou memória, nos testes).
export function createCli({ load }) {
  const languages = load('languages');
  const engine = load('engine');
  const cache = new Map();
  const once = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

  const langOf = input => {
    const want = String(input ?? '').toLowerCase();
    return languages.languages.find(x => x.code.toLowerCase() === want || x.slug === want)
      ?? fail(`Unknown language "${input}". Use one of: ${languages.languages.map(x => x.code).join(', ')}.`);
  };
  const indexOf = l => once(`index:${l.slug}`, () => load(`${l.slug}/index`));
  // Os textos do resultado vêm em partes (texts-1, texts-2…), para cada arquivo do pacote ficar pequeno.
  const textsOf = l => once(`texts:${l.slug}`, () => {
    if (!Number.isInteger(l.texts) || l.texts < 1) throw new Error(`SKILL_DATA_TEXTS:${l.code}`);
    return Object.assign({}, ...Array.from({ length: l.texts }, (_, i) => load(`${l.slug}/texts-${i + 1}`)));
  });
  const caseOf = (l, id) => {
    if (!Object.hasOwn(engine.cases, id)) fail(`Unknown purchase "${id}". Run "cases ${l.code}" for the list; anything else fits the area's "-other".`);
    return once(`questions:${l.slug}`, () => load(`${l.slug}/questions`)).cases[id];
  };

  const commands = {
    languages() {
      return [note('Languages of Selthis: code, name. Use the person\'s language; if it is not here, use en.'),
        ...languages.languages.map(x => `${x.code}  ${x.name}`)].join('\n');
    },
    version(lang) {
      const l = langOf(lang);
      return `${l.code} ${indexOf(l).version}`;
    },
    cases(lang) {
      const l = langOf(lang), k = indexOf(l);
      return [
        note(`Purchases by area: id, then the name in ${l.code}. Pick the one that matches; if none does, use the area's "-other". Default currency for ${l.code}: ${k.currency} (confirm with the person).`),
        ...k.areas.flatMap(a => [`\n${a.name}`, ...a.cases.map(c => `  ${c.id}  ${c.name}`)]),
      ].join('\n');
    },
    questions(lang, id) {
      const l = langOf(lang), c = caseOf(l, id), k = indexOf(l);
      return [
        note('Ask the price, then the 10 questions in this order, with these words and these options (a few per message is fine). Use only the person\'s own answers; if an answer is unclear, ask again. Record each answer as the option letter.'),
        `Selthis · ${c.name}`,
        c.joke,
        '',
        `${k.price.label}: ${c.price.question}`,
        '',
        ...c.questions.flatMap((q, n) => [`${n + 1}. ${q.topic}: ${q.text}`, ...q.options.map((o, i) => `   ${LETTERS[i]}) ${o}`)]),
        '',
        note(`Then run: result ${l.code} ${c.case} <currency> <price> <answers>, where <answers> is one digit per question in order: A=0, B=1, C=2, D=3, E=4. Example: ${'0'.repeat(DIMENSIONS.length)}.`),
      ].join('\n');
    },
    result(lang, id, currency, priceText, digits, ...flags) {
      const l = langOf(lang), k = indexOf(l);
      caseOf(l, id);
      const raw = `r=1/${id}/${String(currency ?? '').toUpperCase()}/${priceText}/${digits}`;
      const handoff = readHandoff(raw, engine);
      if (!handoff) fail('Invalid answers. Check: currency code (3 letters, see the index), price > 0 with "." for cents (12.9), and one digit per question (10 digits), each within the question\'s options.');
      const texts = textsOf(l);
      const wallet = createMoney({ locale: l.code, currencies: engine.currencies });
      const { t, has, say } = createSay({ locale: l.code, messages: texts, wallet, currency: () => handoff.currency });
      const caseCfg = engine.cases[id];
      const r = evaluate({ weights: engine.weights, caseCfg, answers: handoff.answers });
      const voice = compose({ rules: engine.rules, profile: r.profile, has });
      const v = resultView(say, { r, voice, caseCfg, science: engine.science });
      const d = donateView(say, { generous: r.generous, donations: engine.donations, currency: handoff.currency });
      const link = k.site + '#' + handoffHash(handoff);
      const detail = flags.includes('--detail');
      return [
        note('Show the person the text below as it is (you may format it), in this order. Do not change the score, the verdict or the numbers. Always keep the last lines: the full-result link, the donation line and the disclaimer.'),
        `${v.item} · ${v.no} · ${v.tier}`,
        v.title,
        v.call,
        ...v.locks,
        '',
        `${v.scoreLabel}: ${v.score}`,
        ...v.rows.map(([label, value]) => `${label}: ${value}`),
        '',
        ...v.spoken,
        '',
        v.mathTitle,
        v.mathText,
        ...(v.science ? ['', v.science.title, v.science.text, v.science.source] : []),
        '',
        v.advice,
        ...(detail ? ['', v.explain.toggle, v.explain.how, ...v.explain.points.map(p => `- ${p}`), v.explain.sum, ...(v.explain.capped ? [v.explain.capped] : []),
          '', v.explain.moneyTitle, ...v.explain.metrics.map(m => `- ${m}`), v.explain.estimates] : []),
        '',
        ...closing({ t, k, link, donate: d }),
      ].join('\n');
    },
  };

  // As linhas que fecham toda resposta: o resultado completo no site, a doação (com o Pix para quem usa reais) e o aviso.
  function closing({ t, k, link, donate }) {
    return [
      t('ai.full', { link }),
      [donate.soon ?? donate.text, ...donate.links.map(x => `${x.label}: ${x.url}`)].join(' '),
      ...(donate.pix ? [`${donate.pix.label}: ${donate.pix.payload}`] : []),
      k.disclaimer,
    ];
  }

  // Devolve { code, out }: 0 com o texto pedido, 2 com a explicação do erro de uso (para o assistente corrigir o pedido).
  return function run(args) {
    const [name, ...rest] = args;
    const command = Object.hasOwn(commands, name) ? commands[name] : null;
    try {
      if (!command) fail(`Commands: languages | version <lang> | cases <lang> | questions <lang> <case> | result <lang> <case> <currency> <price> <answers> [--detail]`);
      return { code: 0, out: command(...rest) };
    } catch (e) {
      if (e instanceof UsageError) return { code: 2, out: e.message };
      throw e;
    }
  };
}

// Rodando como programa: os dados vêm de data/, ao lado de scripts/ no pacote da skill.
const isMain = () => { try { return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]); } catch { return false; } };
if (process.argv[1] && isMain()) {
  const dataDir = new URL('../data/', import.meta.url);
  const run = createCli({ load: path => JSON.parse(readFileSync(new URL(`${path}.json`, dataDir), 'utf8')) });
  const { code, out } = run(process.argv.slice(2));
  (code ? process.stderr : process.stdout).write(out + '\n');
  process.exitCode = code;
}
