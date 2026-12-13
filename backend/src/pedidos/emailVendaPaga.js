// E-mail pro dono quando o Pix de um pedido da loja cai ("venda nova").
// Desliga em Agenda e loja online (ConfiguracaoCatalogo.emailVendaPaga).
// Nunca derruba o pagamento: qualquer erro vira log.

const prisma = require('../prisma');
const { enviarEmail, esc } = require('../utils/email');
const { brl } = require('./regras');

const VERDE = '#136F4D';

function baseUrlApp() {
  return (process.env.APP_URL_PUBLICA || process.env.VITE_URL_PUBLICA || 'http://localhost:5173').replace(/\/$/, '');
}

function quando(data) {
  return new Date(data || Date.now()).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  }).replace(',', ' às');
}

/** Monta assunto, HTML e texto puro do e-mail. Pura (testavel). */
function montarEmailVendaPaga({ pedido, nomeNegocio, link }) {
  const itens = Array.isArray(pedido.itens) ? pedido.itens : [];
  const total = brl(pedido.total);
  const entrega = pedido.entrega === 'ENTREGA'
    ? `Entrega${pedido.endereco ? `: ${pedido.endereco}` : ''}`
    : 'Retirada no local';
  const assunto = `Venda nova: ${total} · pedido #${pedido.numero}`;

  const linhasItens = itens.map((i) => `
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #EEF0EC;font-size:14px;color:#1F2A24;">${esc(i.quantidade)}× ${esc(i.nome)}</td>
            <td style="padding:10px 0;border-bottom:1px solid #EEF0EC;font-size:14px;color:#1F2A24;text-align:right;white-space:nowrap;">${esc(brl((Number(i.precoUnitario) || 0) * (Number(i.quantidade) || 0)))}</td>
          </tr>`).join('');

  const linhaFrete = Number(pedido.frete) > 0 ? `
          <tr>
            <td style="padding:10px 0;font-size:14px;color:#5F6B64;">Frete</td>
            <td style="padding:10px 0;font-size:14px;color:#5F6B64;text-align:right;">${esc(brl(pedido.frete))}</td>
          </tr>` : '';

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(assunto)}</title></head>
<body style="margin:0;padding:0;background:#F4F6F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;">${esc(pedido.nomeCliente)} pagou ${esc(total)} por Pix. Pode separar.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F3;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E3E7E1;">
        <tr><td style="background:${VERDE};padding:18px 28px;">
          <span style="font-size:13px;font-weight:600;color:#D6EFE4;letter-spacing:.3px;">${esc(nomeNegocio || 'Sellergy Cloud')}</span>
        </td></tr>
        <tr><td style="padding:28px 28px 8px;">
          <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#E3F4EC;color:${VERDE};font-size:12px;font-weight:700;">PAGO POR PIX</span>
          <p style="margin:14px 0 2px;font-size:14px;color:#5F6B64;">Venda nova · pedido #${esc(pedido.numero)}</p>
          <p style="margin:0;font-size:34px;line-height:1.15;font-weight:800;color:#1F2A24;">${esc(total)}</p>
          <p style="margin:6px 0 0;font-size:13px;color:#5F6B64;">${esc(quando(pedido.pagoEm))} · estoque baixado e venda lançada</p>
        </td></tr>
        <tr><td style="padding:20px 28px 4px;">
          <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#8A948E;letter-spacing:.5px;">CLIENTE</p>
          <p style="margin:0;font-size:15px;font-weight:600;color:#1F2A24;">${esc(pedido.nomeCliente)}</p>
          <p style="margin:2px 0 0;font-size:13px;color:#5F6B64;">${esc(pedido.telefone)} · ${esc(entrega)}</p>
        </td></tr>
        <tr><td style="padding:16px 28px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${linhasItens}${linhaFrete}
          <tr>
            <td style="padding:12px 0 0;font-size:15px;font-weight:700;color:#1F2A24;">Total</td>
            <td style="padding:12px 0 0;font-size:15px;font-weight:700;color:#1F2A24;text-align:right;">${esc(total)}</td>
          </tr>
          </table>
        </td></tr>
        ${pedido.observacao ? `<tr><td style="padding:16px 28px 0;"><p style="margin:0;padding:12px 14px;border-radius:10px;background:#F7F8F6;font-size:13px;color:#3D4842;">“${esc(pedido.observacao)}”</p></td></tr>` : ''}
        <tr><td align="center" style="padding:28px;">
          <a href="${esc(link)}" style="display:inline-block;padding:14px 28px;border-radius:10px;background:${VERDE};color:#FFFFFF;font-size:15px;font-weight:700;text-decoration:none;">Abrir o pedido</a>
        </td></tr>
      </table>
      <p style="max-width:520px;margin:16px auto 0;font-size:12px;line-height:1.5;color:#8A948E;text-align:center;">
        Você recebe este aviso porque ligou “Me avisar por e-mail a cada venda” em Agenda e loja online. Dá pra desligar lá quando quiser.
      </p>
    </td></tr>
  </table>
</body>
</html>`;

  const texto = [
    `Venda nova: ${total} (pedido #${pedido.numero}), paga por Pix em ${quando(pedido.pagoEm)}.`,
    `Cliente: ${pedido.nomeCliente} · ${pedido.telefone}`,
    entrega,
    '',
    ...itens.map((i) => `${i.quantidade}x ${i.nome}`),
    '',
    `Abrir o pedido: ${link}`,
  ].join('\n');

  return { assunto, html, texto };
}

/** Busca destino e preferencia e manda. Devolve { ok, motivo? }. */
async function enviarEmailVendaPaga(pedido) {
  try {
    const [config, cliente, donos] = await Promise.all([
      prisma.configuracaoCatalogo.findUnique({ where: { clienteId: pedido.clienteId }, select: { emailVendaPaga: true } }),
      prisma.cliente.findUnique({ where: { id: pedido.clienteId }, select: { nome: true, brandNome: true, email: true } }),
      prisma.usuario.findMany({ where: { clienteId: pedido.clienteId, perfil: 'CLIENT' }, select: { email: true } }),
    ]);
    if (config && config.emailVendaPaga === false) return { ok: false, motivo: 'DESLIGADO' };
    const destinos = [...new Set(donos.map((u) => u.email).filter(Boolean))];
    if (destinos.length === 0 && cliente?.email) destinos.push(cliente.email);
    const email = montarEmailVendaPaga({
      pedido,
      nomeNegocio: cliente?.brandNome || cliente?.nome,
      link: `${baseUrlApp()}/app/pedidos`,
    });
    return await enviarEmail({ para: destinos, ...email });
  } catch (e) {
    console.error(`[pedidos/email] pedido ${pedido?.id}:`, e?.message);
    return { ok: false, motivo: 'FALHA' };
  }
}

module.exports = { montarEmailVendaPaga, enviarEmailVendaPaga };
