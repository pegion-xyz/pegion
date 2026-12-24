# Seller server image. Mount a persistent volume at /data (list of used credits) and a read-only one at /secrets (keys).
# PEGION_PROXY_HOPS has to be set, and the very first start needs PEGION_FIRST_RUN=1 (see the repository README).
FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-fund
COPY server.ts keygen.ts backup.ts ./
COPY src ./src
RUN mkdir -p /data && chown node:node /data
USER node
ENV NODE_ENV=production PORT=8787 PEGION_DATA_DIR=/data PEGION_KEYS_DIR=/secrets/rsa PEGION_WALLET_KEY_FILE=/secrets/wallet.key
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.ts"]
