# The Hub's package runner. It has uv, a Python for uv to start from, and one file of ours: no Vyuham code or settings.
FROM ghcr.io/astral-sh/uv:0.11.28 AS uv

FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
RUN python -m pip uninstall -y pip && useradd --system --uid 10002 --no-create-home --home-dir /nonexistent runner \
    && mkdir -p /environments && chown runner /environments
COPY --from=uv /uv /usr/local/bin/uv
COPY runner.py /runner.py
USER runner
EXPOSE 8090
CMD ["python", "/runner.py"]
