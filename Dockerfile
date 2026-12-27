# syntax=docker/dockerfile:1

# node:24-bookworm-slim, pinned so that a build only changes when this line
# does. Update all three together, now and then, for security fixes:
#   docker buildx imagetools inspect node:24-bookworm-slim
FROM node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY pwa ./pwa
COPY src ./src
RUN npm run build

# The server has its own manifest, so none of the browser app's packages, which
# are already bundled into dist, end up in the image.
FROM node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS server
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund

FROM node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
WORKDIR /app
ENV NODE_ENV=production
# Node runs the server's TypeScript directly, so there is no compile step.
COPY server ./server
COPY --from=server /app/server/node_modules ./server/node_modules
COPY --from=build /app/dist ./dist
# There is deliberately no /data here. The server refuses to start without it,
# which is how a missing volume is noticed.
#
# Last, because it changes with every commit.
ARG COMMIT_SHA=""
ENV COMMIT_SHA=$COMMIT_SHA
EXPOSE 8080
# No USER, because the entrypoint needs root for one step: giving the volume to
# "node". It then drops to that user for good. The files above stay owned by
# root, so the server cannot change its own code.
ENTRYPOINT ["/app/server/entrypoint.sh"]
CMD ["node", "server/main.ts"]
