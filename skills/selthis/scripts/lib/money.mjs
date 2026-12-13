// Selthis — moeda e máscara. Puro: sem DOM e sem estado; recebe o idioma da página, a tabela de moedas
// (config/currencies.json) e as línguas do navegador, e devolve as funções que a tela usa.
// Roda igual no navegador e no Node (tests/money.test.mjs).
//
// Moeda e máscara andam juntas: cada moeda é mostrada como no país dela. "R$ 1.234,56" no Brasil,
// "$1,234.56" nos EUA e no México, "CHF 1’234.56" na Suíça, sempre com algarismos 0–9.

// Busca sem acento e sem diferença de maiúsculas: "dolar" acha "Dólar".
export const searchKey = text => String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
const regionOf = tag => safe(() => new Intl.Locale(tag).region, undefined);
const likelyRegionOf = tag => safe(() => new Intl.Locale(tag).maximize().region, undefined);
const languageOf = tag => safe(() => new Intl.Locale(tag).language, '');
const languageOfRegion = region => safe(() => new Intl.Locale(`und-${region}`).maximize().language, 'en');

/**
 * createMoney({ locale, currencies, browserTags, siteLangs })
 * locale: idioma da página ("pt-BR", "en"); browserTags: navigator.languages, na ordem de preferência;
 * siteLangs: idiomas em que o site existe (etiquetas hreflang do menu).
 */
export function createMoney({ locale, currencies, browserTags = [], siteLangs = [] }) {
  const byRegion = currencies.byRegion;
  const pageLang = languageOf(locale);
  const published = new Set(siteLangs.map(languageOf));
  const pageCurrency = () => byRegion[likelyRegionOf(locale)] ?? currencies.fallback;

  // Moeda inicial:
  // 1) o navegador fala a língua da página: vale a região dele (pt-PT na página em português → euro;
  //    es-MX na página em espanhol → peso mexicano);
  // 2) o navegador fala outra língua que o Selthis tem (pt-BR numa página em inglês): a pessoa escolheu este
  //    idioma no menu, então vale o país que mais o representa (inglês → EUA, espanhol → Espanha);
  // 3) nenhuma língua do navegador tem página aqui (sueco caiu na página em inglês): vale a região do navegador,
  //    a que ele declara ou, sem ela, a mais provável para a língua.
  // Trocar a moeda no campo vale até a página mudar; ao trocar de idioma, volta esta regra.
  function detect() {
    const same = browserTags.find(tag => languageOf(tag) === pageLang && byRegion[regionOf(tag)]);
    if (same) return byRegion[regionOf(same)];
    if (browserTags.some(tag => languageOf(tag) !== pageLang && published.has(languageOf(tag)))) return pageCurrency();
    for (const region of [...browserTags.map(regionOf), ...browserTags.map(likelyRegionOf)]) if (byRegion[region]) return byRegion[region];
    return pageCurrency();
  }

  // País que dá a máscara de uma moeda: o da própria pessoa, se ela usa essa moeda; senão o da página, se ela tem
  // região própria (pt-BR) e usa a moeda; senão o país principal da moeda; senão um país dela que fala a língua
  // da página (euro na página em francês: França); senão o país de reserva; senão o primeiro da lista.
  const maskCache = new Map();
  function formatLocaleFor(code) {
    if (maskCache.has(code)) return maskCache.get(code);
    const regions = Object.keys(byRegion).filter(r => byRegion[r] === code);
    const own = browserTags.find(tag => regions.includes(regionOf(tag)));
    const pageRegion = regionOf(locale) ?? likelyRegionOf(locale);
    const region = (regions.includes(pageRegion) ? pageRegion : null) ?? currencies.primary[code]
      ?? regions.find(r => languageOfRegion(r) === pageLang) ?? currencies.fallbackRegion[code] ?? regions[0];
    let tag = own ?? (region ? `${languageOfRegion(region)}-${region}` : locale);
    if (!safe(() => Intl.NumberFormat.supportedLocalesOf([tag]).length, 0)) tag = locale;
    maskCache.set(code, tag);
    return tag;
  }

  const numberFormat = (opts, code) => new Intl.NumberFormat(formatLocaleFor(code), { numberingSystem: 'latn', ...opts });
  const fractionDigits = code => safe(() => numberFormat({ style: 'currency', currency: code }, code).resolvedOptions().maximumFractionDigits, 2);
  const displayNames = safe(() => new Intl.DisplayNames([locale], { type: 'currency' }), null);

  const name = code => safe(() => displayNames?.of(code), null) ?? code;
  const symbol = code => safe(() => numberFormat({ style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }, code).formatToParts(0).find(p => p.type === 'currency')?.value, null) ?? code;
  // Lista para escolher a moeda: primeiro as prováveis (a escolhida, a da pessoa, dólar e euro), depois as outras
  // em ordem alfabética do nome no idioma da página. `find` é o texto em que a busca procura: nome, código e símbolo.
  function choices(current) {
    const likely = [...new Set([current, detect(), 'USD', 'EUR'].filter(Boolean))];
    const rest = [...new Set(Object.values(byRegion))].filter(code => !likely.includes(code)).sort((a, b) => name(a).localeCompare(name(b), locale));
    return [...likely, ...rest].map(code => ({ code, name: name(code), symbol: symbol(code), find: searchKey(`${name(code)} ${code} ${symbol(code)}`) }));
  }

  return {
    detect,
    choices,
    formatLocaleFor,
    numberFormat,
    fractionDigits,
    // Valor arredondado para leitura rápida ("R$ 2.400", "US$ 1"), com `sig` algarismos significativos.
    rounded: (n, code, sig = 2) => numberFormat({ style: 'currency', currency: code, maximumSignificantDigits: sig }, code).format(n),
    // Dinheiro sempre com os centavos que a moeda tiver, em qualquer valor (R$ 8,00; R$ 2.400,00; ¥2,400).
    // Abaixo do menor centavo, dois algarismos significativos, para nunca mostrar zero.
    exact(n, code) {
      const d = fractionDigits(code);
      const opts = { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' };
      if (n > 0 && n < 10 ** -d) opts.maximumSignificantDigits = 2;
      else Object.assign(opts, { minimumFractionDigits: d, maximumFractionDigits: d });
      return numberFormat(opts, code).format(n);
    },
    symbol,
    name,
  };
}
