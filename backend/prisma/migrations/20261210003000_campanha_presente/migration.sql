ALTER TABLE "campanhas" ADD COLUMN "presente" JSONB,
ADD COLUMN "destino" TEXT,
ADD COLUMN "excluidos" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "totalResgates" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "campanha_envios" ADD COLUMN "codigo" TEXT,
ADD COLUMN "usos" INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX "campanha_envios_codigo_key" ON "campanha_envios"("codigo");

ALTER TABLE "pedidos" ADD COLUMN "desconto" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN "presenteCodigo" TEXT;
ALTER TABLE "agendamentos" ADD COLUMN "presenteCodigo" TEXT;

CREATE TABLE "campanha_resgates" (
    "id" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "campanhaId" TEXT NOT NULL,
    "envioId" TEXT NOT NULL,
    "origem" TEXT NOT NULL,
    "pedidoId" TEXT,
    "agendamentoId" TEXT,
    "valorDesconto" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "campanha_resgates_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "campanha_resgates_campanhaId_idx" ON "campanha_resgates"("campanhaId");
ALTER TABLE "campanha_resgates" ADD CONSTRAINT "campanha_resgates_campanhaId_fkey" FOREIGN KEY ("campanhaId") REFERENCES "campanhas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "campanha_resgates" ADD CONSTRAINT "campanha_resgates_envioId_fkey" FOREIGN KEY ("envioId") REFERENCES "campanha_envios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
