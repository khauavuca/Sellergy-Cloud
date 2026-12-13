// Relatorios do CRM: vendas dos planos e saude de cada loja.
// Montado em /admin/relatorios (src/index.js).
//
//   GET /admin/relatorios/vendas                 -> MRR, serie mensal, carteira (admin/relatorioVendas.js)
//   GET /admin/relatorios/lojas?dias=7|30|90     -> uma linha por loja com a nota de saude
//   GET /admin/relatorios/lojas/:clienteId?dias= -> telas, cliques, fluxo e erros de uma loja

const express = require('express');
const middlewareAutenticacao = require('../middlewares/auth.middleware');
const { requerAdmin, requerPapelAdmin } = require('../middlewares/permissoes.middleware');
const { relatorioDeVendas } = require('../admin/relatorioVendas');
const { listaDeLojas, detalheDaLoja } = require('../admin/saudeLojas');

const roteador = express.Router();
roteador.use(middlewareAutenticacao);
roteador.use(requerAdmin);

roteador.get('/vendas', requerPapelAdmin('painel.ver'), async (req, res) => {
  try {
    res.json(await relatorioDeVendas());
  } catch (e) {
    console.error('[admin/relatorios/vendas]', e);
    res.status(500).json({ erro: 'Erro ao montar o relatório de vendas.' });
  }
});

roteador.get('/lojas', requerPapelAdmin('saude.ver'), async (req, res) => {
  try {
    res.json(await listaDeLojas(req.query.dias));
  } catch (e) {
    console.error('[admin/relatorios/lojas]', e);
    res.status(500).json({ erro: 'Erro ao medir a saúde das lojas.' });
  }
});

roteador.get('/lojas/:clienteId', requerPapelAdmin('saude.ver'), async (req, res) => {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.clienteId)) return res.status(404).json({ erro: 'Loja não encontrada.' });
    const dados = await detalheDaLoja(req.params.clienteId, req.query.dias);
    if (!dados) return res.status(404).json({ erro: 'Loja não encontrada.' });
    res.json(dados);
  } catch (e) {
    console.error('[admin/relatorios/lojas/:id]', e);
    res.status(500).json({ erro: 'Erro ao carregar a loja.' });
  }
});

module.exports = roteador;
