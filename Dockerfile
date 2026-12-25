FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package.json ./
COPY --from=build /app/node_modules ./node_modules
# Installs the Chromium build that matches the installed Playwright version, so the two cannot drift apart.
RUN npx playwright install --with-deps --only-shell chromium \
  && mkdir -p /data && chown node:node /data
COPY assets ./assets
COPY --from=build /app/dist ./dist
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/server.js"]
