-- Chave do aplicativo do Sellergy no Melhor Envio: credencial de PLATAFORMA
-- (uma so, clienteId nulo), cadastrada no CRM em Admin > Integracoes.
ALTER TYPE "TipoCredencial" ADD VALUE IF NOT EXISTS 'MELHOR_ENVIO_APP';
