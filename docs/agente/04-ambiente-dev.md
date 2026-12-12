# 4. Ambiente de desenvolvimento

Máquina do dono: Windows 11, Docker Desktop com WSL 2, Git Bash e PowerShell.
Pasta: `C:\Users\khaua\dev\Sellergy-Cloud` (fora do OneDrive, sempre).

## Subir

```bash
docker compose up -d postgres redis minio pgadmin backend worker frontend
```

| Serviço | Endereço |
|---|---|
| App (Vite) | http://localhost:5173 |
| API | http://localhost:3333 (`/saude` responde 200) |
| pgAdmin | http://localhost:8080 |
| Painel admin (perfil `painel`) | http://localhost:8088 |
| Central de Ajuda | http://localhost:8089 ou `npm run dev` em `ajuda/` (5180) |

Todas as portas ficam presas em `127.0.0.1`. O `docker.exe` fica em
`C:\Program Files\Docker\Docker\resources\bin` e pode não estar no PATH do Bash.

## Arquivos de ambiente (nenhum vai para o git)

| Arquivo | Uso |
|---|---|
| `.env` | Desenvolvimento |
| `.env.development.local` | Conta de teste das telas (`TESTE_LAYOUT_EMAIL`, `TESTE_LAYOUT_SENHA`) |
| `.env.painel` | Build do painel admin (`VITE_API_URL` do `api-crm.`) |
| `.env.production` | **Produção. Não abrir** |
| `*.example` | Modelos, esses sim versionados |

O Vite lê os `.env` da raiz do repositório (`envDir: '..'`) e só expõe o que
começa com `VITE_`.

## Testes e lint

```bash
cd backend && node --test                 # tudo (~20 s, sem banco)
cd backend && node --test src/agenda      # uma pasta
cd frontend && npm run lint               # ESLint do front
cd frontend && npx eslint src/pages/X.jsx # um arquivo
```

O backend não tem configuração de ESLint. Para pegar variável indefinida num
arquivo do backend, use `node --check arquivo.js` e os testes; se quiser a
checagem `no-undef`, rode o ESLint do front com uma configuração temporária
(CommonJS + globais do Node) e apague depois.

## Banco

- Mudança de esquema: edite `schema.prisma`, crie
  `prisma/migrations/<AAAAMMDDHHMMSS>_<nome>/migration.sql` com o SQL e rode
  `npx prisma generate`. Valide com `npx prisma validate`.
- Em produção o container `migrate` aplica as migrações sozinho a cada subida.
- Migração tem que ser **aditiva** (coluna nova com valor padrão ou nula, tabela nova). Nada de apagar coluna em uso no mesmo deploy.
- Scripts de manutenção ficam em `backend/scripts/` e não vão na imagem; o `DEPLOY.md` mostra como rodar um na VPS.

## Conferir tela

Abra no navegador, entre com a conta de teste e olhe em 375 px e em tela larga.
Dados de demonstração: a loja "Fashion" tem 5 meses de dados gerados (ids
começando em `de300000`).
