#!/usr/bin/env bash
# Builds infamous-helper.elf. Needs nix, curl, unzip and make.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL -o "$work/sdk.zip" https://github.com/ps5-payload-dev/sdk/releases/download/v0.50/ps5-payload-sdk.zip
echo "2993a69e52fea04a32bf1753318fc60b3f918ab635bdf946870e7d1849557bb2  $work/sdk.zip" | sha256sum -c -
unzip -q "$work/sdk.zip" -d "$work"
export HERE="$here" WORK="$work"
nix-shell -p llvmPackages_19.clang-unwrapped llvmPackages_19.lld llvmPackages_19.llvm --run '
  set -e
  mkdir "$WORK/bin"
  for t in clang clang++ clang-cpp ld.lld llvm-ar llvm-nm llvm-objcopy llvm-ranlib llvm-strip; do ln -s "$(command -v $t)" "$WORK/bin/$t"; done
  printf "#!/bin/sh\necho %s/bin\n" "$WORK" > "$WORK/bin/llvm-config"
  chmod +x "$WORK/bin/llvm-config"
  rm -f "$HERE/infamous-helper.elf"
  LLVM_CONFIG="$WORK/bin/llvm-config" make -C "$HERE" PS5_PAYLOAD_SDK="$WORK/ps5-payload-sdk" STRIP="$WORK/bin/llvm-strip"
  rm -rf "$HERE/third_party/sdk-crt/build"
'
