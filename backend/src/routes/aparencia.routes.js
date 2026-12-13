// Aparencia dos links publicos, editada em Configuracoes > Visual da loja/agenda.
//   GET /aparencia/:tipo  (loja | agenda) -> { aparencia }
//   PUT /aparencia/:tipo  -> salva (dono ou administrador)
const express = require('express');
const prisma = require('../prisma');
const middlewareAutenticacao = require('../middlewares/auth.middleware');
const { requerTenant, requerPapelPrivilegiado } = require('../middlewares/permissoes.middleware');
const crypto = require('crypto');
const { TIPOS, normalizarAparencia, aparenciaPublica } = require('../conta/aparencia');
const { uploadSeguro } = require('../seguranca/uploadSeguro');
const { aceitarUmaImagem, extensaoDeMime } = require('../middlewares/upload.middleware');
const { upload } = require('../storage/minio');

const roteador = express.Router();
roteador.use(middlewareAutenticacao, requerTenant);

const COLUNA = { loja: 'aparenciaLoja', agenda: 'aparenciaAgenda' };

// Capa e banners vao pro storage (o JSON guarda so a URL).
roteador.post('/imagem', requerPapelPrivilegiado, aceitarUmaImagem('imagem'), uploadSeguro('imagem'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ erro: 'Envie uma imagem.' });
    const key = `vitrine/${req.usuario.clienteId}/${crypto.randomBytes(8).toString('hex')}-${Date.now()}.${extensaoDeMime(req.file.mimetype)}`;
    const url = await upload({ key, body: req.file.buffer, contentType: req.file.mimetype });
    // imagemUrl: o middleware global devolve ja assinada (bucket privado).
    return res.status(201).json({ imagemUrl: url });
  } catch (e) {
    console.error('[aparencia/imagem]', e);
    return res.status(500).json({ erro: 'Erro ao enviar a imagem.' });
  }
});

roteador.get('/:tipo', async (req, res) => {
  const { tipo } = req.params;
  if (!TIPOS.includes(tipo)) return res.status(404).json({ erro: 'Tipo inválido.' });
  try {
    const c = await prisma.cliente.findUnique({ where: { id: req.usuario.clienteId }, select: { [COLUNA[tipo]]: true } });
    return res.json({ aparencia: aparenciaPublica(tipo, c?.[COLUNA[tipo]]) });
  } catch (e) {
    console.error('[aparencia/get]', e);
    return res.status(500).json({ erro: 'Erro ao carregar a aparência.' });
  }
});

roteador.put('/:tipo', requerPapelPrivilegiado, async (req, res) => {
  const { tipo } = req.params;
  if (!TIPOS.includes(tipo)) return res.status(404).json({ erro: 'Tipo inválido.' });
  const r = normalizarAparencia(tipo, req.body?.aparencia);
  if (r.erro) return res.status(422).json({ erro: r.erro, campos: r.campos });
  try {
    await prisma.cliente.update({ where: { id: req.usuario.clienteId }, data: { [COLUNA[tipo]]: r.dados } });
    return res.json({ aparencia: r.dados });
  } catch (e) {
    console.error('[aparencia/put]', e);
    return res.status(500).json({ erro: 'Erro ao salvar a aparência.' });
  }
});

module.exports = roteador;
