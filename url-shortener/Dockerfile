FROM node:22-alpine AS web
WORKDIR /web
COPY snip-app/package*.json ./
RUN npm ci
COPY snip-app/index.html snip-app/vite.config.js ./
COPY snip-app/src ./src
RUN npm run build

FROM node:22-alpine AS server
WORKDIR /app
COPY url-shortener/package*.json ./
RUN npm ci
COPY url-shortener/tsconfig.json ./
COPY url-shortener/src ./src
COPY url-shortener/scripts ./scripts
RUN npm run build && cp -r src/db/migrations dist/src/db/ && npm prune --omit=dev
COPY --from=web /web/dist ./public
ENV NODE_ENV=production
USER node
EXPOSE 4000
CMD ["npm","start"]
