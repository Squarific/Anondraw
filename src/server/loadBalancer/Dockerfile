# Base inmage
FROM node:26.15.1-bookworm AS build

# Copy all file
WORKDIR /usr/src/app
COPY ./src/server/loadBalancer/ ./server/loadBalancer/ 
COPY ./src/common/nice_console_log.js ./common/nice_console_log.js
COPY ./src/common/RoomValidation.js ./common/RoomValidation.js
COPY ./src/common/InternalTls.js ./common/InternalTls.js
COPY ./src/common/runtimeSettings.js ./common/runtimeSettings.js
COPY ./src/common/runtimeSettingsClient.js ./common/runtimeSettingsClient.js
COPY ./src/common/config.js ./common/config.js
COPY ./src/common/configs/config.json ./common/configs/config.json

# self signed certificate
RUN mkdir -p /etc/letsencrypt/live/direct.anondraw.com

# Go back to app dir
WORKDIR /usr/src/app/server/loadBalancer/ 

# Start server
CMD node .yarn/releases/yarn-4.19.0.cjs run server
EXPOSE 3552
