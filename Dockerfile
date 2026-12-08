FROM node:24-alpine AS base

RUN apk add --no-cache tzdata
ENV TZ=Europe/Kyiv

WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS dev
RUN npm ci
COPY . .
EXPOSE 3000
CMD ["npx", "nodemon", "--legacy-watch"]

FROM base AS prod
ENV NODE_ENV=production
RUN npm ci --omit=dev && npm cache clean --force
COPY . .
USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
