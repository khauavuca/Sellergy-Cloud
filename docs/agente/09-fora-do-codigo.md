# 9. O que existe fora do código da API e do app

## Central de Ajuda (`ajuda/`, ajuda.sellergycloud.com)

Site estático (VitePress) para o cliente final, organizado **igual ao menu do
sistema**. Detalhes em `ajuda/README.md`.

- Um módulo = uma pasta (`ajuda/agenda/`, `ajuda/vendas/`...). Artigo novo: copie `ajuda/MODELO-DE-ARTIGO.md`.
- Lista e ordem dos módulos: `ajuda/.vitepress/modulos.json` (espelha `ClientLayout.jsx`).
- O botão de ajuda de cada tela aponta para o artigo por `frontend/src/utils/ajuda.js`.
- Prints em `ajuda/public/prints/<modulo>/`. Pendências em `ajuda/PENDENCIAS.md`. Mudanças do sistema em `ajuda/novidades.md`.
- **Regra:** mudou uma tela ou um fluxo, atualize o artigo correspondente no mesmo trabalho.
- Texto para leigo: frases curtas, sem jargão, passo a passo numerado, do jeito que o botão está escrito na tela.

## Protótipos e relatórios (`docs/`)

- `docs/prototipo/`: protótipos navegáveis (cliente e admin, separados).
- `docs/relatorio-testes-uso.html`, `docs/testes-integracoes.html`: roteiros e resultados de teste.

## Instagram (@sellergycloud)

Material em `C:\Users\khaua\dev\sellergy-instagram` (fora deste repositório).

- Linha editorial: um post por nicho, na ordem dor → sistema → solução → chamada para o direct. Estratégia em `ESTRATEGIA.md` daquela pasta.
- Reels feitos em HTML com HyperFrames (`reel-1/`, `reel-2/`). Narração com voz profissional (ElevenLabs); o dono recusou a voz gratuita.
- Em print de tela: esconder dado pessoal real, QR Code sempre borrado, preço de módulo escondido.
- Publicar ou agendar é sempre com o OK dele para aquele post. O login é dele. Nunca compartilhar no Facebook pessoal.

## Contas e painéis externos (todos do dono)

| Serviço | Para quê |
|---|---|
| GitHub `khauavuca/Sellergy-Cloud` | Código. Branch de trabalho e de publicação: `feat/fase-1-estrutura` |
| Hostinger | Hospedagem do site, com publicação automática do GitHub |
| Locaweb | VPS de produção |
| Cloudflare | DNS, túnel, Access do painel |
| Asaas | Mensalidade do Sellergy (conta da plataforma) |
| Meta (WhatsApp Cloud API) | App do Sellergy para o canal oficial |
| Melhor Envio | App do Sellergy para frete |
| Backblaze B2 | Backups cifrados |

O agente não cria conta, não aceita termos e não muda configuração nesses
painéis sem pedido explícito.

## O que não é Sellergy

O dono também trabalha na VUCA (Central de vídeos, QA no Jira, sistemas
VucaFood e Retaguarda). Isso é outro projeto, com outras regras e outras
credenciais (inclusive os créditos de voz). Não misture.
