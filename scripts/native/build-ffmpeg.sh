#!/usr/bin/env bash
set -euo pipefail
export PATH="/usr/bin:$PATH"
if [[ "${MSYSTEM:-}" == UCRT64 ]]; then export PATH="/ucrt64/bin:/usr/bin:$PATH"; fi

# Run with Git Bash. All paths supplied through environment variables must use
# Git Bash syntax (for example /c/Users/... rather than C:\Users\...).
platform=${1:?usage: build-ffmpeg.sh windows-x64|android-arm64|android-x64|harmony-arm64}
: "${FFMPEG_SOURCE:?point FFMPEG_SOURCE to a pinned, unpacked FFmpeg source tree}"
: "${FFMPEG_PREFIX:?point FFMPEG_PREFIX to an output directory}"
: "${FFMPEG_BUILD:?point FFMPEG_BUILD to a separate build directory}"

config=(
  --prefix="$FFMPEG_PREFIX"
  --enable-shared --disable-static --enable-pic
  --disable-programs --disable-doc --disable-debug
  --disable-encoders --disable-muxers --disable-devices --disable-filters
  --disable-avfilter --disable-network
  --disable-autodetect --disable-asm
  --disable-gpl --disable-nonfree
  --host-cc="${FFMPEG_HOST_CC:-i686-w64-mingw32-gcc}"
)

case "$platform" in
  windows-x64)
    config+=(
      --target-os=mingw32 --arch=x86_64
      --cc=gcc --cxx=g++ --ar=ar --nm=nm --ranlib=ranlib --strip=strip
    )
    ;;
  android-arm64|android-x64)
    : "${ANDROID_NDK_ROOT:?ANDROID_NDK_ROOT is required}"
    bin="$ANDROID_NDK_ROOT/toolchains/llvm/prebuilt/windows-x86_64/bin"
    if [[ "$platform" == android-arm64 ]]; then
      arch=aarch64
      target=aarch64-linux-android26
    else
      arch=x86_64
      target=x86_64-linux-android26
    fi
    config+=(
      --target-os=android --arch="$arch" --enable-cross-compile
      --cc="$bin/clang.exe" --cxx="$bin/clang++.exe"
      --ar="$bin/llvm-ar.exe" --nm="$bin/llvm-nm.exe"
      --ranlib="$bin/llvm-ranlib.exe" --strip="$bin/llvm-strip.exe"
      --extra-cflags="--target=$target -fPIC"
      --extra-ldflags="--target=$target"
    )
    ;;
  harmony-arm64)
    : "${HARMONY_NATIVE_ROOT:?HARMONY_NATIVE_ROOT is required}"
    bin="$HARMONY_NATIVE_ROOT/llvm/bin"
    sysroot="$HARMONY_NATIVE_ROOT/sysroot"
    config+=(
      --target-os=linux --arch=aarch64 --enable-cross-compile
      --cc="$bin/clang.exe" --cxx="$bin/clang++.exe"
      --ar="$bin/llvm-ar.exe" --nm="$bin/llvm-nm.exe"
      --ranlib="$bin/llvm-ranlib.exe" --strip="$bin/llvm-strip.exe"
      --extra-cflags="--target=aarch64-unknown-linux-ohos --sysroot=$sysroot -fPIC"
      --extra-ldflags="--target=aarch64-unknown-linux-ohos --sysroot=$sysroot"
    )
    ;;
  *) echo "unknown target: $platform" >&2; exit 2 ;;
esac

mkdir -p "$FFMPEG_PREFIX" "$FFMPEG_BUILD"
cd "$FFMPEG_BUILD"
"$FFMPEG_SOURCE/configure" "${config[@]}"
make -j "${FFMPEG_JOBS:-4}"
make install

# Fail a build that silently turned on a license-incompatible option.
if grep -Eq '^(CONFIG_GPL|CONFIG_NONFREE)=yes$' ffbuild/config.mak; then
  echo 'GPL or nonfree FFmpeg configuration detected' >&2
  exit 1
fi
