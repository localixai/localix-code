# Remote Streamable HTTP MCP server for Localix Computers (`code-mcp`), built from the
# repository root (`docker build -f localixd/mcp.Dockerfile .`): only `localixd-mcp-server` and
# its pure-Rust/ring dependencies (no libghostty-vt, no Zig, no SQLite), on Debian slim as an
# unprivileged user. It needs `MCP_SERVER_KEY` (64 hex characters) from the deployment's secrets: the
# key computers know it by. Both bases are pinned by digest to match `server/Dockerfile`.
FROM rust:1-trixie@sha256:df62ac7989cb1de3fe91497ed50fdb5148534baafcb75bdabef0a5f7b965f7a2 AS build
WORKDIR /src
COPY server server
COPY localixd localixd
WORKDIR /src/localixd
RUN cargo build --release --locked -p localixd-mcp-server

FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/* && useradd --system --uid 10001 --home /var/lib/code-mcp code-mcp
COPY --from=build /src/localixd/target/release/code-mcp /usr/local/bin/code-mcp
USER code-mcp
ENV TZ=UTC
ENTRYPOINT ["/usr/local/bin/code-mcp"]
