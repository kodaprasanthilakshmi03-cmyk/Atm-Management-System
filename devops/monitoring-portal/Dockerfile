FROM python:3.12-alpine

WORKDIR /app

RUN addgroup -S monitor && adduser -S monitor -G monitor \
    && mkdir -p /app/static /reports \
    && chown -R monitor:monitor /app /reports

COPY server.py /app/server.py
COPY static /app/static

USER monitor

EXPOSE 3002

HEALTHCHECK --interval=20s --timeout=5s --start-period=10s --retries=3 \
  CMD python3 -c "import urllib.request; urllib.request.urlopen('http://localhost:3002/api/monitor/health').read()" || exit 1

CMD ["python3", "/app/server.py"]
