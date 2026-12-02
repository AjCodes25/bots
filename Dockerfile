FROM node:22-bookworm-slim

# Install ffmpeg for Jax voice streaming and build tools for native SQLite bindings
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    make \
    g++ \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies first for better Docker layer caching
COPY package*.json ./
RUN npm ci

# Copy project configuration, Prisma schema/migrations, assets, and source
COPY tsconfig.json prisma.config.ts ./
COPY prisma ./prisma
COPY assets ./assets
COPY src ./src

# Generate Prisma Client (dummy URL only for build-time config) and compile TypeScript
RUN DATABASE_URL="file:/app/data/outliers.db" npx prisma generate && npm run build

# Ensure default persistent data directory exists for Railway Volume (/app/data)
RUN mkdir -p /app/data

ENV NODE_ENV=production

# Apply any pending Prisma migrations, then start all 3 bots
CMD ["sh", "-c", "npx prisma migrate deploy && npm start"]
