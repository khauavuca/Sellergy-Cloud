// Monta modelos-demo/criar.js = cabecalho.js + o gerador de historia da
// Fashion (gerar-fashion.js) adaptado para uma conta qualquer.
// Uso: node docs/lojas-modelo/montar.js
const fs = require('fs');
const path = require('path');

const aqui = __dirname;
let g = fs.readFileSync(path.join(aqui, 'gerar-fashion.js'), 'utf8').replace(/\r\n/g, '\n');
const troca = (de, para, vezes = 1) => {
  const n = g.split(de).length - 1;
  if (n !== vezes) throw new Error(`esperava ${vezes} e achei ${n}: ${de.slice(0, 70)}`);
  g = g.split(de).join(para);
};
const corte = (inicio, fim) => {
  const a = g.indexOf(inicio); const b = g.indexOf(fim, a);
  if (a < 0 || b < 0) throw new Error(`corte nao encontrado: ${inicio.slice(0, 50)}`);
  return [a, b];
};

// 1. Fica so dos utilitarios em diante; sai o desfazer e o comeco do main.
g = g.slice(g.indexOf('// ---------- acaso com semente'));
{
  const [a] = corte('async function desfazer(clienteId) {', 'async function main() {');
  const fimCabeca = g.indexOf("  const [produtos, categorias, etapas, especialistasReais");
  g = `${g.slice(0, a)}async function historia(cliente) {\n  const clienteId = cliente.id;\n\n${g.slice(fimCabeca)}`;
}
// 2. Sai o disparo do main no fim.
g = g.slice(0, g.indexOf('main().catch('));

// 3. Datas: historia ate ontem, agenda futura por duas semanas.
troca('const FIM = [2026, 12, 9]; // ontem', 'const FIM = [2026, 12, 11]; // ontem');
troca('const FUTURO_ATE = [2026, 12, 23];', 'const FUTURO_ATE = [2026, 12, 27];');
troca("chave(t) >= '2026-12-07'", "chave(t) >= '2026-12-09'");

// 4. Profissionais e pecas de aluguel ja vem prontos da conta.
troca("for (const [nome, cats, pct] of [['Ana Beatriz', ['Cabelo', 'Maquiagem'], 40], ['Carla Mendes', ['Unhas', 'Estética Facial', 'Massagem'], 35]]) {", 'for (const [nome, cats, pct] of []) {');
troca("for (const [nome, preco] of [['Vestido de Festa Longo (aluguel)', 180], ['Vestido Midi de Paetê (aluguel)', 150]]) {", 'for (const [nome, preco] of []) {');
troca("  const fisicos = produtos.filter((p) => p.tipo === 'FISICO' && p.variacoes.length);", "  const fisicos = produtos.filter((p) => p.tipo === 'FISICO' && p.variacoes.length && !p.temDevolucao);\n  const deAluguel = produtos.filter((p) => p.tipo === 'FISICO' && p.temDevolucao);");
troca('  // ---------- clientes ----------', '  for (const p of deAluguel) for (const v of p.variacoes) aluguel.push({ variacao: v, produto: p, fora: 0 });\n\n  // ---------- clientes ----------');
troca('  for (const a of aluguel) a.variacao.estoqueAtual = Math.max(0, 3 - a.fora);\n', '');

// 5. Ritmo de cada modelo.
troca('const nVendas = poisson(4.2 * f)', 'const nVendas = poisson(M.taxaProdutos * f)');
troca('marcarAgendamentos(t, poisson(6.5 * f), false);', 'marcarAgendamentos(t, poisson(M.taxaServicos * f), false);');
troca('if (rnd() < 0.36 * Math.min(f, 1.4)) {', 'if (aluguel.length && rnd() < M.taxaAluguel * Math.min(f, 1.4)) {');
troca('  const marcarAgendamentos = (t, quantos, futuro) => {\n', '  const marcarAgendamentos = (t, quantos, futuro) => {\n    if (!profAtivos.length) return;\n');
troca('for (let i = 0; i < 185; i += 1) {', 'for (let i = 0; i < M.clientes; i += 1) {');
troca('prospecto: i >= 160,', 'prospecto: i >= M.clientes - 25,');
troca("const vendedora = rnd() < 0.35 ? um(profissionais) : null;", "const vendedora = profissionais.length && rnd() < 0.35 ? um(profissionais) : null;");

// 6. O vale so existe se a profissional existir.
troca("  out.comissoes.push({ id: novoId(), clienteId, especialistaId: carla.id,", "  if (carla) out.comissoes.push({ id: novoId(), clienteId, especialistaId: carla.id,");
troca("  somaComissao(carla.id, '2026-10', -150);", "  if (carla) somaComissao(carla.id, '2026-10', -150);");

// 6b. O resumo do estoque olha tambem as pecas de aluguel.
troca('const v = fisicos.flatMap((p) => p.variacoes.map((x) => ({ ...x, p: p.nome }))).find((x) => x.id === id);', 'const v = produtos.flatMap((p) => p.variacoes.map((x) => ({ ...x, p: p.nome }))).find((x) => x.id === id);');

// 7. Fechamento dos meses: tudo marcado como demonstracao.
troca("  await gerarSnapshot({ clienteId, ano: 2026, mes: 11, geradoPor: 'CRON' });\n", "  await gerarSnapshot({ clienteId, ano: 2026, mes: 11, geradoPor: 'DEMO' });\n");

const rodape = `
async function principal() {
  let cliente;
  if (process.env.SO_HISTORIA) {
    const dono = await prisma.usuario.findUnique({ where: { email: M.dono[1] }, select: { clienteId: true } });
    cliente = dono && await prisma.cliente.findUnique({ where: { id: dono.clienteId }, select: { id: true, nome: true, slugPublico: true } });
    if (!cliente) throw new Error('conta do modelo nao encontrada');
    if (await prisma.lead.count({ where: { clienteId: cliente.id } })) throw new Error('a conta ja tem historia');
  } else {
    cliente = await montarConta();
  }
  if (!cliente) { console.log('SIMULACAO: nada foi gravado.'); return; }
  await historia(cliente);
  console.log('PRONTO', cliente.nome, cliente.slugPublico);
}

principal().catch((e) => { console.error('ERRO', e.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
`;
const cabecalho = fs.readFileSync(path.join(aqui, 'cabecalho.js'), 'utf8').replace(/\r\n/g, '\n');
fs.writeFileSync(path.join(aqui, 'criar.js'), `${cabecalho}\n${g}${rodape}`);
console.log('criar.js montado:', (cabecalho + g + rodape).split('\n').length, 'linhas');
