-- Sinal pago quando o horario e cancelado: AUTOMATICA (devolve sozinho) | MANUAL (o dono decide).
ALTER TABLE "clientes" ADD COLUMN "sinalDevolucao" TEXT NOT NULL DEFAULT 'AUTOMATICA';
