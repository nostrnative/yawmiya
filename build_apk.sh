#!/bin/bash
set -e

echo "🚀 Starting APK Build Process..."

# Ensure we are in the project root
if [ ! -f "package.json" ]; then
    echo "❌ Error: package.json not found. Please run this script from the project root."
    exit 1
fi

# Set up Android NDK environment for OpenSSL build
NDK_VERSION="25.2.9519653"
echo "${ANDROID_HOME}"
NDK_HOME="${ANDROID_HOME}/ndk/${NDK_VERSION}"
TOOLCHAIN="${NDK_HOME}/toolchains/llvm/prebuilt/darwin-x86_64"

# Export RANLIB to fix OpenSSL build issue
export RANLIB="${TOOLCHAIN}/bin/llvm-ranlib"
export TARGET_RANLIB="${TOOLCHAIN}/bin/llvm-ranlib"

echo "📋 NDK Environment:"
echo "   NDK_HOME: ${NDK_HOME}"
echo "   RANLIB: ${RANLIB}"

# Install dependencies
echo "📦 Installing dependencies..."
npm install

# Initialize Android project
echo "🤖 Initializing Android project..."
npx tauri android init

# Build the APK
echo "🔨 Building Android APK..."
npx tauri android build --apk true

# Define paths
RELEASE_DIR="src-tauri/gen/android/app/build/outputs/apk/universal/release"
SOURCE_SIGNED="$RELEASE_DIR/app-universal-release.apk"
SOURCE_UNSIGNED="$RELEASE_DIR/app-universal-release-unsigned.apk"
DEST_DIR="releases"
DEST_FILE="$DEST_DIR/app-release.apk"

# Check if build succeeded and move file
if [ -f "$SOURCE_SIGNED" ]; then
    mkdir -p "$DEST_DIR"
    cp "$SOURCE_SIGNED" "$DEST_FILE"
    echo "✅ Success! Signed APK is ready."
    echo "📍 Location: $DEST_FILE"
elif [ -f "$SOURCE_UNSIGNED" ]; then
    mkdir -p "$DEST_DIR"
    cp "$SOURCE_UNSIGNED" "$DEST_FILE"
    echo "⚠️  Success! Unsigned APK is ready (signing config missing)."
    echo "📍 Location: $DEST_FILE"
else
    echo "❌ Build failed. APK not found at expected location: $RELEASE_DIR"
    exit 1
fi
