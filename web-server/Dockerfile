FROM node:22-alpine

WORKDIR /app

# Copy server script and pre-built Expo web static bundle
COPY web-server/server.mjs ./web-server/server.mjs
COPY dist ./dist

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787
ENV DIST_DIR=/app/dist

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8787/api/health || exit 1

CMD ["node", "web-server/server.mjs"]
