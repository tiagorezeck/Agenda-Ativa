FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

# Pasta persistente (monte um Volume no Railway em /app/data para não perder o QR Code)
RUN mkdir -p /app/data/auth_info

ENV NODE_ENV=production
ENV PORT=3001
ENV DATA_DIR=/app/data

EXPOSE 3001

CMD ["npx", "tsx", "index.ts"]
