CREATE TABLE "contas_clientes" (
    "id" TEXT NOT NULL,
    "telefone" TEXT NOT NULL,
    "nome" TEXT,
    "email" TEXT,
    "dataNascimento" TIMESTAMP(3),
    "lembretes" BOOLEAN NOT NULL DEFAULT true,
    "ultimoAcesso" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "contas_clientes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "contas_clientes_telefone_key" ON "contas_clientes"("telefone");

CREATE TABLE "codigos_acesso_clientes" (
    "id" TEXT NOT NULL,
    "telefone" TEXT NOT NULL,
    "codigoHash" TEXT NOT NULL,
    "expiraEm" TIMESTAMP(3) NOT NULL,
    "tentativas" INTEGER NOT NULL DEFAULT 0,
    "usadoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "codigos_acesso_clientes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "codigos_acesso_clientes_telefone_criadoEm_idx" ON "codigos_acesso_clientes"("telefone", "criadoEm");
