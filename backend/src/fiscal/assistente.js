// Assistente "Ativar nota fiscal" — regras puras (o que falta em cada passo).
// Usa as validacoes de utils/validacaoFiscal.

const {
  soDigitos, validarCnpj, validarUf, validarCep,
} = require('../utils/validacaoFiscal');

const REGIMES = ['MEI', 'Simples Nacional', 'Lucro Presumido', 'Lucro Real'];

/** O que o negocio emite: clinica = NFS-e, loja = NFC-e, os dois = ambas. */
function tiposPorSegmento(segmento) {
  const s = String(segmento || '').toUpperCase();
  if (s === 'SERVICO') return ['NFSE'];
  if (s === 'PRODUTO') return ['NFCE'];
  return ['NFSE', 'NFCE'];
}

const texto = (v) => (v === undefined || v === null ? '' : String(v).trim());

// Mensagem de cada campo (a tela mostra embaixo do campo).
const MSG_EMPRESA = {
  cnpj: (v) => (v ? 'CNPJ inválido. Confira os 14 números do cartão CNPJ.' : 'Digite o CNPJ da empresa.'),
  razaoSocial: () => 'Digite a razão social, como está no cartão CNPJ.',
  regime: () => 'Escolha o regime de impostos da empresa.',
  inscricaoMunicipal: () => 'Digite a inscrição municipal (está no alvará ou no site da prefeitura).',
  inscricao: (v) => (v ? 'Use só os números da inscrição estadual ou escreva ISENTO.' : 'Digite a inscrição estadual ou escreva ISENTO.'),
  emailEmitente: () => 'E-mail inválido. Ex.: contato@suaempresa.com.br',
  cep: (v) => (v ? 'O CEP tem 8 números. Ex.: 74000-000' : 'Digite o CEP.'),
  logradouro: () => 'Digite a rua ou avenida.',
  numero: () => 'Digite o número (ou S/N se não tiver).',
  bairro: () => 'Digite o bairro.',
  municipio: () => 'Digite a cidade.',
  uf: () => 'Escolha a UF.',
};

function resultadoComErros(campos, corpo, msgs, resumo) {
  const mensagens = Object.fromEntries(campos.map((c) => [c, msgs[c] ? msgs[c](texto(corpo[c])) : 'Confira este campo.']));
  const erro = campos.length === 1 ? mensagens[campos[0]] : `${resumo} Confira os ${campos.length} campos destacados.`;
  return { erro, campos, mensagens };
}

/**
 * Valida e normaliza o passo Empresa. `tipos` diz o que o negocio emite:
 * NFS-e pede inscricao municipal, NFC-e pede inscricao estadual (ou ISENTO).
 * Retorna { erro, campos, mensagens } ou { dados }.
 */
function validarEmpresa(corpo = {}, { tipos = [] } = {}) {
  const campos = [];
  const cnpj = soDigitos(corpo.cnpj);
  if (!validarCnpj(cnpj)) campos.push('cnpj');
  const razaoSocial = texto(corpo.razaoSocial).slice(0, 120);
  if (razaoSocial.length < 2) campos.push('razaoSocial');
  const regime = REGIMES.includes(texto(corpo.regime)) ? texto(corpo.regime) : null;
  if (!regime) campos.push('regime');
  const inscricaoMunicipal = texto(corpo.inscricaoMunicipal).slice(0, 30);
  if (tipos.includes('NFSE') && !inscricaoMunicipal) campos.push('inscricaoMunicipal');
  const inscricao = texto(corpo.inscricao).slice(0, 30).toUpperCase();
  if (tipos.includes('NFCE') && (!inscricao || (inscricao !== 'ISENTO' && !/^[\d.\-/ ]+$/.test(inscricao)))) campos.push('inscricao');
  const email = texto(corpo.emailEmitente).toLowerCase().slice(0, 120);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) campos.push('emailEmitente');
  const cep = soDigitos(corpo.cep);
  if (!cep || !validarCep(cep)) campos.push('cep');
  const logradouro = texto(corpo.logradouro).slice(0, 120);
  if (logradouro.length < 2) campos.push('logradouro');
  const numero = texto(corpo.numero).slice(0, 20);
  if (!numero) campos.push('numero');
  // Bairro e obrigatorio no endereco do emitente (NFC-e e NFS-e).
  const bairro = texto(corpo.bairro).slice(0, 60);
  if (bairro.length < 2) campos.push('bairro');
  const municipio = texto(corpo.municipio).slice(0, 80);
  if (municipio.length < 2) campos.push('municipio');
  const uf = texto(corpo.uf).toUpperCase();
  if (!uf || !validarUf(uf)) campos.push('uf');
  if (campos.length) return resultadoComErros(campos, corpo, MSG_EMPRESA, 'Faltam dados da empresa.');
  return {
    dados: {
      cnpj,
      razaoSocial,
      nomeFantasia: texto(corpo.nomeFantasia).slice(0, 120) || null,
      regime,
      inscricao: inscricao ? (inscricao === 'ISENTO' ? inscricao : soDigitos(inscricao)) : null,
      inscricaoMunicipal: inscricaoMunicipal || null,
      cnae: soDigitos(corpo.cnae).slice(0, 7) || null,
      emailEmitente: email || null,
      telefoneEmitente: soDigitos(corpo.telefoneEmitente).slice(0, 13) || null,
      logradouro,
      numero,
      complemento: texto(corpo.complemento).slice(0, 60) || null,
      bairro,
      municipio,
      uf,
      cep,
    },
  };
}

const MSG_CONFIG = {
  serie: () => 'A série é um número de 1 a 999 (quase sempre 1).',
  proximoNumero: () => 'O próximo número começa em 1 (ou continue de onde parou no outro sistema).',
  csc: (v) => (v ? 'O CSC tem pelo menos 16 caracteres. Copie do site da SEFAZ.' : 'Cole o CSC que a SEFAZ te deu.'),
  cscId: () => 'Digite o ID do CSC (o número que a SEFAZ mostra junto com o código, ex.: 000001).',
  itemListaServico: (v) => (v ? 'Use o formato 00.00 da lista de serviços (LC 116). Ex.: 06.02' : 'Digite o código do serviço (LC 116). Ex.: 06.02'),
  aliquotaIss: () => 'A alíquota do ISS é um percentual entre 0 e 5. Ex.: 2',
  ncmPadrao: (v) => (v ? 'O NCM tem 8 números. Ex.: 3304.99.90' : 'Digite o NCM dos produtos que você mais vende.'),
  cfopPadrao: () => 'O CFOP tem 4 números. Ex.: 5102',
};

/**
 * Valida o passo Configuracao: serie, proximo numero, CSC, emitir sozinho e
 * os dados tributarios que a nota exige (codigo do servico pra NFS-e; NCM e
 * CFOP padrao pra NFC-e). `tributacao` volta separado: a rota junta com o que
 * ja esta salvo (codigo IBGE da cidade etc.).
 */
function validarConfiguracao(corpo = {}, { tipos = ['NFSE', 'NFCE'] } = {}) {
  const campos = [];
  const serie = soDigitos(corpo.serie);
  if (!serie || Number(serie) < 1 || Number(serie) > 999) campos.push('serie');
  const proximo = Number(soDigitos(corpo.proximoNumero));
  if (!Number.isInteger(proximo) || proximo < 1 || proximo > 999999999) campos.push('proximoNumero');
  const csc = texto(corpo.csc).slice(0, 60);
  if (tipos.includes('NFCE') && csc.length < 16) campos.push('csc');
  // ID do CSC (Identificador do token): a SEFAZ mostra junto com o CSC, ex. 000001.
  const cscId = soDigitos(corpo.cscId).slice(0, 6);
  if (tipos.includes('NFCE') && !cscId) campos.push('cscId');

  const tributacao = {};
  if (tipos.includes('NFSE')) {
    const item = texto(corpo.itemListaServico).replace(/\s/g, '');
    const m = item.match(/^(\d{1,2})\.?(\d{2})$/);
    if (!m) campos.push('itemListaServico');
    else tributacao.itemListaServico = `${m[1].padStart(2, '0')}.${m[2]}`;
    const aliq = texto(corpo.aliquotaIss).replace(',', '.').replace('%', '');
    if (aliq) {
      const n = Number(aliq);
      if (!Number.isFinite(n) || n < 0 || n > 5) campos.push('aliquotaIss');
      else tributacao.aliquotaIss = Math.round(n * 100) / 100;
    }
  }
  if (tipos.includes('NFCE')) {
    const ncm = soDigitos(corpo.ncmPadrao);
    if (ncm.length !== 8) campos.push('ncmPadrao'); else tributacao.ncmPadrao = ncm;
    const cfop = soDigitos(corpo.cfopPadrao) || '5102';
    if (cfop.length !== 4) campos.push('cfopPadrao'); else tributacao.cfopPadrao = cfop;
  }

  if (campos.length) return resultadoComErros(campos, corpo, MSG_CONFIG, 'Faltam dados da nota.');
  return {
    dados: {
      serie: String(Number(serie)),
      proximoNumero: proximo,
      csc: csc || null,
      cscId: cscId ? cscId.padStart(6, '0') : null,
      emitirAutomatico: corpo.emitirAutomatico === true,
    },
    tributacao,
  };
}

/**
 * O que falta, por passo. Usado pela tela (bolinhas dos passos) e pra
 * liberar a nota de teste e a ativacao.
 */
function pendencias(config, {
  temCredencial = false, tipos = ['NFSE', 'NFCE'], agora = new Date(), emissaoReal = false,
} = {}) {
  const c = config || {};
  const empresa = [];
  if (!validarCnpj(c.cnpj)) empresa.push('CNPJ');
  if (!c.razaoSocial) empresa.push('razão social');
  if (!c.regime) empresa.push('regime');
  if (!c.logradouro || !c.numero || !c.municipio || !validarUf(c.uf) || !c.uf || !c.cep) empresa.push('endereço');
  if (tipos.includes('NFSE') && !c.inscricaoMunicipal) empresa.push('inscrição municipal');
  if (tipos.includes('NFCE') && !c.inscricao) empresa.push('inscrição estadual');
  if (c.logradouro && !c.bairro) empresa.push('bairro');
  const t = c.tributacao && typeof c.tributacao === 'object' ? c.tributacao : {};
  // Codigo IBGE: sai sozinho da cidade + UF (rota /empresa); sem ele a nota nao sai.
  if (c.municipio && !t.codigoMunicipio) empresa.push('cidade não encontrada no IBGE (confira o nome)');

  const certificado = [];
  if (!c.certificadoRef) certificado.push('certificado A1');
  else if (c.certificadoValidoAte && new Date(c.certificadoValidoAte).getTime() <= agora.getTime()) certificado.push('certificado válido (o atual venceu)');
  // Gravado com FISCAL_LIVE desligado: o .pfx nunca chegou no emissor.
  else if (emissaoReal && String(c.certificadoRef).startsWith('simulado:')) certificado.push('reenviar o certificado A1 (o atual foi registrado em modo simulado)');

  const configuracao = [];
  if (!c.serie) configuracao.push('série');
  if (!c.proximoNumero) configuracao.push('próximo número');
  if (tipos.includes('NFCE') && !c.csc) configuracao.push('CSC da NFC-e');
  if (tipos.includes('NFCE') && c.csc && !c.cscId) configuracao.push('ID do CSC');
  if (tipos.includes('NFSE') && !t.itemListaServico && !t.codigoTributarioMunicipio) configuracao.push('código do serviço (LC 116)');
  if (tipos.includes('NFCE') && !t.ncmPadrao) configuracao.push('NCM dos produtos');

  const emissor = [];
  if (!temCredencial) emissor.push('emissor de notas liberado pela Sellergy');

  return {
    empresa,
    certificado,
    configuracao,
    emissor,
    prontoParaTeste: !empresa.length && !certificado.length && !configuracao.length && !emissor.length,
  };
}

/** Dias ate o certificado vencer (null se nao ha certificado). */
function diasParaVencer(validoAte, agora = new Date()) {
  if (!validoAte) return null;
  return Math.ceil((new Date(validoAte).getTime() - agora.getTime()) / 86400000);
}

module.exports = { REGIMES, tiposPorSegmento, validarEmpresa, validarConfiguracao, pendencias, diasParaVencer };
