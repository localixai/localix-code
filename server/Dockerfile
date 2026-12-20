# The unified Localix Code server image (`code-server`), built from this workspace
# (`docker build server/` from the repository's root): combines the relay and browser session
# service in one binary on Debian slim as an unprivileged user. Bases are pinned by digest.
FROM rust:1-trixie@sha256:df62ac7989cb1de3fe91497ed50fdb5148534baafcb75bdabef0a5f7b965f7a2 AS build
WORKDIR /src
COPY . .
RUN cargo build --release --locked -p code-server

FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/* && useradd --system --uid 10001 --home /var/lib/code-server code-server
COPY --from=build /src/target/release/code-server /usr/local/bin/code-server
USER code-server
ENV TZ=UTC
ENTRYPOINT ["/usr/local/bin/code-server"]
