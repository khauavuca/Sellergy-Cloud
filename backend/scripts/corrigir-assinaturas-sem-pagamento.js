// =====================================================================
// CORRECAO DE DADOS — contas marcadas ATIVA (ou ATRASADA) sem nunca terem
// pago. Ate a migration 20261212140000 o "Assinar" gravava ATIVA na hora;
// agora quem contratou e ainda nao pagou fica em AGUARDANDO_PAGAMENTO.
//
// Criterio: assinatura no Asaas (asaasAssinaturaId) e nenhuma fatura PAGA.
// Contas criadas pelo admin sem assinatura no Asaas ficam de fora (nascem
// ATIVA de proposito, cobranca manual).
//
// Uso (na pasta backend):
//   node scripts/corrigir-assinaturas-sem-pagamento.js            -> so lista
//   node scripts/corrigir-assinaturas-sem-pagamento.js --aplicar  -> grava
// Depois de aplicar, a rotina diaria poe em somente leitura quem tem a 1a
// fatura vencida ha 3 dias ou mais.
// =====================================================================

const prisma = require('../src/prisma');

async function main() {
  const aplicar = process.argv.includes('--aplicar');
  const contas = await prisma.cliente.findMany({
    where: {
      statusAssinatura: { in: ['ATIVA', 'ATRASADA'] },
      asaasAssinaturaId: { not: null },
      faturasAssinatura: { none: { status: 'PAGA' } },
    },
    select: {
      id: true, nome: true, plano: true, cicloAssinatura: true, statusAssinatura: true, trialAte: true,
      faturasAssinatura: { where: { status: { in: ['ABERTA', 'VENCIDA'] } }, orderBy: { vencimento: 'asc' }, select: { competencia: true, valor: true, vencimento: true, status: true } },
    },
    orderBy: { nome: 'asc' },
  });

  console.log(`${contas.length} conta(s) sem nenhum pagamento confirmado:`);
  for (const c of contas) {
    const f = c.faturasAssinatura[0];
    const cobranca = f ? `${f.status} R$ ${Number(f.valor).toFixed(2)} vence ${f.vencimento.toISOString().slice(0, 10)}` : 'sem fatura em aberto';
    console.log(`- ${c.nome} (${c.id}) ${c.statusAssinatura} ${c.plano}/${c.cicloAssinatura}: ${cobranca}`);
  }
  if (!aplicar) {
    console.log('\nModo de teste: nada foi gravado. Rode com --aplicar para corrigir.');
    return;
  }
  const r = await prisma.cliente.updateMany({
    where: { id: { in: contas.map((c) => c.id) }, statusAssinatura: { in: ['ATIVA', 'ATRASADA'] } },
    data: { statusAssinatura: 'AGUARDANDO_PAGAMENTO' },
  });
  console.log(`\n${r.count} conta(s) passaram para AGUARDANDO_PAGAMENTO.`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
