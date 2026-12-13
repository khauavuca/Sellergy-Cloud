# Guia do agente — Sellergy Cloud

Leia isto antes de mexer em qualquer coisa. É o ponto de entrada para um agente
(ou pessoa nova) trabalhar no ecossistema do Sellergy sem quebrar produção.

## O que é

Sellergy Cloud é um sistema de gestão (ERP) para pequenos negócios brasileiros:
loja, salão, clínica, prestador de serviço. Um negócio (tenant) tem agenda,
vendas, estoque, financeiro, WhatsApp, loja e agenda online, pagamentos e nota
fiscal. É multi-tenant: tudo é separado por `clienteId`.

## Leia nesta ordem

| # | Documento | Para quê |
|---|---|---|
| 1 | [docs/agente/01-regras-de-trabalho.md](docs/agente/01-regras-de-trabalho.md) | O que pode e o que não pode. Leia sempre |
| 2 | [docs/agente/02-visao-geral.md](docs/agente/02-visao-geral.md) | Produto, pessoas, planos, endereços |
| 3 | [docs/agente/03-mapa-do-codigo.md](docs/agente/03-mapa-do-codigo.md) | Onde fica cada coisa |
| 4 | [docs/agente/04-ambiente-dev.md](docs/agente/04-ambiente-dev.md) | Rodar, testar, lint |
| 5 | [docs/agente/05-producao-e-deploy.md](docs/agente/05-producao-e-deploy.md) | VPS, Hostinger, Cloudflare, como subir |
| 6 | [docs/agente/06-seguranca.md](docs/agente/06-seguranca.md) | Padrões que todo código novo segue |
| 7 | [docs/agente/07-integracoes.md](docs/agente/07-integracoes.md) | Pagamento, WhatsApp, frete, fiscal, IA, mídia |
| 8 | [docs/agente/08-armadilhas.md](docs/agente/08-armadilhas.md) | Erros que já aconteceram. Não repita |
| 9 | [docs/agente/09-fora-do-codigo.md](docs/agente/09-fora-do-codigo.md) | Central de Ajuda, Instagram, protótipos |
| 10 | [docs/agente/10-receitas.md](docs/agente/10-receitas.md) | Passo a passo das tarefas mais comuns |

## As cinco regras que mais importam

1. **Nunca leia nem imprima `.env.production`** (nem o `.env` da VPS). Segredo não vai para chat, log, commit nem documento.
2. **Commit, push e deploy só quando o dono pedir.** Todo push na branch `feat/fase-1-estrutura` publica o site sozinho.
3. **A pasta é compartilhada.** Outras sessões trabalham ao mesmo tempo. Commite só os seus arquivos, pelo nome.
4. **Toda consulta ao banco filtra por `clienteId`.** Nenhum dado de um negócio aparece para outro.
5. **Rode os testes e o ESLint antes de entregar**, e diga o que não foi testado.
