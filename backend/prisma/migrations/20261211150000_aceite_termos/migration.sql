-- Prova do aceite dos Termos de uso em cada contratacao de plano (so acrescenta).
CREATE TABLE "aceites_termos" (
    "id" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "usuarioId" TEXT,
    "contexto" TEXT NOT NULL,
    "versaoTermos" TEXT NOT NULL,
    "detalhe" JSONB,
    "ip" TEXT,
    "userAgent" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "aceites_termos_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "aceites_termos_clienteId_criadoEm_idx" ON "aceites_termos"("clienteId", "criadoEm" DESC);
