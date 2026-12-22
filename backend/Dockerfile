# Production image for the API. Multi-stage: dependencies are installed in a
# builder stage, so the final image has no build tools or test packages.

FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:20-alpine AS runtime
# The git commit is passed in by the pipeline, so every image knows its version.
ARG APP_VERSION=dev-build
ENV NODE_ENV=production \
    PORT=4000 \
    APP_VERSION=$APP_VERSION
WORKDIR /app
# Run as the non-root "node" user that ships with the official image.
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://localhost:4000/health || exit 1
CMD ["node", "src/server.js"]