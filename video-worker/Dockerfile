FROM node:24-alpine
RUN apk add --no-cache ffmpeg && ffmpeg -hide_banner -encoders 2>/dev/null | grep -q 'libx264 '
WORKDIR /app
COPY --chmod=444 worker.mjs /app/dist/worker.mjs
RUN chmod 0755 /app/dist && chmod 0444 /app/dist/worker.mjs
USER 2001:2001
ENTRYPOINT ["node","dist/worker.mjs"]
