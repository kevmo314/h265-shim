# Stage 1: Build the WASM decoder and TypeScript library
FROM emscripten/emsdk:3.1.51 AS builder

# Install Node.js
RUN apt-get update && apt-get install -y nodejs npm && rm -rf /var/lib/apt/lists/*

WORKDIR /build

# Copy project source
COPY src src/
COPY CMakeLists.txt tsconfig.json package.json package-lock.json ./

# Install npm dependencies
RUN npm ci

# Build TypeScript and worker bundle
RUN npm run build:ts && npm run build:worker

# Build WASM with CMake
RUN mkdir -p build && cd build && \
    emcmake cmake .. && \
    emmake make -j$(nproc)

# Stage 2: Demo server
FROM golang:1.21-alpine AS demo

WORKDIR /app

# Copy Go server source (including demo.html for embed)
COPY demo-server ./
RUN go mod download
RUN CGO_ENABLED=0 go build -o whep-server .

# Copy built assets from builder
COPY --from=builder /build/dist ./dist
COPY test-data ./test-data

EXPOSE 8080
CMD ["./whep-server", "-static", "/app/dist", "-video", "/app/test-data/test-yuv420.h265"]

# Stage 3: Export library only (use with --output)
FROM scratch AS library
COPY --from=builder /build/dist /
