# 5. Produção e deploy

O passo a passo completo está no `DEPLOY.md`. Aqui vai o que o agente precisa
ter na cabeça.

## Peças

| Peça | Onde | Como atualiza |
|---|---|---|
| Site e app do cliente | Hostinger (`sellergycloud.com`) | **Sozinho, a cada push** na branch `feat/fase-1-estrutura` (diretório `frontend`, `npm run build`, saída `dist`) |
| API e worker | VPS Locaweb `177.153.71.32` (1 GB de RAM), Docker | `git pull` + `docker compose ... up -d --build` |
| Painel admin | VPS, arquivos estáticos em `/srv/sellergy/painel` | Build local (`npm run build:painel`) + envio por `tar` via ssh |
| Central de Ajuda | VPS, estáticos em `/srv/sellergy/ajuda` | Build do VitePress + envio |
| Banco, Redis, MinIO | VPS, rede interna do Docker | Sobem com o compose |
| DNS, HTTPS e túnel | Cloudflare | Painel do Cloudflare (é do dono) |

A VPS **não tem porta aberta** além da 22. O HTTPS é do Cloudflare e chega por
um túnel (`cloudflared` no host) até `127.0.0.1`: 3333 (API), 8088 (painel),
8089 (ajuda), 9000 (proxy de leitura da mídia). O Caddy só existe para uma VPS
sem túnel.

## Acesso à VPS

- Sempre `ssh deploy@177.153.71.32`. **Nunca como root, e nunca em laço**: o fail2ban bloqueia o IP.
- Junte os comandos numa conexão só quando der.
- O usuário `deploy` tem sudo sem senha e está no grupo docker: trate cada comando como root.

## Subir backend

```bash
ssh deploy@177.153.71.32 'cd ~/Sellergy-Cloud && git pull && \
  docker compose -f docker-compose.prod.yml -f docker-compose.tunel.yml up -d --build && \
  docker image prune -f'
curl -s -o /dev/null -w "%{http_code}\n" https://api.sellergycloud.com/saude   # 200
```

Sempre com **os dois arquivos** de compose. Só com o `prod.yml` o Caddy sobe, a
API perde a porta e o `api.` responde 502.

Depois de subir: `docker ps` (backend e worker `healthy`), log dos primeiros
minutos sem erro, e `docker logs sellergy_cloud_prod-migrate` se havia migração.

## Subir painel admin

```bash
cd frontend && npm run build:painel
tar -C dist-painel -czf - . | ssh deploy@177.153.71.32 'tar -C /srv/sellergy/painel -xzf -'
```

Mudou só um arquivo de configuração montado no container (`nginx-painel.conf`,
`caddy/nginx-midia.conf`)? Recrie o container: `... up -d --force-recreate painel`.

## Ordem quando a mudança pega front e back

O push publica o **site** na hora; o backend só muda quando alguém sobe a VPS.
Se o front novo depende de rota nova, suba a VPS logo depois do push. Se o
backend novo quebra o front antigo, mantenha compatibilidade por um deploy.

## Conferir o que está no ar

```bash
# data do build do site
f=$(curl -s https://sellergycloud.com/ | grep -o "assets/index-[A-Za-z0-9_-]*\.js" | head -1)
curl -sI "https://sellergycloud.com/$f" | grep -i last-modified
# commit rodando na VPS
ssh deploy@177.153.71.32 'cd ~/Sellergy-Cloud && git log --oneline -1 && docker ps --format "{{.Names}} {{.Status}}"'
```

Atenção: `git pull` na VPS sem `--build` deixa o repositório na frente da
imagem que está rodando.

## Backups

`scripts/backup.sh` cifra com `age` e manda para o Backblaze B2. A chave
privada **não fica na VPS**. Restauração: `scripts/restaurar-backup.sh`.

## Pendências conhecidas de produção (11/12/2026)

- Trocar a senha do `admin@sellergy.cloud` (veio do seed antigo; o código em 2 etapas está ativo).
- Girar `ASAAS_PLATAFORMA_WEBHOOK_TOKEN` no `.env` da VPS e no painel do Asaas.
- Apagar as cópias `.env.antes-minio-*` da VPS quando não forem mais necessárias.
