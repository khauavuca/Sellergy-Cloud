// Gera as figuras (PNG) dos itens das lojas modelo novas com o Chrome sem janela.
// Uso: node docs/lojas-modelo/figuras.js   -> docs/lojas-modelo/figuras/<modelo>/<n>.png + lista.json
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const t = fs.readFileSync(path.join(__dirname, 'cabecalho.js'), 'utf8');
const corte = t.indexOf("  servicos: {");
const MOD = { saude: { texto: t.slice(t.indexOf('  saude: {'), corte), c: { principal: '#0f766e', fundo: '#f0fdfa', claro: '#99f6e4' } }, servicos: { texto: t.slice(corte), c: { principal: '#1d4ed8', fundo: '#eff6ff', claro: '#bfdbfe' } } };
const pagina = (c, figura, capa) => `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;overflow:hidden}body{width:${capa ? 1600 : 600}px;height:${capa ? 700 : 600}px;background:linear-gradient(135deg,${capa ? c.principal : c.fundo},${capa ? '#0f172a' : c.claro});position:relative;font-family:"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif}
.a,.b{position:absolute;border-radius:50%;background:#fff}.a{width:${capa ? 620 : 500}px;height:${capa ? 620 : 500}px;right:-${capa ? 120 : 170}px;top:-${capa ? 260 : 190}px;opacity:${capa ? 0.07 : 0.45}}.b{width:${capa ? 420 : 360}px;height:${capa ? 420 : 360}px;left:-${capa ? 90 : 120}px;bottom:-${capa ? 210 : 150}px;opacity:${capa ? 0.05 : 0.35}}
.m{position:absolute;left:50%;top:50%;width:320px;height:320px;margin:-160px 0 0 -160px;border-radius:50%;background:rgba(255,255,255,.92);box-shadow:0 18px 40px rgba(15,23,42,.10);display:flex;align-items:center;justify-content:center;font-size:170px;line-height:1}</style><div class="a"></div><div class="b"></div>${capa ? '' : `<div class="m">${figura}</div>`}`;
const lista = {};
for (const [modelo, { texto, c }] of Object.entries(MOD)) {
  const dir = path.join(__dirname, 'figuras', modelo);
  fs.mkdirSync(dir, { recursive: true });
  const itens = [...texto.matchAll(/\['([^']+)', '[^']+', '(?:SERVICO|FISICO)', [\d.]+, \d+, '[^']*', '([^']+)'\],/g)].map((m) => [m[1], m[2]]);
  lista[modelo] = [];
  const tirar = (nome, figura, arq, capa) => {
    const html = path.join(dir, 'p.html');
    fs.writeFileSync(html, pagina(c, figura, capa));
    execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${capa ? '1600,700' : '600,600'}`, `--screenshot=${path.join(dir, arq)}`, 'file:///' + html.replace(/\\/g, '/')], { stdio: 'ignore' });
    lista[modelo].push({ nome, arq });
  };
  itens.forEach(([nome, figura], i) => tirar(nome, figura, `${i}.png`, false));
  tirar('__capa', '', 'capa.png', true);
  fs.rmSync(path.join(dir, 'p.html'));
  console.log(modelo, itens.length, 'figuras');
}
fs.writeFileSync(path.join(__dirname, 'figuras', 'lista.json'), JSON.stringify(lista));
