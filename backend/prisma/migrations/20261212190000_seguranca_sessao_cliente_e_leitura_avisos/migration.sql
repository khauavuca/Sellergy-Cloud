-- Varredura de seguranca (11/12): a conta do cliente final ganha um corte de
-- sessao (token anterior a troca de senha deixa de valer) e os avisos da
-- equipe passam a ter leitura por pessoa.

-- AlterTable
ALTER TABLE "contas_clientes" ADD COLUMN "sessoesDesde" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "notificacoes_leituras" (
    "notificacaoId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "lidaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notificacoes_leituras_pkey" PRIMARY KEY ("notificacaoId","usuarioId")
);

-- CreateIndex
CREATE INDEX "notificacoes_leituras_usuarioId_idx" ON "notificacoes_leituras"("usuarioId");

-- AddForeignKey
ALTER TABLE "notificacoes_leituras" ADD CONSTRAINT "notificacoes_leituras_notificacaoId_fkey" FOREIGN KEY ("notificacaoId") REFERENCES "notificacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
