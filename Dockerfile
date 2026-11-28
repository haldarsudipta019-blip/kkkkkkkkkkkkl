# Build & run full-stack container
FROM node:20-slim AS builder

WORKDIR /app

# Copy dependency files
COPY package*.json ./

# Install dependencies (including devDependencies for esbuild/vite)
RUN npm ci

# Copy application source
COPY . .

# Build the frontend and backend bundled assets
RUN npm run build

# Production runtime image
FROM node:20-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY --from=builder /app/package*.json ./
COPY --from=builder /app/dist ./dist
# Only install production dependencies for a smaller, faster container
RUN npm ci --only=production

# Re-install tsx in runner if needed, though start command uses node dist/server.cjs
# Expose port
EXPOSE 8080

CMD ["npm", "start"]
