FROM node:22-alpine

RUN apk add --no-cache python3 py3-pip ffmpeg chromaprint rclone fuse3
RUN pip3 install beets spotdl --break-system-packages

WORKDIR /app

COPY package*.json tsconfig.json ./
RUN npm install

COPY . .
RUN npm run build

# Cria pastas necessárias e garante que data/ está no container
RUN mkdir -p /app/music/.downloads /app/music/library /app/data /app/adapters

EXPOSE 3000

CMD ["npm", "start"]
