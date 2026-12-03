# Linux x86-64 test environment for the VS Code extension: Node 22, a virtual
# display for VS Code (xvfb), the libraries VS Code's Electron needs, and
# openMSX with C-BIOS. MSXgl's own bundled Linux tools (SDCC, MSXhex) do the
# compiling, as they do for a Linux user. Built and run by test-linux.sh.
#
# Debian 13, not 12: MSXgl's bundled MSXhex needs glibc 2.38 (GLIBC_2.38,
# GLIBCXX_3.4.32), which Debian 12 (2.36) does not have.
FROM --platform=linux/amd64 node:22-trixie

RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    xvfb xauth \
    libgtk-3-0t64 libnss3 libasound2t64 libxss1 libgbm1 libxkbfile1 libsecret-1-0 libdrm2 \
    libxshmfence1 libatk-bridge2.0-0t64 libcups2t64 libxcomposite1 libxdamage1 libxrandr2 \
    openmsx cbios \
    rsync procps git ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Debian's openmsx ships no system ROMs; C-BIOS's go where openMSX looks for them.
USER node
RUN mkdir -p /home/node/.openMSX/share/systemroms \
  && cp /usr/share/cbios/*.rom /home/node/.openMSX/share/systemroms/

COPY --chown=node:node in-container.sh /home/node/in-container.sh
WORKDIR /home/node
CMD ["bash", "/home/node/in-container.sh"]
