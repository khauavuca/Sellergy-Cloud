# 2. Visão geral

## Produto

ERP na nuvem para pequeno negócio brasileiro. Cada negócio escolhe o segmento
no cadastro e recebe os módulos certos:

| Segmento | Ganha além da base |
|---|---|
| `SERVICO` (salão, clínica, estética) | Agenda |
| `PRODUTO` (loja) | Estoque |
| `HIBRIDO` | Agenda e Estoque |

Base de todo negócio: Bots/WhatsApp, CRM (clientes e conversas), Catálogo,
Financeiro, Vendas, Relatórios, Alertas, Usuários, Pagamentos e Fiscal. A fonte
única é `backend/src/utils/modulosSegmento.js` (espelho em
`frontend/src/constants/permissoes.js`).

## Pessoas e perfis

| Perfil | Quem é | Onde entra |
|---|---|---|
| `ADMIN` | Equipe do Sellergy (plataforma). Papéis: Dono, Suporte, Financeiro, Desativado | Painel `crm.sellergycloud.com` |
| `CLIENT` | Dono do negócio | `sellergycloud.com/app` |
| `ADMINISTRADOR` | Colaborador com acesso total ao negócio | idem |
| `VENDEDOR` | Colaborador com permissões por módulo (`permissoes[MODULO][acao]`) e escopo `PROPRIAS`/`TODAS` na agenda | idem |
| Cliente final | Quem compra ou agenda. Conta única por telefone, vale em todas as lojas | Loja e agenda públicas |

## Planos (preço fixo por negócio)

| Código no banco | Nome | Preço/mês | Tamanho |
|---|---|---|---|
| `BASIC` | Essencial | R$ 59 | 1 loja ou até 2 profissionais |
| `PRO` | Profissional | R$ 119 | até 5 usuários ou profissionais |
| `PREMIUM` | Negócio | R$ 199 | até 10 pessoas ou mais de uma unidade |

Teste grátis de 14 dias no cadastro. Preço, limites e recursos ficam em
`backend/src/planos/catalogo.js`; o admin pode sobrepor preço e limite pela
tela de Planos (tabela `PlanoConfig`). Trial vencido ou assinatura atrasada
deixa a conta **somente leitura**: nada é apagado.

## Endereços

| Endereço | O que é | Onde roda |
|---|---|---|
| `sellergycloud.com` | Site, landing e app do cliente (`/app/...`), loja (`/loja/:slug`) e agenda (`/agendar/:slug`) públicas | Hostinger (build automático do GitHub) |
| `api.sellergycloud.com` | API do app do cliente | VPS, porta 3333, via túnel Cloudflare |
| `api-crm.sellergycloud.com` | Mesma API, vista pelo painel admin (as rotas `/admin` só existem aqui) | idem |
| `crm.sellergycloud.com` | Painel admin (estático), atrás do Cloudflare Access | VPS, porta 8088 |
| `ajuda.sellergycloud.com` | Central de Ajuda (VitePress) | VPS, porta 8089 |
| `midia.sellergycloud.com` | Fotos e arquivos com URL assinada | VPS, proxy de leitura na frente do MinIO |

## Documentos de negócio que já existem

Leia o que for do assunto. Alguns são antigos: **quando o documento e o código
discordarem, o código vale** (e vale a pena corrigir o documento).

| Arquivo | Assunto |
|---|---|
| `docs/regras-de-negocio.md` | Catálogo × estoque, preço, vendas, cancelamento, financeiro |
| `docs/erp-arquitetura-e-operacao.md` | Arquitetura e operação dos módulos |
| `docs/fluxo-atendimento-e-pagamento.md` | Agendar → atender → fechar venda, sinal, no-show |
| `docs/assinatura-e-whatsapp.md` | Mensalidade do Sellergy (Asaas) e WhatsApp |
| `docs/frete-e-etiqueta.md` | Frete por transportadora, etiqueta, Melhor Envio |
| `docs/estoque-custo-e-nota-fiscal.md` | Custo, CMV, nota de compra |
| `docs/custos-e-ajustes-integracoes.md` | Custos das integrações e decisões |
| `docs/integracoes-pendentes.md` | O que falta ligar |
| `docs/seguranca-varredura-2026-12.md` | Varredura de segurança de 11/12/2026 e o que foi corrigido |
| `docs/fase-1-estrutura.md`, `docs/fase-2.md` | O que cada fase entregou |
| `docs/telas.md`, `docs/erp-pivo.md`, `docs/plano-de-acao-pivo.md` | Desenho da virada para ERP (histórico) |
| `DEPLOY.md` | Produção, passo a passo |
| `README.md` | **Desatualizado** (ainda fala "BotManager" e N8N). Não confie |
