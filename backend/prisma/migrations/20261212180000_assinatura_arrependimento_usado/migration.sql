-- O estorno integral de 7 dias vale uma vez por conta: depois de usado (ou
-- tentado), cancelar de novo segue a regra normal.

-- AlterTable
ALTER TABLE "clientes" ADD COLUMN "arrependimentoUsadoEm" TIMESTAMP(3);
