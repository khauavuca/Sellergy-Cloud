// Modelo unico dos e-mails do Sellergy pro dono do negocio (avisos do plano,
// boas-vindas, comprovante, resumo do caixa). Mesmo visual do e-mail de venda
// paga. PURO: recebe o conteudo e devolve { html, texto }.

const { esc } = require('./email');

const VERDE = '#136F4D';

function baseUrlApp() {
  return (process.env.APP_URL_PUBLICA || process.env.VITE_URL_PUBLICA || 'http://localhost:5173').replace(/\/$/, '');
}

/**
 * @param {object} c
 * @param {string} c.assunto
 * @param {string} [c.marca]      faixa do topo (nome do negocio ou "Sellergy Cloud")
 * @param {string} [c.selo]       etiqueta curta acima do titulo
 * @param {string} c.titulo
 * @param {string} [c.destaque]   numero grande (ex.: R$ 1.234,00)
 * @param {string} [c.saudacao]   ex.: "Olá, Studio Ana!"
 * @param {string[]} [c.paragrafos]
 * @param {Array<{titulo?:string, linhas:Array<[string,string]>}>} [c.blocos]  tabelas rotulo/valor
 * @param {{texto:string, link:string}} [c.botao]
 * @param {string} [c.rodape]
 */
function montarEmail(c) {
  const paragrafos = (c.paragrafos || []).filter(Boolean);
  const blocos = (c.blocos || []).filter((b) => b && Array.isArray(b.linhas) && b.linhas.length > 0);

  const htmlBlocos = blocos.map((b) => `
        <tr><td style="padding:22px 36px 0;">
          ${b.titulo ? `<p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#8A948E;letter-spacing:.5px;">${esc(String(b.titulo).toUpperCase())}</p>` : ''}
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${b.linhas.map(([rotulo, valor]) => `
            <tr>
              <td style="padding:9px 0;border-bottom:1px solid #EEF0EC;font-size:14px;color:#5F6B64;">${esc(rotulo)}</td>
              <td style="padding:9px 0;border-bottom:1px solid #EEF0EC;font-size:14px;font-weight:600;color:#1F2A24;text-align:right;">${esc(valor)}</td>
            </tr>`).join('')}
          </table>
        </td></tr>`).join('');

  const base = baseUrlApp();
  const logo = `${base}/logo-sellergy.png`;
  const marca = c.marca || 'Sellergy Cloud';
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(c.assunto)}</title></head>
<body style="margin:0;padding:0;background:#F4F6F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;">${esc(paragrafos[0] || c.titulo)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F3;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
        <tr><td style="padding:0 4px 18px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="vertical-align:middle;"><img src="${esc(logo)}" width="32" height="32" alt="Sellergy Cloud" style="display:block;border:0;border-radius:8px;"></td>
            <td style="vertical-align:middle;padding-left:10px;font-size:16px;font-weight:700;color:#1F2A24;letter-spacing:-.2px;">${esc(marca)}</td>
          </tr></table>
        </td></tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #E3E7E1;">
        <tr><td style="height:4px;background:${VERDE};font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td style="padding:32px 36px 0;">
          ${c.selo ? `<p style="margin:0 0 10px;font-size:12px;font-weight:700;color:${VERDE};letter-spacing:.8px;">${esc(String(c.selo).toUpperCase())}</p>` : ''}
          <h1 style="margin:0;font-size:22px;line-height:1.3;font-weight:700;color:#1F2A24;">${esc(c.titulo)}</h1>
          ${c.destaque ? `<p style="margin:8px 0 0;font-size:34px;line-height:1.15;font-weight:800;color:#1F2A24;">${esc(c.destaque)}</p>` : ''}
          ${c.saudacao ? `<p style="margin:20px 0 0;font-size:15px;line-height:1.6;color:#3D4842;">${esc(c.saudacao)}</p>` : ''}
          ${paragrafos.map((p, i) => `<p style="margin:${i === 0 && !c.saudacao ? '20px' : '12px'} 0 0;font-size:15px;line-height:1.6;color:#3D4842;">${esc(p)}</p>`).join('')}
        </td></tr>${htmlBlocos}
        ${c.botao?.link ? `<tr><td style="padding:28px 36px 0;">
          <a href="${esc(c.botao.link)}" style="display:inline-block;padding:13px 26px;border-radius:8px;background:${VERDE};color:#FFFFFF;font-size:15px;font-weight:600;text-decoration:none;">${esc(c.botao.texto || 'Abrir o Sellergy')}</a>
        </td></tr>` : ''}
        <tr><td style="padding:32px 36px 32px;">
          <p style="margin:0;padding-top:20px;border-top:1px solid #EEF0EC;font-size:14px;line-height:1.6;color:#5F6B64;">Ficou com alguma dúvida? Fale com o suporte pelo próprio sistema ou veja a Central de Ajuda.<br><strong style="color:#1F2A24;">Equipe Sellergy Cloud</strong></p>
        </td></tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
        <tr><td style="padding:20px 4px 0;font-size:12px;line-height:1.6;color:#8A948E;text-align:center;">
          ${c.rodape ? `${esc(c.rodape)}<br>` : ''}
          <a href="https://ajuda.sellergycloud.com" style="color:#5F6B64;text-decoration:underline;">Central de Ajuda</a> &nbsp;·&nbsp; <a href="${esc(base)}" style="color:#5F6B64;text-decoration:underline;">sellergycloud.com</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const texto = [
    c.titulo + (c.destaque ? `: ${c.destaque}` : ''),
    ...(c.saudacao ? ['', c.saudacao] : []),
    ...paragrafos,
    ...blocos.flatMap((b) => ['', ...(b.titulo ? [`${b.titulo}:`] : []), ...b.linhas.map(([r, v]) => `${r}: ${v}`)]),
    ...(c.botao?.link ? ['', `${c.botao.texto || 'Abrir o Sellergy'}: ${c.botao.link}`] : []),
    '', 'Ficou com alguma dúvida? Fale com o suporte pelo próprio sistema ou veja a Central de Ajuda.', 'Equipe Sellergy Cloud',
    ...(c.rodape ? ['', c.rodape] : []),
  ].join('\n');

  return { assunto: c.assunto, html, texto };
}

module.exports = { montarEmail, baseUrlApp };
