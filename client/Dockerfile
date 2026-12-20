# Stage 1: Build React SPA with Vite
FROM node:20-bookworm-slim AS builder

# Deployment notes:
# - This image builds and serves the frontend; it does not contain the API or database.
# - VITE_API_URL and VITE_USE_MOCKS are build-time settings embedded in the built app.
# - The default /api relies on Nginx below to proxy requests to the Compose "server".
# - For an external API, build with its public URL (or configure a hosting-provider rewrite).
# - Hosting the frontend on Vercel uses Vercel to serve the app, not this Nginx image.
# - Stage 1's Node image builds static files; Stage 2's Nginx image serves those files.
# - Nginx listens on container port 80; EXPOSE is metadata, while Compose publishes ports.
WORKDIR /app/client

COPY client/package.json client/package-lock.json ./
RUN npm ci

COPY client/ ./

ARG VITE_API_URL=/api
ARG VITE_USE_MOCKS=false
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_USE_MOCKS=$VITE_USE_MOCKS

RUN npm run build

# Stage 2: Serve static assets and reverse-proxy /api to Express
FROM nginx:1.27-alpine

COPY client/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/client/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
