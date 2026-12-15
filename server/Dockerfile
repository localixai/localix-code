# The relay's image, built from this workspace (`docker build server/` from the repository's
# root, or the local stand's compose): relay-server alone, on Debian slim, as an unprivileged
# user. The toolchain is rust-toolchain.toml's, installed by rustup in the build stage. Released to
# GHCR as ghcr.io/localixai/localix-code-relay by a `server-v<version>` tag (server-release.yml),
# so both bases are pinned by digest (rust:1-trixie, debian:trixie-slim as of 2026-12-15): an
# image of a version is built from the same layers each time.
FROM rust:1-trixie@sha256:df62ac7989cb1de3fe91497ed50fdb5148534baafcb75bdabef0a5f7b965f7a2 AS build
WORKDIR /src
COPY . .
RUN cargo build --release --locked -p relay-server

FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/* && useradd --system --uid 10001 --home /var/lib/relay relay
COPY --from=build /src/target/release/relay-server /usr/local/bin/relay-server
USER relay
ENV TZ=UTC
ENTRYPOINT ["/usr/local/bin/relay-server"]
