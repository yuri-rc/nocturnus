FROM node:22-alpine AS builder

WORKDIR /app

RUN apk add --no-cache python3 make g++

COPY package*.json tsconfig.json ./
RUN npm ci

COPY . .
RUN npm run build
RUN npm prune --omit=dev

FROM node:22-alpine AS runtime

LABEL org.opencontainers.image.source="https://github.com/yuri-rc/nocturnus"
LABEL org.opencontainers.image.description="Nocturnus Music Streaming Backend"

RUN apk add --no-cache python3 py3-pip ffmpeg chromaprint rclone fuse3
RUN pip3 install --no-cache-dir -U beets --break-system-packages

WORKDIR /app

ENV NODE_ENV=production

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

RUN mkdir -p /app/music/.downloads /app/music/library /app/data /app/adapters

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server.js"]
