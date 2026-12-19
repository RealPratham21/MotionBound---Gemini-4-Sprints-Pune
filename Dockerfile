# Multi-stage production build for Motionbound: Rivals
# Serves both the built Vite frontend (with synced MediaPipe WASM assets)
# and the Express /api/* Gemini banter & TTS backend from one Cloud Run container.

FROM node:22-slim AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server

RUN chown -R node:node /app
USER node

EXPOSE 8080
CMD ["node", "dist-server/index.js"]
