-- Frete pra fora da cidade (por estado/regiao) e frete gratis acima de um valor.
ALTER TABLE "configuracoes_catalogo" ADD COLUMN "freteRegioes" JSONB;
ALTER TABLE "configuracoes_catalogo" ADD COLUMN "freteGratisAcima" DOUBLE PRECISION;
