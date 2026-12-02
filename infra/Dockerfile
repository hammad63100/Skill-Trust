FROM node:24-bookworm-slim AS workspace
WORKDIR /workspace
RUN npm install --global pnpm@10.24.0
COPY . .
RUN pnpm install --frozen-lockfile

FROM workspace AS backend
RUN pnpm --filter @skill-trust/shared build && pnpm --filter @skill-trust/api build
ENV NODE_ENV=production
WORKDIR /workspace/apps/api
USER node
EXPOSE 3001
CMD ["node", "dist/main.js"]

FROM workspace AS web
ARG NEXT_PUBLIC_API_ORIGIN
ENV NEXT_PUBLIC_API_ORIGIN=$NEXT_PUBLIC_API_ORIGIN
RUN test -n "$NEXT_PUBLIC_API_ORIGIN" && pnpm --filter @skill-trust/web build +    && chown -R node:node /workspace/apps/web/.next
ENV NODE_ENV=production
WORKDIR /workspace/apps/web
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0"]
