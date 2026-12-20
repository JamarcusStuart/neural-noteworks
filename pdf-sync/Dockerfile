FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-reportlab python3-pil fonts-dejavu-core fonts-dejavu-extra && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY render.py sync.py test.py /app/
RUN chmod 644 /app/*.py
USER 1000:1000
ENTRYPOINT ["python3","-B","/app/render.py"]
