// =====================================================================
// Controlador de Notificações (sino + preferências de opt-in)
// =====================================================================
// Tenant isolation: toda consulta filtra por `clienteId` do JWT, e quando
// `usuarioId` está presente, também filtra pelo `req.usuario.id`. Garante
// que ninguém vê notificação de outro tenant nem de outro usuário do
// mesmo tenant.

const prisma = require('../prisma');
const { TIPOS_VALIDOS, filtroAvisosDaEquipe } = require('../utils/notificacoes');

/** Usuario com perfil e permissoes do banco (o middleware ja carregou). */
function usuarioDaVez(req) {
  return { perfil: req.usuario?.perfil, permissoes: req.usuarioAtual?.permissoes || null };
}

/**
 * O que esse usuario enxerga: as dele + os avisos da equipe que o perfil
 * permite (utils/notificacoes.js -> filtroAvisosDaEquipe).
 */
function whereVisivel(req) {
  const { id: usuarioId, clienteId } = req.usuario;
  const equipe = filtroAvisosDaEquipe(usuarioDaVez(req));
  const ou = [{ usuarioId }];
  if (equipe) ou.push({ usuarioId: null, ...equipe });
  return { clienteId, OR: ou };
}

/** Das visiveis, as ainda nao lidas POR ESSA PESSOA. */
function whereNaoLidas(req) {
  const { id: usuarioId, clienteId } = req.usuario;
  const equipe = filtroAvisosDaEquipe(usuarioDaVez(req));
  const ou = [{ usuarioId, lida: false }];
  if (equipe) ou.push({ usuarioId: null, lida: false, leituras: { none: { usuarioId } }, ...equipe });
  return { clienteId, OR: ou };
}

class NotificacaoController {

  // GET /notificacoes?limite=30&apenasNaoLidas=true
  // Lista do usuário atual + os avisos da equipe que ele pode ver.
  async listar(req, res) {
    try {
      const { id: usuarioId, clienteId } = req.usuario;
      if (!clienteId) return res.status(403).json({ error: 'Acesso negado.' });

      const limite = Math.min(parseInt(req.query.limite, 10) || 30, 100);
      const apenasNaoLidas = req.query.apenasNaoLidas === 'true';

      const [itens, totalNaoLidas] = await Promise.all([
        prisma.notificacao.findMany({
          where: apenasNaoLidas ? whereNaoLidas(req) : whereVisivel(req),
          orderBy: { criadoEm: 'desc' },
          take: limite,
          include: { leituras: { where: { usuarioId }, select: { lidaEm: true }, take: 1 } },
        }),
        prisma.notificacao.count({ where: whereNaoLidas(req) }),
      ]);

      // Aviso da equipe: "lida" e a leitura dessa pessoa, nao a de outra.
      const saida = itens.map(({ leituras, ...n }) => (n.usuarioId || n.lida || !leituras.length
        ? n
        : { ...n, lida: true, lidaEm: leituras[0].lidaEm }));
      res.json({ itens: saida, totalNaoLidas });
    } catch (e) {
      console.error('[notificacoes/listar]', e?.message);
      res.status(500).json({ error: 'Erro ao listar notificações.' });
    }
  }

  // PATCH /notificacoes/:id/lida — marca uma como lida
  async marcarLida(req, res) {
    try {
      const { id: usuarioId, clienteId } = req.usuario;
      const { id } = req.params;
      if (!clienteId) return res.status(403).json({ error: 'Acesso negado.' });

      // Confere posse antes de atualizar (tenant + dela ou aviso que pode ver)
      const notif = await prisma.notificacao.findFirst({ where: { AND: [{ id }, whereVisivel(req)] } });
      if (!notif) return res.status(404).json({ error: 'Notificação não encontrada.' });

      if (notif.usuarioId) {
        const atualizada = await prisma.notificacao.update({ where: { id }, data: { lida: true, lidaEm: new Date() } });
        return res.json(atualizada);
      }
      // Aviso da equipe: a leitura e de quem leu (nao some pros outros).
      const leitura = await prisma.notificacaoLeitura.upsert({
        where: { notificacaoId_usuarioId: { notificacaoId: id, usuarioId } },
        create: { notificacaoId: id, usuarioId },
        update: {},
      });
      return res.json({ ...notif, lida: true, lidaEm: leitura.lidaEm });
    } catch (e) {
      console.error('[notificacoes/marcarLida]', e?.message);
      res.status(500).json({ error: 'Erro ao marcar notificação.' });
    }
  }

  // PATCH /notificacoes/todas-lidas — marca todas do usuário como lidas
  async marcarTodasLidas(req, res) {
    try {
      const { id: usuarioId, clienteId } = req.usuario;
      if (!clienteId) return res.status(403).json({ error: 'Acesso negado.' });

      const equipe = filtroAvisosDaEquipe(usuarioDaVez(req));
      const [dela, avisos] = await Promise.all([
        prisma.notificacao.updateMany({ where: { clienteId, usuarioId, lida: false }, data: { lida: true, lidaEm: new Date() } }),
        equipe
          ? prisma.notificacao.findMany({
            where: { clienteId, usuarioId: null, lida: false, leituras: { none: { usuarioId } }, ...equipe },
            select: { id: true }, orderBy: { criadoEm: 'desc' }, take: 1000,
          })
          : [],
      ]);
      if (avisos.length) {
        await prisma.notificacaoLeitura.createMany({ data: avisos.map((n) => ({ notificacaoId: n.id, usuarioId })), skipDuplicates: true });
      }
      res.json({ atualizadas: dela.count + avisos.length });
    } catch (e) {
      console.error('[notificacoes/marcarTodasLidas]', e?.message);
      res.status(500).json({ error: 'Erro ao marcar todas as notificações.' });
    }
  }

  // GET /notificacoes/preferencias — lista preferências do usuário atual.
  // Retorna todos os tipos válidos com status (default ativo se nunca configurado).
  async listarPreferencias(req, res) {
    try {
      const { id: usuarioId, clienteId } = req.usuario;
      if (!clienteId) return res.status(403).json({ error: 'Acesso negado.' });

      const salvas = await prisma.preferenciaNotificacao.findMany({
        where: { usuarioId },
      });
      const mapaSalvas = new Map(salvas.map((p) => [p.tipo, p.ativa]));

      const itens = Array.from(TIPOS_VALIDOS).map((tipo) => ({
        tipo,
        ativa: mapaSalvas.has(tipo) ? mapaSalvas.get(tipo) : true,
      }));

      res.json(itens);
    } catch (e) {
      console.error('[notificacoes/listarPreferencias]', e?.message);
      res.status(500).json({ error: 'Erro ao listar preferências.' });
    }
  }

  // PUT /notificacoes/preferencias/:tipo — { ativa: bool }
  async atualizarPreferencia(req, res) {
    try {
      const { id: usuarioId, clienteId } = req.usuario;
      const { tipo } = req.params;
      const { ativa } = req.body;
      if (!clienteId) return res.status(403).json({ error: 'Acesso negado.' });
      if (!TIPOS_VALIDOS.has(tipo)) return res.status(422).json({ error: 'Tipo inválido.' });
      if (typeof ativa !== 'boolean') return res.status(422).json({ error: 'Campo "ativa" precisa ser true ou false.' });

      const pref = await prisma.preferenciaNotificacao.upsert({
        where: { usuarioId_tipo: { usuarioId, tipo } },
        create: { usuarioId, tipo, ativa },
        update: { ativa },
      });
      res.json(pref);
    } catch (e) {
      console.error('[notificacoes/atualizarPreferencia]', e?.message);
      res.status(500).json({ error: 'Erro ao salvar preferência.' });
    }
  }
}

module.exports = new NotificacaoController();
