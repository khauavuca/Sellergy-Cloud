-- Envio por transportadora (Melhor Envio): peso e medidas do produto, opcoes
-- da loja, conta do lojista (tokens cifrados) e o envio de cada pedido.
ALTER TABLE "variacoes_produto" ADD COLUMN "pesoGramas" INTEGER;
ALTER TABLE "variacoes_produto" ADD COLUMN "alturaCm" DOUBLE PRECISION;
ALTER TABLE "variacoes_produto" ADD COLUMN "larguraCm" DOUBLE PRECISION;
ALTER TABLE "variacoes_produto" ADD COLUMN "comprimentoCm" DOUBLE PRECISION;

ALTER TABLE "configuracoes_catalogo" ADD COLUMN "envioConfig" JSONB;

CREATE TABLE "integracoes_frete" (
    "id" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "provedor" TEXT NOT NULL DEFAULT 'MELHOR_ENVIO',
    "dadosCifrados" BYTEA NOT NULL,
    "iv" BYTEA NOT NULL,
    "tag" BYTEA NOT NULL,
    "versaoChave" INTEGER NOT NULL DEFAULT 1,
    "expiraEm" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ATIVA',
    "contaNome" TEXT,
    "contaEmail" TEXT,
    "conectadoPorId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "integracoes_frete_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "integracoes_frete_clienteId_provedor_key" ON "integracoes_frete"("clienteId", "provedor");

CREATE TABLE "envios" (
    "id" TEXT NOT NULL,
    "clienteId" TEXT NOT NULL,
    "pedidoId" TEXT NOT NULL,
    "provedor" TEXT NOT NULL DEFAULT 'MELHOR_ENVIO',
    "servicoId" INTEGER NOT NULL,
    "servicoNome" TEXT NOT NULL,
    "transportadora" TEXT NOT NULL,
    "transportadoraId" INTEGER,
    "valorCobrado" DOUBLE PRECISION NOT NULL,
    "custoCotado" DOUBLE PRECISION NOT NULL,
    "custoEtiqueta" DOUBLE PRECISION,
    "prazoDias" INTEGER,
    "volumes" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'A_ETIQUETAR',
    "idExterno" TEXT,
    "protocolo" TEXT,
    "rastreio" TEXT,
    "erro" TEXT,
    "eventos" JSONB,
    "despesaId" TEXT,
    "compradoEm" TIMESTAMP(3),
    "impressoEm" TIMESTAMP(3),
    "impressoes" INTEGER NOT NULL DEFAULT 0,
    "postadoEm" TIMESTAMP(3),
    "entregueEm" TIMESTAMP(3),
    "canceladoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "envios_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "envios_pedidoId_key" ON "envios"("pedidoId");
CREATE UNIQUE INDEX "envios_provedor_idExterno_key" ON "envios"("provedor", "idExterno");
CREATE INDEX "envios_clienteId_status_idx" ON "envios"("clienteId", "status");
