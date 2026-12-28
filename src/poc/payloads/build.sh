#!/usr/bin/env bash
# Builds InfamousFTP.elf and nanodns.elf with startup code that supports firmware up to 14.42.
# Needs nix, curl and unzip.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
crt="$here/../local_worker"
work=$(mktemp -d)
trap 'rm -rf "$work" "$crt/third_party/sdk-crt/build"' EXIT
curl -fsSL -o "$work/sdk.zip" https://github.com/ps5-payload-dev/sdk/releases/download/v0.50/ps5-payload-sdk.zip
echo "2993a69e52fea04a32bf1753318fc60b3f918ab635bdf946870e7d1849557bb2  $work/sdk.zip" | sha256sum -c -
unzip -q "$work/sdk.zip" -d "$work"
export HERE="$here" CRT="$crt" WORK="$work"
nix-shell -p llvmPackages_19.clang-unwrapped llvmPackages_19.lld llvmPackages_19.llvm --run '
  set -e
  mkdir "$WORK/bin"
  for t in clang clang++ clang-cpp ld.lld llvm-ar llvm-nm llvm-objcopy llvm-ranlib llvm-strip; do ln -s "$(command -v $t)" "$WORK/bin/$t"; done
  printf "#!/bin/sh\necho %s/bin\n" "$WORK" > "$WORK/bin/llvm-config"
  chmod +x "$WORK/bin/llvm-config"
  export LLVM_CONFIG="$WORK/bin/llvm-config"
  sdk="$WORK/ps5-payload-sdk"; cc="$sdk/bin/prospero-clang"
  make -C "$CRT" PS5_PAYLOAD_SDK="$sdk" "$CRT/third_party/sdk-crt/build/crt1.o" >/dev/null 2>&1 ||
    make -C "$CRT" PS5_PAYLOAD_SDK="$sdk" ./third_party/sdk-crt/build/crt1.o
  obj="$CRT/third_party/sdk-crt/build/crt1.o"
  src="$HERE/infamous_ftp/src"
  "$cc" -O2 -nostartfiles -DVERSION_TAG="\"infamous-1.0\"" -o "$HERE/infamous_ftp/InfamousFTP.elf" \
    "$src"/{cmd,io,notify,procs,self,sha256,srv,cmd-prospero,io-freebsd,main-prospero,self-prospero}.c "$obj"
  "$cc" -O2 -std=c11 -DPLATFORM_PS5=1 -nostartfiles -o "$HERE/nanodns/nanodns.elf" "$HERE/nanodns/main.c" "$obj" -lSceNet
  llvm-strip --strip-all "$HERE/infamous_ftp/InfamousFTP.elf" "$HERE/nanodns/nanodns.elf"
'
