# The system a server on the phone starts from, made whole on a computer so that the phone only
# unpacks it: Ubuntu's base, the tools an agent and web development need, and Node.js, with what no
# program reads at run time (manuals, translations, headers, package lists) taken out. Of the agents
# only Localix CLI is in it, five megabytes, as localixd itself installs it, kept apart from the
# person's home (`/usr/local/share/localix`): a new server takes it from there, and localixd brings it
# up to date later. localixd is not in it: a newer app replaces that alone.
#
# Built by `apps/web/scripts/android-system.sh`, which gives the three archives of `pins.json`, checked already, as
# the build's context.
FROM scratch AS system
ADD ubuntu.tar.gz /
ENV DEBIAN_FRONTEND=noninteractive
COPY sources /etc/apt/sources.list.d/ubuntu.sources
COPY apt.conf /etc/apt/apt.conf.d/99localix
# `apt upgrade` first: the base is a point release, the archive has its later security fixes.
RUN apt-get update \
 && apt-get upgrade \
 && apt-get install ca-certificates curl git jq less libatomic1 openssh-client procps ripgrep unzip xz-utils
ADD node.tar /opt/node
RUN cp -a /opt/node/*/bin /opt/node/*/lib /usr/local/ \
 && rm -rf /opt/node /usr/local/lib/node_modules/npm/docs /usr/local/lib/node_modules/npm/man \
 && node --version && npm --version && git --version && rg --version \
 && apt-get clean \
 && rm -rf /var/lib/apt/lists/* /var/cache/* /var/log/* /usr/share/man /usr/share/info \
      /usr/share/locale /root/.npm /tmp/* \
 && find /usr/share/doc -type f ! -name copyright -delete \
 && find /usr/share/doc -type d -empty -delete \
 && mkdir -p /var/cache/apt/archives/partial /var/lib/apt/lists/partial /var/log/apt

# Localix CLI, by localixd from the agents' registry, held to the version pinned.
COPY localixd /tmp/localixd
ARG LLX
RUN chmod 755 /tmp/localixd && /tmp/localixd harness add localix-cli \
 && test -x "/root/.localixd/agents/localix-cli/$LLX/llx" \
 && mkdir -p /usr/local/share/localix \
 && mv /root/.localixd/agents/localix-cli /usr/local/share/localix/ \
 && jq '[.[] | select(.id == "localix-cli")]' /root/.localixd/harnesses.installed.json \
      > /usr/local/share/localix/installed.json \
 && test "$(jq length /usr/local/share/localix/installed.json)" = 1 \
 && rm -rf /root/.localixd /tmp/localixd

# The archive itself: sorted, with one date and no owner's name, so the same system packs the same.
FROM alpine:3.23 AS pack
RUN apk add --no-cache tar zstd
COPY --from=system / /system
RUN rm -rf /system/dev/* /system/proc/* /system/sys/* /system/.dockerenv \
 && tar -C /system --sort=name --mtime='2026-01-01 00:00Z' --numeric-owner --format=gnu -cf /system.tar . \
 && mkdir /out \
 && stat -c %s /system.tar > /out/unpacked \
 && zstd -19 --long=27 -T0 -q /system.tar -o /out/system.tar.zst

FROM scratch
COPY --from=pack /out/ /
