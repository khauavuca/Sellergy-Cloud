// Cotacao de transportadoras pra loja online (checkout) e pro pedido.
// O navegador manda so variacaoId + quantidade + CEP: peso, medidas e preco
// saem do banco, e o valor do frete sai do Melhor Envio. Nada de valor vindo
// do cliente entra na conta.
const crypto = require('crypto');
const prisma = require('../prisma');
const me = require('../adapters/frete/melhorEnvio');
const { ambiente } = require('./ambiente');
const { contaAtiva, tokenDoTenant, marcarReconectar } = require('./integracao');
const { envioPronto, montarProdutos, idOpcao } = require('./envioConfig');

// Mesma sacola + mesmo CEP em poucos minutos nao bate na API de novo
// (o cliente troca de opcao, volta, fecha o pedido).
const TTL_MS = 5 * 60 * 1000;
const MAX_CACHE = 500;
const cache = new Map(); // chave -> { ate, opcoes }

function chaveCache(clienteId, cepOrigem, cepDestino, produtos, servicos, declararValor) {
  const base = JSON.stringify([clienteId, cepOrigem, cepDestino, servicos, declararValor, produtos.map((p) => [p.id, p.quantidade, p.pesoKg, p.alturaCm, p.larguraCm, p.comprimentoCm, p.valor])]);
  return crypto.createHash('sha256').update(base).digest('hex');
}

function guardar(chave, opcoes) {
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
  cache.set(chave, { ate: Date.now() + TTL_MS, opcoes });
}

/** A loja oferece transportadora? (entrega por envio escolhida + app configurado + opcoes da loja + conta conectada) */
async function transportadoraDisponivel(clienteId, config) {
  if (config?.entregaModo !== 'ENVIO') return false;
  if (!ambiente().configurado || !config?.aceitaEntrega || !envioPronto(config.envioConfig)) return false;
  return contaAtiva(clienteId);
}

async function carregarMedidas(clienteId, ids) {
  const lista = await prisma.variacaoProduto.findMany({
    where: { id: { in: ids }, produto: { clienteId, tipo: 'FISICO', visibilidade: 'ATIVO' } },
    select: { id: true, preco: true, pesoGramas: true, alturaCm: true, larguraCm: true, comprimentoCm: true },
  });
  return new Map(lista.map((v) => [v.id, v]));
}

/**
 * Opcoes de transportadora pra uma sacola e um CEP.
 * Falha de rede/provedor NAO derruba o checkout: devolve { opcoes: [], motivo }.
 * @param {{ clienteId:string, config:Object, cepDestino:string, itens:Array<{variacaoId, quantidade}>, semCache?:boolean }} p
 * @returns {Promise<{ opcoes: Array, subtotal?: number, estimado?: boolean, motivo?: string }>}
 */
async function cotarTransportadoras({ clienteId, config, cepDestino, itens, semCache = false }) {
  const cep = String(cepDestino || '').replace(/\D/g, '');
  if (cep.length !== 8) return { opcoes: [], motivo: 'CEP_INVALIDO' };
  if (!(await transportadoraDisponivel(clienteId, config))) return { opcoes: [], motivo: 'SEM_INTEGRACAO' };
  const envio = config.envioConfig;
  const variacoes = await carregarMedidas(clienteId, itens.map((i) => i.variacaoId));
  const montado = montarProdutos(itens, variacoes, envio);
  if (montado.erro) return { opcoes: [], motivo: montado.codigo };
  const subtotal = Math.round(montado.produtos.reduce((t, p) => t + p.valor * p.quantidade, 0) * 100) / 100;

  const chave = chaveCache(clienteId, envio.remetente.cep, cep, montado.produtos, envio.servicos, envio.declararValor !== false);
  const guardado = !semCache && cache.get(chave);
  let cotadas;
  if (guardado && guardado.ate > Date.now()) {
    cotadas = guardado.opcoes;
  } else {
    try {
      const token = await tokenDoTenant(clienteId);
      cotadas = await me.cotar(token, {
        cepOrigem: envio.remetente.cep, cepDestino: cep, produtos: montado.produtos, servicos: envio.servicos, declararValor: envio.declararValor !== false,
      });
    } catch (e) {
      if (e?.status === 401) await marcarReconectar(clienteId);
      // So o codigo no log: sem CEP, sem itens, sem token.
      console.error('[frete/cotar]', clienteId, e?.status || e?.codigo || 'erro', e?.message);
      return { opcoes: [], motivo: e?.status === 422 ? 'CEP_NAO_ATENDIDO' : 'INDISPONIVEL' };
    }
    guardar(chave, cotadas);
  }

  // Loja que ja tinha ligado um servico que exige agencia: ele nao e oferecido.
  const bloqueados = await require('./servicos').servicosBloqueados();
  const ativos = new Set(envio.servicos.filter((id) => !bloqueados.has(id)));
  const dias = Number(envio.diasPostagem) || 0;
  const opcoes = cotadas
    // So o que a loja ligou; e um pacote por etiqueta (Correios, Loggi e J&T
    // nao aceitam varios volumes num envio so).
    .filter((o) => ativos.has(o.servicoId) && o.volumes.length === 1)
    .map((o) => ({
      id: idOpcao(o.servicoId),
      servicoId: o.servicoId,
      nome: o.servicoNome,
      transportadora: o.transportadora,
      transportadoraId: o.transportadoraId,
      custo: o.preco,
      valor: o.preco,
      prazoDias: o.prazoDias ? o.prazoDias + dias : null,
      volumes: o.volumes,
    }))
    .sort((a, b) => a.valor - b.valor);

  // Frete gratis da loja: vale pra opcao mais barata (a loja paga a etiqueta).
  if (opcoes.length && Number(config.freteGratisAcima) > 0 && subtotal >= Number(config.freteGratisAcima)) opcoes[0].valor = 0;
  return { opcoes, subtotal, estimado: montado.estimado, valorDeclarado: envio.declararValor !== false ? subtotal : 0, motivo: opcoes.length ? undefined : 'CEP_NAO_ATENDIDO' };
}

/** O que o cliente final pode ver de uma opcao (sem custo interno nem volumes). */
function opcaoPublica(o) {
  return {
    id: o.id, tipo: 'TRANSPORTADORA', nome: o.nome, transportadora: o.transportadora,
    logo: o.transportadoraId ? `/publico/loja/logo-transportadora/${o.transportadoraId}` : null,
    valor: o.valor, prazoDias: o.prazoDias,
  };
}

module.exports = { cotarTransportadoras, transportadoraDisponivel, opcaoPublica, _internos: { cache, chaveCache } };
