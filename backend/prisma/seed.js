const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const prisma = new PrismaClient();

async function main() {
  console.log(' Iniciando limpeza e seed simplificado...');

  // ─── 1. Criar Usuário Administrador ───────────────
  // A senha NUNCA fica no codigo: vem de SEED_ADMIN_SENHA ou e sorteada e
  // mostrada uma unica vez. Se o administrador ja existe, a senha dele nao e
  // tocada (rodar o seed de novo nao devolve a conta a uma senha conhecida).
  const email = process.env.SEED_ADMIN_EMAIL || 'admin@sellergy.cloud';
  const existente = await prisma.usuario.findUnique({ where: { email }, select: { id: true } });

  if (existente) {
    console.log(` Usuário administrador já existe (${email}): senha mantida.`);
  } else {
    const informada = String(process.env.SEED_ADMIN_SENHA || '');
    if (informada && informada.length < 12) throw new Error('SEED_ADMIN_SENHA precisa ter ao menos 12 caracteres.');
    const senha = informada || crypto.randomBytes(15).toString('base64url');
    await prisma.usuario.create({
      data: {
        nome: 'Administrador',
        email,
        senha: await bcrypt.hash(senha, 12),
        perfil: 'ADMIN',
        deveTrocarSenha: true,
      },
    });
    console.log(` Usuário administrador criado: ${email}`);
    if (!informada) console.log(` Senha provisória (aparece só agora, troque no primeiro acesso): ${senha}`);
  }

  console.log(' Banco de dados pronto!');
}

main()
  .catch((e) => {
    console.error(' Erro no seed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
