-- AlterTable
ALTER TABLE "configuracoes_catalogo" ADD COLUMN "freteModo" TEXT NOT NULL DEFAULT 'FIXO',
ADD COLUMN "freteFaixas" JSONB,
ADD COLUMN "origemEntrega" JSONB;
