# Build from this folder: docker build -t neuroarena-server apps/server
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY src ./src
COPY migrations ./migrations
USER node
EXPOSE 8787
CMD ["node", "--import", "tsx", "src/index.ts"]
