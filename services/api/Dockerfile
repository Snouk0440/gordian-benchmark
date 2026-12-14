FROM node:22-alpine

WORKDIR /app

# install deps first (layer cache)
COPY package.json ./
RUN npm install --no-audit --no-fund

COPY tsconfig.json ./
COPY src ./src

ENV NODE_ENV=production
EXPOSE 3000

# migrate -> load seed -> serve. Loader is idempotent (truncate+reinsert) so
# every restart yields the same deterministic state.
CMD ["npm", "run", "start"]
