# The relay's image, built from this workspace (`docker build server/` from the repository's
# root, or the local stand's compose): relay-server alone, on Debian slim, as an unprivileged
# user. The toolchain is rust-toolchain.toml's, installed by rustup in the build stage.
FROM rust:1-trixie AS build
WORKDIR /src
COPY . .
RUN cargo build --release --locked -p relay-server

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/* && useradd --system --uid 10001 --home /var/lib/relay relay
COPY --from=build /src/target/release/relay-server /usr/local/bin/relay-server
USER relay
ENV TZ=UTC
ENTRYPOINT ["/usr/local/bin/relay-server"]
