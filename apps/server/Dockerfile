FROM node:20-slim AS base
WORKDIR /app

# Install build tools only if native better-sqlite3 prebuilt isn't matched
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY apps/server/package.json apps/server/tsconfig.json ./apps/server/

RUN npm install --workspace=@riverrun/shared --workspace=@riverrun/server

COPY packages/shared/src ./packages/shared/src
COPY apps/server/src ./apps/server/src

RUN npm run build --workspace=@riverrun/shared && npm run build --workspace=@riverrun/server

ENV NODE_ENV=production
ENV PORT=4310
ENV DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 4310

CMD ["node", "apps/server/dist/index.js"]
