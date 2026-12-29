# Build stage: Node and the dev dependencies stay here.
FROM node:22-alpine AS build
WORKDIR /app

# Copied before the source so the install layer is reused until these change.
# .npmrc is needed for peer-dependency resolution.
COPY package.json package-lock.json .npmrc ./
RUN npm ci

COPY . .
RUN npm run build

# Runtime stage: static files served by nginx as a non-root user.
FROM nginxinc/nginx-unprivileged:stable-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
