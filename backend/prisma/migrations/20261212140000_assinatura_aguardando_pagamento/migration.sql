-- Assinatura contratada que ainda nao teve o primeiro pagamento confirmado.
-- So depois do pagamento a conta vira ATIVA (ver src/assinatura/situacao.js).
-- Sozinho nesta migration: o Postgres nao deixa usar o valor novo do enum na
-- mesma transacao em que ele foi criado. A correcao dos dados fica em
-- scripts/corrigir-assinaturas-sem-pagamento.js (com modo de teste).
ALTER TYPE "StatusAssinatura" ADD VALUE IF NOT EXISTS 'AGUARDANDO_PAGAMENTO' AFTER 'TRIAL';
