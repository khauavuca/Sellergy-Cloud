# 3. Mapa do código

```
Sellergy-Cloud/
├── backend/            API (Node + Express + Prisma) e worker (BullMQ)
├── frontend/           Site, app do cliente e painel admin (React + Vite + Tailwind)
├── ajuda/              Central de Ajuda (VitePress)
├── caddy/              Caddyfile (VPS sem túnel) e nginx-midia.conf (proxy do MinIO no túnel)
├── scripts/            preparar-vps.sh, backup.sh, restaurar-backup.sh
├── docs/               Regras de negócio, arquitetura, protótipos, este guia
├── docker-compose.yml             dev
├── docker-compose.prod.yml        produção
├── docker-compose.tunel.yml.exemplo   camada do túnel Cloudflare (o real fica só na VPS)
├── DEPLOY.md           produção, passo a passo
└── AGENTS.md           entrada deste guia
```

## Backend (`backend/src`)

Dois processos saem do mesmo código: a **API** (`index.js`) e o **worker**
(`worker.js`, filas BullMQ no Redis: campanhas, envio de WhatsApp, avisos).
As rotinas de hora marcada ficam em `jobs/` e nos arquivos `tarefas*.js`.

| Pasta | O que tem |
|---|---|
| `index.js` | Sobe o Express, monta as rotas, Socket.IO, CORS, CSRF, limite global |
| `routes/` | Uma rota por área (`agenda.routes.js`, `vendas.routes.js`...). `publico*.routes.js` = sem login. `admin*.routes.js` = painel. `webhooks*.routes.js` = provedores externos |
| `controllers/` | Lógica das rotas mais antigas (Venda, Financeiro, Caixa, Estoque, Relatórios...) |
| `middlewares/` | `auth` (sessão conferida no banco), `permissoes` (módulo, permissão, papel), `csrf`, `rateLimit`, `upload`, `cache` |
| `seguranca/` | Sessão, papéis do admin, TOTP, IP do visitante, auditoria, upload seguro, validação do ambiente, tetos por negócio |
| `agenda/` | Agendamento público, sinal, pacotes, encaixe (fila de espera), comissões, lembretes |
| `pedidos/` | Pedido da loja online, frete, regras de preço |
| `frete/` | Melhor Envio: cotação, compra de etiqueta, rastreio |
| `pagamentos/` | Conta de recebimento (subconta Asaas), chave do cliente |
| `assinatura/` | Mensalidade do próprio Sellergy (Asaas da plataforma), faturas, avisos |
| `adapters/` | Camada plugável: `pagamento/` (Asaas, Mercado Pago, Pagar.me), `whatsapp/` (Meta Cloud, Baileys), `fiscal/` (Focus NFe, Nuvem Fiscal), `frete/` (Melhor Envio), `ia/` (DeepSeek) |
| `services/` | Regras transversais: venda, cobrança, campanha, bot, IA, mensagem do tenant, cartão |
| `conversas/` | Caixa de entrada do WhatsApp e tempo real |
| `clientesFinais/` | Conta do cliente final (telefone + código do WhatsApp) |
| `planos/` | Catálogo de planos, recursos por plano |
| `cripto/` | Cofre (AES-256-GCM, chave por tenant) para credenciais |
| `storage/` | MinIO (S3): upload, URL assinada |
| `admin/`, `suporte/`, `conta/`, `onboarding/`, `importacao/`, `fiscal/`, `financeiro/`, `crm/`, `hoje/` | Apoio das respectivas áreas |
| `utils/` | Datas (BRT), telefone, notificações, locks, módulos por segmento |

Banco: `backend/prisma/schema.prisma` (76 modelos) e `backend/prisma/migrations/`
(SQL versionado; em produção roda `prisma migrate deploy` a cada subida).

Prefixos das rotas (em `index.js`): `/autenticacao`, `/agenda`, `/catalogo`,
`/estoque`, `/vendas`, `/financeiro`, `/pedidos`, `/frete`, `/pagamentos`,
`/fiscal`, `/crm`, `/conversas`, `/campanhas`, `/bots`, `/relatorios`,
`/conta`, `/suporte`, `/notificacoes`, `/publico/...` (sem login), `/og`
(prévia de link), `/webhooks/...`, `/admin/...` (só em `api-crm.`).

## Frontend (`frontend/src`)

Um código só gera **dois sites**: o do cliente (`npm run build`) e o painel
admin (`npm run build:painel`, modo `painel`). `utils/painel.js` decide em qual
dos dois o código está rodando.

| Pasta | O que tem |
|---|---|
| `App.jsx` | Todas as rotas |
| `pages/` | Uma página por tela. `Admin*Page` = painel. `LojaPage`, `AgendarPage`, `PedidoPublicoPage`, `MinhaContaPage` = público |
| `components/` | Por área (`agenda/`, `loja/`, `pedidos/`...). `ui/` = botões, campos, moldes de página. `ClientLayout.jsx` = menu do cliente; `AdminLayout.jsx` = menu do painel |
| `services/api.js` | Axios com cookie httpOnly e CSRF. `contaCliente.js` = sessão do cliente final |
| `store/` | Zustand: `auth.store.js`, `ui.store.js` |
| `hooks/usePermissao.js` | Esconde o que o usuário não pode (a segurança real é no backend) |
| `constants/permissoes.js` | Módulos e ações (espelho do backend) |
| `utils/ajuda.js` | Mapa tela → artigo da Central de Ajuda |
| `public/.htaccess` | Cabeçalhos de segurança e CSP do site |
| `nginx-painel.conf` | Servidor e CSP do painel admin |

Rotas do app: `/app/hoje`, `/app/agenda`, `/app/vendas`, `/app/pedidos`,
`/app/catalogo`, `/app/estoque/:aba`, `/app/financeiro/:aba`,
`/app/relatorios/:aba`, `/app/crm`, `/app/whatsapp`, `/app/campanhas`,
`/app/bots`, `/app/pagamentos`, `/app/recebimentos`, `/app/fiscal`,
`/app/pacotes`, `/app/comissoes`, `/app/devolucoes`, `/app/usuarios`,
`/app/configuracoes`, `/app/plano`, `/app/importar`.
Públicas: `/loja/:slug`, `/agendar/:slug`, `/pedido/:token`,
`/confirmar/:token`, `/encaixe/:token`, `/convite/:token`, `/conta`,
`/cadastro`, `/termos`, `/privacidade`.
Painel: `/admin/clientes`, `/admin/assinaturas`, `/admin/planos`,
`/admin/equipe`, `/admin/integracoes`, `/admin/suporte`, `/admin/saude`,
`/admin/uso`, `/admin/comunicados`.

## Onde mexer para...

| Quero | Vá em |
|---|---|
| Mudar preço ou recurso de plano | `backend/src/planos/catalogo.js` |
| Liberar módulo por segmento | `backend/src/utils/modulosSegmento.js` + `frontend/src/constants/permissoes.js` |
| Item novo no menu | `frontend/src/components/ClientLayout.jsx` (e `ajuda/.vitepress/modulos.json`) |
| Rota nova | arquivo em `backend/src/routes/` + `app.use` em `index.js` |
| Tabela ou coluna nova | `schema.prisma` + pasta nova em `prisma/migrations/` |
| Tipo novo de aviso (sino) | `backend/src/utils/notificacoes.js` (tipo, e o módulo que pode ver) |
| Provedor novo de pagamento | `backend/src/adapters/pagamento/` |
| Texto de ajuda de uma tela | `ajuda/<modulo>/` + `frontend/src/utils/ajuda.js` |
