# Base inmage
FROM node:26.15.1-bookworm AS build

# Copy all file
WORKDIR /usr/src/app

# Copy all file
COPY ./src/server/playerServer/ ./server/playerServer/
COPY ./src/common/nice_console_log.js ./common/nice_console_log.js
COPY ./src/common/spamGuard.js ./common/spamGuard.js
COPY ./src/common/RateLimiter.js ./common/RateLimiter.js
COPY ./src/common/InternalTls.js ./common/InternalTls.js
COPY ./src/common/RoomValidation.js ./common/RoomValidation.js
COPY ./src/common/SafeUrl.js ./common/SafeUrl.js
COPY ./src/common/RegionRules.js ./common/RegionRules.js
COPY ./src/common/runtimeSettings.js ./common/runtimeSettings.js
COPY ./src/common/customEmote.js ./common/customEmote.js
COPY ./src/common/builtinEmotes.js ./common/builtinEmotes.js
COPY ./src/common/config.js ./common/config.js
COPY ./src/common/configs/config.json ./common/configs/config.json
COPY ./data/migrations/ ./data/migrations/
COPY ./src/client/src/scripts/SeoContent.js ./client/src/scripts/SeoContent.js

# # self signed certificate
RUN mkdir -p /etc/letsencrypt/live/direct.anondraw.com

# Go back to app dir
WORKDIR /usr/src/app/server/playerServer/

# Start server
CMD node .yarn/releases/yarn-4.19.0.cjs run server
EXPOSE 4552
EXPOSE 2552
