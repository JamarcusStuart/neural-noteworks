FROM node:24-alpine AS build

WORKDIR /app

COPY --chmod=644 package.json package-lock.json ./
RUN chmod 644 package.json package-lock.json
RUN npm ci

COPY tsconfig.json ./
COPY src ./src

RUN npm run build

FROM node:24-alpine AS runtime-base

ENV NODE_ENV=production
WORKDIR /app

COPY --chmod=644 package.json package-lock.json ./
RUN chmod 644 package.json package-lock.json
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
RUN chmod -R a+rX /app/drizzle

FROM runtime-base AS worker

RUN apk add --no-cache qpdf

USER node

CMD ["node", "dist/worker.js"]

FROM runtime-base AS production
RUN mkdir -p /app/media/tmp /app/media/objects && chown -R node:node /app/media && chmod 700 /app/media /app/media/tmp /app/media/objects

USER node

EXPOSE 3000

CMD ["node", "dist/server.js"]
