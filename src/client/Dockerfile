## STAGE 1: Build ###
# Base inmage
FROM node:26.15.1-bookworm AS build

WORKDIR /usr/src/app

# Copy the build files
COPY ./src/common/configs/config.json ./common/configs/config.json
COPY ./src/common/config.js ./common/config.js
COPY ./src/client ./client

WORKDIR /usr/src/app/client
# Build client
RUN node .yarn/releases/yarn-4.19.0.cjs run build

### STAGE 2: Serve client ###
FROM nginx:1.30.9-trixie
COPY docker/nginx.default.conf /etc/nginx/conf.d/default.conf
WORKDIR /usr/share/nginx/html
COPY --from=build /usr/src/app/client/dist .

CMD ["nginx", "-g", "daemon off;"]
