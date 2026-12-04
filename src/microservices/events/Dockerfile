FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server.js schemas.json ./
USER node
EXPOSE 8082
CMD ["node", "server.js"]
