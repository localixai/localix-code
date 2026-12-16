# The session service's image (docs/SESSION.md), built from this workspace (`docker build -f
# server/session.Dockerfile server/` from the repository's root): session-server alone, on Debian
# slim, as an unprivileged user, in the relay's image's layout (Dockerfile) and on the same bases
# pinned by digest (rust:1-trixie, debian:trixie-slim as of 2026-12-15). Released to GHCR as
# ghcr.io/localixai/localix-code-session by the same `server-v<version>` tag (server-release.yml).
# The client's secret, the sealing key and the database's URLs come from the environment at run
# time, never from the image.
FROM rust:1-trixie@sha256:df62ac7989cb1de3fe91497ed50fdb5148534baafcb75bdabef0a5f7b965f7a2 AS build
WORKDIR /src
COPY . .
RUN cargo build --release --locked -p session-server

FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/* && useradd --system --uid 10001 --home /var/lib/session session
COPY --from=build /src/target/release/session-server /usr/local/bin/session-server
USER session
ENV TZ=UTC
ENTRYPOINT ["/usr/local/bin/session-server"]
