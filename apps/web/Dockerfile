# The Web's image: the page built for a browser (`bun run build:app`, `dist-app/`) served as static
# files by nginx (`nginx.conf`), as the unprivileged user 101 on port 8080, at code.localix.ai.
# The page is built before, from the lockfile with the repository's Bun (server-release.yml, or by
# hand), never in the image: the image holds the files and the server alone. Built from this
# folder: `docker build apps/web` (`.dockerignore` lets in only `dist-app/` and `nginx.conf`).
# A deployment probes `/index.html` for readiness.
# nginxinc/nginx-unprivileged:1.30.6-alpine, the stable line, pinned by its index's digest.
FROM nginxinc/nginx-unprivileged@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY dist-app/ /usr/share/nginx/html/
EXPOSE 8080
