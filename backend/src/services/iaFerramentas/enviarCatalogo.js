// Ferramenta CATALOGO — a IA usa quando o cliente final pede pra ver o
// catalogo/produtos/o que a loja vende. Devolve o link da loja online; o PDF
// foi aposentado em 09/12 (a pagina online e melhor pro cliente final).

const { linksPublicos } = require('../linksPublicos');

const chave = 'CATALOGO';

const definicao = {
  type: 'function',
  function: {
    name: 'enviar_catalogo',
    description: 'Devolve o link do catalogo online (loja) pro cliente. Use quando o cliente pedir pra ver o catalogo, os produtos, os precos, ou "o que voces vendem/fazem".',
    parameters: { type: 'object', properties: {}, required: [] },
  },
};

/**
 * @param {Object} _argumentos sem parametros
 * @param {{clienteId:string}} contexto
 */
async function executar(_argumentos, { clienteId }) {
  const { catalogo } = await linksPublicos(clienteId).catch(() => ({ catalogo: null }));
  if (catalogo) {
    return { sucesso: true, link: catalogo, instrucao: 'Mande este link na resposta pro cliente ver os produtos e fazer o pedido.' };
  }
  return { erro: 'A loja online deste negocio esta desligada. Diga ao cliente que vai passar as opcoes por aqui mesmo e pergunte o que ele procura.' };
}

module.exports = { chave, definicao, executar };
