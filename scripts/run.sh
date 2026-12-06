#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE="${PRAMAAN_IMAGE:-pramaan-yubi}-demo"

echo "Pramaan Yubi — building the lightweight demo target (tsx + zod, no Next build)"
docker build --target demo -t "${IMAGE}" "${ROOT}"

echo "Pramaan Yubi — running the one-command proof: sample audit + invariants + redteam + 100k benchmark"
docker run --rm "${IMAGE}"
