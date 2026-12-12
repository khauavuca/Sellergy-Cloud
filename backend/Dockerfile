FROM node:22-alpine

WORKDIR /app

# OpenSSL (Prisma) + toolchain para compilar addons nativos.
RUN apk add --no-cache openssl python3 make g++ linux-headers

# Fuso do negocio: a agenda calcula horarios livres e lembretes no horario
# local do processo. Sem isso o container roda em UTC e 08:00 vira 05:00.
ENV TZ=America/Sao_Paulo

# Copia package.json e package-lock.json (se existir)
COPY package*.json ./

# Instala as dependências
RUN npm install

# Copia o schema do prisma
COPY prisma ./prisma/

# Gera o cliente do prisma
RUN npx prisma generate

# Copia o restante do código
COPY . .

EXPOSE 3333

# O docker-compose vai sobrescrever esse comando em desenvolvimento, 
# mas mantemos aqui para produção
CMD ["npm", "start"]
