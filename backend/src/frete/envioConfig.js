// Opcoes de envio por transportadora da loja (ConfiguracaoCatalogo.envioConfig)
// e a montagem do pacote a partir dos itens do pedido. Tudo PURO, testado em
// envioConfig.test.js.
const { validarCpf, validarCnpj } = require('../utils/validacaoFiscal');

const MAX_SERVICOS = 40;
// Limites largos (o agregador recusa o que a transportadora nao leva).
const LIM = { pesoGramas: [1, 120000], cm: [0.5, 200] };

const texto = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const digitos = (v) => String(v ?? '').replace(/\D/g, '');
const numero = (v) => {
  if (typeof v === 'number') return v;
  const t = String(v ?? '').trim();
  if (t === '') return NaN;
  return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
};

/** Medida em cm (1 casa) ou null se vazio; undefined se invalida. */
function lerCm(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = numero(v);
  if (!(n >= LIM.cm[0] && n <= LIM.cm[1])) return undefined;
  return Math.round(n * 10) / 10;
}

/** Peso em gramas (inteiro) ou null se vazio; undefined se invalido. */
function lerGramas(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = numero(v);
  if (!(n >= LIM.pesoGramas[0] && n <= LIM.pesoGramas[1])) return undefined;
  return Math.round(n);
}

/**
 * Peso e medidas de uma variacao vindos do formulario.
 * @returns {{ dados: {pesoGramas, alturaCm, larguraCm, comprimentoCm} } | { erro: string }}
 */
function normalizarMedidas(b) {
  const dados = {
    pesoGramas: lerGramas(b?.pesoGramas),
    alturaCm: lerCm(b?.alturaCm),
    larguraCm: lerCm(b?.larguraCm),
    comprimentoCm: lerCm(b?.comprimentoCm),
  };
  if (dados.pesoGramas === undefined) return { erro: 'Confira o peso (em gramas, de 1 g a 120 kg).' };
  if ([dados.alturaCm, dados.larguraCm, dados.comprimentoCm].includes(undefined)) return { erro: 'Confira as medidas (em cm, de 0,5 a 200).' };
  return { dados };
}

function normalizarRemetente(r) {
  if (!r || typeof r !== 'object') return { erro: 'Informe os dados de quem envia.' };
  const documento = digitos(r.documento);
  const rem = {
    nome: texto(r.nome, 80),
    documento,
    telefone: digitos(r.telefone).slice(0, 13),
    email: texto(r.email, 120).toLowerCase(),
    cep: digitos(r.cep),
    rua: texto(r.rua, 120),
    numero: texto(r.numero, 20),
    complemento: texto(r.complemento, 60),
    bairro: texto(r.bairro, 80),
    cidade: texto(r.cidade, 80),
    uf: texto(r.uf, 2).toUpperCase(),
  };
  if (rem.nome.length < 2) return { erro: 'Informe o nome de quem envia.' };
  if (!(documento.length === 11 ? validarCpf(documento) : documento.length === 14 && validarCnpj(documento))) return { erro: 'Informe um CPF ou CNPJ válido de quem envia.' };
  if (rem.telefone.length < 10) return { erro: 'Informe o telefone de quem envia, com DDD.' };
  if (rem.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rem.email)) return { erro: 'Confira o e-mail de quem envia.' };
  if (rem.cep.length !== 8) return { erro: 'Informe o CEP de onde saem os pacotes.' };
  if (rem.rua.length < 2 || !rem.numero || rem.bairro.length < 2 || rem.cidade.length < 2 || !/^[A-Z]{2}$/.test(rem.uf)) {
    return { erro: 'Complete o endereço de onde saem os pacotes (rua, número, bairro, cidade e UF).' };
  }
  return { remetente: rem };
}

/**
 * Configuracao valida, ou { erro }. Entrada do formulario:
 * { servicos:[id], pacotePadrao:{...}, diasPostagem, declararValor, remetente:{...} }
 */
function normalizarEnvioConfig(b) {
  if (!b || typeof b !== 'object') return { erro: 'Confira as opções de transportadora.' };
  const servicos = [...new Set((Array.isArray(b.servicos) ? b.servicos : []).map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0 && x < 100000))].slice(0, MAX_SERVICOS);
  const pacote = normalizarMedidas(b.pacotePadrao || {});
  if (pacote.erro) return { erro: `Pacote padrão: ${pacote.erro}` };
  const dias = b.diasPostagem === '' || b.diasPostagem == null ? 0 : Math.round(numero(b.diasPostagem));
  if (!(dias >= 0 && dias <= 30)) return { erro: 'Os dias pra postar vão de 0 a 30.' };
  const config = { servicos, pacotePadrao: pacote.dados, diasPostagem: dias, declararValor: b.declararValor !== false, remetente: null };
  // Com transportadora ligada o pacote padrao e obrigatorio: sem ele, produto
  // sem peso e medidas no cadastro nao e cotado e o cliente fica sem frete.
  if (servicos.length && !pacoteCompleto(pacote.dados)) {
    return { erro: 'Informe o pacote padrão (peso, altura, largura e comprimento) na aba "Pacote e prazo".', campo: 'pacotePadrao' };
  }
  if (b.remetente || servicos.length) {
    const r = normalizarRemetente(b.remetente);
    if (r.erro) return r;
    config.remetente = r.remetente;
  }
  return { config };
}

const pacoteCompleto = (p) => Boolean(p && p.pesoGramas > 0 && p.alturaCm > 0 && p.larguraCm > 0 && p.comprimentoCm > 0);

/** A loja pode oferecer transportadora no checkout? (falta ainda a conta conectada) */
function envioPronto(config) {
  return Boolean(config && Array.isArray(config.servicos) && config.servicos.length && config.remetente?.cep && pacoteCompleto(config.pacotePadrao));
}

/**
 * Itens do pedido -> produtos pra cotacao (o agregador faz o empacotamento).
 * Cada item usa o peso/medidas da variacao; o que faltar vem do pacote padrao.
 * @param {Array<{variacaoId, quantidade, precoUnitario?}>} itens
 * @param {Map<string, {pesoGramas, alturaCm, larguraCm, comprimentoCm, preco}>} variacoes
 * @returns {{ produtos: Array, estimado: boolean } | { erro: string, codigo: string }}
 */
function montarProdutos(itens, variacoes, config) {
  const padrao = config?.pacotePadrao || {};
  const produtos = [];
  let estimado = false;
  for (const it of itens || []) {
    const v = variacoes.get(it.variacaoId);
    if (!v) return { erro: 'Produto indisponível.', codigo: 'PRODUTO_INDISPONIVEL' };
    const m = {
      pesoGramas: v.pesoGramas ?? padrao.pesoGramas ?? null,
      alturaCm: v.alturaCm ?? padrao.alturaCm ?? null,
      larguraCm: v.larguraCm ?? padrao.larguraCm ?? null,
      comprimentoCm: v.comprimentoCm ?? padrao.comprimentoCm ?? null,
    };
    if (!m.pesoGramas || !m.alturaCm || !m.larguraCm || !m.comprimentoCm) {
      return { erro: 'Um produto está sem peso e medidas.', codigo: 'SEM_MEDIDAS' };
    }
    if (v.pesoGramas == null || v.alturaCm == null || v.larguraCm == null || v.comprimentoCm == null) estimado = true;
    produtos.push({
      id: it.variacaoId,
      quantidade: it.quantidade,
      pesoKg: Math.round(m.pesoGramas) / 1000,
      alturaCm: m.alturaCm,
      larguraCm: m.larguraCm,
      comprimentoCm: m.comprimentoCm,
      valor: Math.round(Number(it.precoUnitario ?? v.preco ?? 0) * 100) / 100,
    });
  }
  if (!produtos.length) return { erro: 'A sacola está vazia.', codigo: 'SEM_ITENS' };
  return { produtos, estimado };
}

/** Id da opcao no checkout: "ME:<servicoId>". PROPRIA = entrega da loja. */
const idOpcao = (servicoId) => `ME:${servicoId}`;
function lerIdOpcao(v) {
  const m = /^ME:(\d{1,6})$/.exec(String(v || ''));
  return m ? Number(m[1]) : null;
}

module.exports = {
  normalizarMedidas, normalizarRemetente, normalizarEnvioConfig, envioPronto, montarProdutos, idOpcao, lerIdOpcao,
};
