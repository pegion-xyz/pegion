#!/usr/bin/env bash
# Fetches forge-std (MIT/Apache-2.0) into contracts/lib at a pinned tag. Not committed; run once before forge.
set -euo pipefail
cd "$(dirname "$0")"
TAG=v1.11.0
mkdir -p lib
if [ ! -d lib/forge-std/.git ]; then
  mkdir -p lib/forge-std
  git -C lib/forge-std init -q
  git -C lib/forge-std fetch -q --depth 1 https://github.com/foundry-rs/forge-std.git "refs/tags/$TAG:refs/tags/$TAG"
  git -c advice.detachedHead=false -C lib/forge-std checkout -q "$TAG"
fi
echo "forge-std ready at $(git -C lib/forge-std describe --tags 2>/dev/null || echo "$TAG")"
