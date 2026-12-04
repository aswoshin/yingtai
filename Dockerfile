FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server server
COPY tools tools
COPY ui ui
COPY assets assets
COPY player.js credits.html room.css ./
RUN useradd --system --uid 10001 --no-create-home yingtai && mkdir -p /app/data /app/media && chown yingtai /app/data
USER yingtai
EXPOSE 9171
CMD ["python","server/serve.py","--host","0.0.0.0"]
