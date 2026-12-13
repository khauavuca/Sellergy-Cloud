ALTER TABLE "contas_clientes" ADD COLUMN "senhaHash" TEXT;
ALTER TABLE "contas_clientes" ADD COLUMN "enderecos" JSONB NOT NULL DEFAULT '[]';
