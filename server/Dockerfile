FROM node:20-bookworm-slim

WORKDIR /app/server

# Deployment notes:
# - This image runs the API only; MongoDB is a separate service.
# - PORT is a default; Compose or a hosting platform can override it at runtime.
# - For production, set NODE_ENV=production and provide a strong JWT_SECRET.
# - Set MONGODB_URI to the target database (for example, a managed MongoDB URI).
# - EXPOSE documents the default container port; it does not publish that port.
# - Compose publishes ports with HOST_PORT:CONTAINER_PORT; the right side must match PORT.
# - npm ci --omit=dev installs runtime dependencies but skips devDependencies.
# Install production dependencies first for better layer caching
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

# Copy server source, OpenAPI contract (read at ../../docs/openapi.yaml), and seed script
COPY server/src ./src
COPY docs/openapi.yaml /app/docs/openapi.yaml
COPY scripts /app/scripts

ENV NODE_ENV=development
ENV PORT=5000

EXPOSE 5000

HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health/ready').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/index.js"]
