
FROM node:22-alpine

WORKDIR /app

COPY package*.json ./

RUN npm install --omit=dev

COPY server.js ./

RUN mkdir -p public

COPY index.html ./public/index.html

ENV NODE_ENV=production

EXPOSE 3000

CMD ["npm","start"]
