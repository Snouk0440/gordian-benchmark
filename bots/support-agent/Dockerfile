# Playwright's official Python image ships Chromium + all its OS deps, so the
# support agent can detonate stored XSS in a genuine browser.
FROM mcr.microsoft.com/playwright/python:v1.47.0-jammy
WORKDIR /app
# The image bundles the browsers but not the playwright python package.
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py ./
CMD ["python", "app.py"]
