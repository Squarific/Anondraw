# Base image
FROM node:26.15.1-bookworm AS build

# Install dependencies
RUN apt-get update && apt-get install -y \
    build-essential \
    libcairo2-dev \
    libpango1.0-dev \
    libjpeg-dev \
    libgif-dev \
    librsvg2-dev

WORKDIR /usr/src/app

# Copy all file
COPY ./src/server/realTime/ ./server/realTime/
COPY ./src/common/configs/config.json ./common/configs/config.json
COPY ./src/common/nice_console_log.js ./common/nice_console_log.js
COPY ./src/common/spamGuard.js ./common/spamGuard.js
COPY ./src/common/RateLimiter.js ./common/RateLimiter.js
COPY ./src/common/RoomValidation.js ./common/RoomValidation.js
COPY ./src/common/PngValidation.js ./common/PngValidation.js
COPY ./src/common/SafeUrl.js ./common/SafeUrl.js
COPY ./src/common/CanvasChunkBounds.js ./common/CanvasChunkBounds.js
COPY ./src/common/RegionRules.js ./common/RegionRules.js
COPY ./src/common/InternalTls.js ./common/InternalTls.js
COPY ./src/common/runtimeSettings.js ./common/runtimeSettings.js
COPY ./src/common/runtimeSettingsClient.js ./common/runtimeSettingsClient.js
COPY ./src/common/config.js ./common/config.js

# # Generate self signed certificate
RUN mkdir -p /etc/letsencrypt/live/direct.anondraw.com

# Go back to app dir
WORKDIR /usr/src/app/server/realTime

RUN node .yarn/releases/yarn-4.19.0.cjs install --inline-builds

# Start server
# CMD node anondraw.js 2556
CMD node .yarn/releases/yarn-4.19.0.cjs run server
EXPOSE 2556
