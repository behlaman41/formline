# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
# Node runs the server's TypeScript directly, and the server uses only Node's
# standard library, so there is no compile step and no node_modules. When it
# gains a dependency, install only what the server needs: the "dependencies" in
# package.json are the browser app's and are already bundled into dist.
COPY package.json ./
COPY server ./server
COPY --from=build /app/dist ./dist
# Files stay owned by root, so the server cannot change its own code.
USER node
# Last, because it changes with every commit.
ARG COMMIT_SHA=""
ENV COMMIT_SHA=$COMMIT_SHA
EXPOSE 8080
CMD ["node", "server/main.ts"]
