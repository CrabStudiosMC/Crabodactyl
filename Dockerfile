# Modified by Crabodactyl.
# TODO: Refactor Docker with stricter permissions & modernized tooling

FROM oven/bun:1.4.5-alpine AS mcp
USER root
WORKDIR /mcp
COPY mcp/package.json mcp/bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY mcp/ ./
RUN bun run check && bun test && bun run build

# Stage 0:
# Build the frontend (only if not in dev mode)
FROM --platform=$TARGETOS/$TARGETARCH oven/bun:1.4.5-alpine AS frontend
ARG DEV=false
# oven/bun's published image runs as the non-root `bun` user; the build needs
# root to apk-add git and to write node_modules into /app.
USER root
WORKDIR /app
COPY package.json bun.lock .npmrc ./
RUN if [ "$DEV" = "false" ]; then \
    apk add --no-cache git \
    && bun install --frozen-lockfile; \
    fi
COPY . .
RUN if [ "$DEV" = "false" ]; then \
    bun run ship; \
    else \
    mkdir -p public/build; \
    fi

# Stage 1:
# Build the actual container with all of the needed PHP dependencies that will run the application
FROM --platform=$TARGETOS/$TARGETARCH php:8.6-fpm-alpine AS php
ARG DEV=false
WORKDIR /app

# Build-time deps & PHP extensions
RUN apk add --no-cache --virtual .build-deps \
    libpng-dev libxml2-dev libzip-dev postgresql19-dev \
    && docker-php-ext-configure zip \
    && docker-php-ext-install bcmath gd pdo pdo_mysql pdo_pgsql zip \
    && apk del .build-deps \
    && apk add --no-cache \
    libpng libxml2 libzip libpq

# Runtime packages
RUN apk add --no-cache \
    ca-certificates curl git supervisor nginx dcron libstdc++ \
    tar unzip certbot certbot-nginx mysql-client postgresql19-client \
    && ln -s /bin/ash /bin/bash

# PHP 8.6's Alpine image no longer includes mbstring.
RUN apk add --no-cache --virtual .mbstring-build-deps oniguruma-dev \
    && docker-php-ext-install -j2 mbstring \
    && apk add --no-cache oniguruma \
    && apk del .mbstring-build-deps

# Fetch Composer packages before copying source so application changes reuse them
RUN curl --compressed -fsSL https://getcomposer.org/download/2.11.4/composer.phar -o /usr/local/bin/composer \
    && echo '564e8ef1c09f08d3e3244b652e61379ee5153a8ea014debce0490ac9f81ec8de  /usr/local/bin/composer' | sha256sum -c - \
    && chmod +x /usr/local/bin/composer
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-autoloader --no-scripts \
    --no-interaction --no-progress --prefer-dist

# Copy source and frontend build
COPY . ./
RUN if [ "$DEV" = "false" ]; then \
    echo "Copying frontend build"; \
    else \
    mkdir -p public/assets public/build; \
    fi
COPY --from=frontend /app/public/assets public/assets
COPY --from=frontend /app/public/build public/build

# Generate the optimised autoloader after the application source is present
RUN composer dump-autoload --no-dev --optimize

# Clean up image for dev environment
# This is because we share local files with the container
RUN if [ "$DEV" = "true" ]; then \
    echo "Cleaning up"; \
    find . \
    -mindepth 1 \
    \( -path './vendor*' \) -prune \
    -o \
    -exec rm -rf -- {} \; \
    >/dev/null 2>&1; \
    fi; \
    exit 0

# Env, directories, permissions
RUN mkdir -p bootstrap/cache storage/logs storage/framework/sessions storage/framework/views storage/framework/cache; \
    rm -rf bootstrap/cache/*.php; \
    chown -R nginx:nginx .; \
    chmod -R 777 bootstrap storage; \
    cp .env.example .env || true;

# Cron jobs & NGINX tweaks
RUN rm /usr/local/etc/php-fpm.conf \
    && { \
    echo "* * * * * su -s /bin/ash nginx -c '/usr/local/bin/php /app/artisan schedule:run' >> /dev/null 2>&1"; \
    echo "0 23 * * * certbot renew --nginx --quiet"; \
    } > /var/spool/cron/crontabs/root \
    && sed -i 's/ssl_session_cache/#ssl_session_cache/' /etc/nginx/nginx.conf \
    && mkdir -p /var/run/php /var/run/nginx

# Configs
COPY --from=mcp /usr/local/bin/bun /usr/local/bin/bun
COPY --from=mcp /mcp/dist/crabodactyl-mcp.js /opt/mcp/server.js
RUN sed -i '/include .*http.d\/.*conf;/i\    include /app/mcp/nginx-api.conf;' /etc/nginx/nginx.conf
COPY --chown=nginx:nginx .github/docker/default.conf /etc/nginx/http.d/default.conf
COPY --chown=nginx:nginx .github/docker/www.conf     /usr/local/etc/php-fpm.conf
COPY --chown=nginx:nginx .github/docker/supervisord.conf /etc/supervisord.conf

RUN rm -rf bootstrap/cache/*.php \
    && rm -rf storage/framework/* || true

EXPOSE 80 443
ENTRYPOINT [ "/bin/ash", ".github/docker/entrypoint.sh" ]
CMD [ "supervisord", "-n", "-c", "/etc/supervisord.conf" ]
