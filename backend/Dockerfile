
# Use a stable Node.js LTS image
FROM node:24-alpine

# Set working directory
WORKDIR /app

# Install production dependencies
COPY package*.json ./
RUN npm ci --omit=dev

# Copy backend source code
COPY src ./src

# Run as a non-root user
USER node

# Backend port
EXPOSE 3000

# Start the backend
CMD ["npm", "start"]
