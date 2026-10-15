# Imagem de produção do back-end (Cloud Run). O contexto de build é a raiz do monorepo:
#   docker build -f backend/Dockerfile -t potluck-backend .
# Debian slim, não Alpine: os binários pré-compilados do `sharp` são para glibc.

# Manifestos de todos os workspaces: o `npm ci` confere o package-lock.json contra eles,
# mesmo instalando só o back-end. Do front vem só o package.json, nunca o código.
FROM node:24-trixie-slim AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/

# Compilação: dependências completas do back-end (inclui o TypeScript e o @potluck/shared)
FROM manifests AS build
RUN npm ci --workspace backend
# O shared é consumido como fonte TypeScript, e o back-end só importa tipos dele
# (`import type`): ele entra na compilação e some do JavaScript gerado
COPY shared/src shared/src
COPY backend/tsconfig.json backend/tsconfig.build.json backend/
COPY backend/src backend/src
RUN npm run build --workspace backend

# Só as dependências de produção do back-end (sem devDependencies, sem o shared)
FROM manifests AS deps
RUN npm ci --workspace backend --omit=dev && npm cache clean --force

# Imagem final: node_modules de produção + dist, rodando como o usuário `node` (não root)
FROM node:24-trixie-slim
ENV NODE_ENV=production
# O Cloud Run define PORT sozinho; 8080 é o padrão dele e o desta imagem
ENV PORT=8080
WORKDIR /app
COPY --from=deps /app ./
COPY --from=build /app/backend/dist backend/dist
WORKDIR /app/backend
USER node
EXPOSE 8080
CMD ["node", "dist/main.js"]
