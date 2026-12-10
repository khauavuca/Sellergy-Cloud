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
 * @param {string[]} [c.paragrafos]
 * @param {Array<{titulo?:string, linhas:Array<[string,string]>}>} [c.blocos]  tabelas rotulo/valor
 * @param {{texto:string, link:string}} [c.botao]
 * @param {string} [c.rodape]
 */
function montarEmail(c) {
  const paragrafos = (c.paragrafos || []).filter(Boolean);
  const blocos = (c.blocos || []).filter((b) => b && Array.isArray(b.linhas) && b.linhas.length > 0);

  const htmlBlocos = blocos.map((b) => `
        <tr><td style="padding:18px 28px 0;">
          ${b.titulo ? `<p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#8A948E;letter-spacing:.5px;">${esc(String(b.titulo).toUpperCase())}</p>` : ''}
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${b.linhas.map(([rotulo, valor]) => `
            <tr>
              <td style="padding:9px 0;border-bottom:1px solid #EEF0EC;font-size:14px;color:#5F6B64;">${esc(rotulo)}</td>
              <td style="padding:9px 0;border-bottom:1px solid #EEF0EC;font-size:14px;font-weight:600;color:#1F2A24;text-align:right;">${esc(valor)}</td>
            </tr>`).join('')}
          </table>
        </td></tr>`).join('');

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(c.assunto)}</title></head>
<body style="margin:0;padding:0;background:#F4F6F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;">${esc(paragrafos[0] || c.titulo)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F3;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E3E7E1;">
        <tr><td style="background:${VERDE};padding:18px 28px;">
          <span style="font-size:13px;font-weight:600;color:#D6EFE4;letter-spacing:.3px;">${esc(c.marca || 'Sellergy Cloud')}</span>
        </td></tr>
        <tr><td style="padding:28px 28px 0;">
          ${c.selo ? `<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#E3F4EC;color:${VERDE};font-size:12px;font-weight:700;">${esc(String(c.selo).toUpperCase())}</span>` : ''}
          <p style="margin:${c.selo ? '14px' : '0'} 0 0;font-size:20px;line-height:1.3;font-weight:700;color:#1F2A24;">${esc(c.titulo)}</p>
          ${c.destaque ? `<p style="margin:6px 0 0;font-size:34px;line-height:1.15;font-weight:800;color:#1F2A24;">${esc(c.destaque)}</p>` : ''}
          ${paragrafos.map((p) => `<p style="margin:12px 0 0;font-size:15px;line-height:1.55;color:#3D4842;">${esc(p)}</p>`).join('')}
        </td></tr>${htmlBlocos}
        ${c.botao?.link ? `<tr><td align="center" style="padding:28px;">
          <a href="${esc(c.botao.link)}" style="display:inline-block;padding:14px 28px;border-radius:10px;background:${VERDE};color:#FFFFFF;font-size:15px;font-weight:700;text-decoration:none;">${esc(c.botao.texto || 'Abrir o Sellergy')}</a>
        </td></tr>` : '<tr><td style="padding:14px;"></td></tr>'}
      </table>
      ${c.rodape ? `<p style="max-width:520px;margin:16px auto 0;font-size:12px;line-height:1.5;color:#8A948E;text-align:center;">${esc(c.rodape)}</p>` : ''}
    </td></tr>
  </table>
</body>
</html>`;

  const texto = [
    c.titulo + (c.destaque ? `: ${c.destaque}` : ''),
    ...paragrafos,
    ...blocos.flatMap((b) => ['', ...(b.titulo ? [`${b.titulo}:`] : []), ...b.linhas.map(([r, v]) => `${r}: ${v}`)]),
    ...(c.botao?.link ? ['', `${c.botao.texto || 'Abrir o Sellergy'}: ${c.botao.link}`] : []),
    ...(c.rodape ? ['', c.rodape] : []),
  ].join('\n');

  return { assunto: c.assunto, html, texto };
}

module.exports = { montarEmail, baseUrlApp };
