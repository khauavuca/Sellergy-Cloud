-- Entrada do aluguel: % do preco pago na reserva (o restante vira conta a receber).
ALTER TABLE "produtos" ADD COLUMN "entradaPercentual" INTEGER;
-- Pedido com item de aluguel: quanto se paga agora (null = paga tudo).
ALTER TABLE "pedidos" ADD COLUMN "valorEntrada" DOUBLE PRECISION;
