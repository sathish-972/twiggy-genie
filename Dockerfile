FROM node:24-bookworm-slim AS manifests
WORKDIR /app
ARG SERVICE
RUN test "$SERVICE" = api || test "$SERVICE" = mcp
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/mcp/package.json ./apps/mcp/
COPY apps/web/package.json ./apps/web/

FROM manifests AS build
RUN npm ci --include=dev --workspace=packages/shared --workspace=apps/$SERVICE --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages/shared/ ./packages/shared/
COPY apps/${SERVICE}/ ./apps/${SERVICE}/
RUN npm run build:shared && npm run build:$SERVICE

FROM manifests AS runtime
ENV NODE_ENV=production
RUN npm ci --omit=dev --workspace=packages/shared --workspace=apps/$SERVICE --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/apps/${SERVICE}/dist ./apps/${SERVICE}/dist
WORKDIR /app/apps/${SERVICE}
USER node
CMD ["node", "dist/index.js"]
