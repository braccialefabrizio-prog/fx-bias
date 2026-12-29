#!/usr/bin/env bash
# L'inferenza rimane sul runner. Non servono chiavi di servizi a pagamento.
set -euo pipefail
cache="${RUNNER_TEMP:?}/modello-ef"
mkdir -p "$cache"
artifact(){
  local path="$cache/$1" hash=$2 url=$3
  if ! echo "$hash  $path" | sha256sum --status -c -; then
    curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 --retry-max-time 240 --max-time 240 "$url" -o "$path.part"
    echo "$hash  $path.part" | sha256sum -c -
    mv "$path.part" "$path"
  fi
}
artifact llama.tar.gz 55a4deab44cd11f9543c1f081e48155137dcc11d4a887116a86aa85b0e85b48f \
  https://github.com/ggml-org/llama.cpp/releases/download/b13801/llama-b13801-bin-ubuntu-x64.tar.gz
artifact model.gguf 00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4 \
  'https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q4_K_M.gguf?download=true'
bin="$(mktemp -d)"
tar -xzf "$cache/llama.tar.gz" -C "$bin" --strip-components=1
"$bin/llama-server" -m "$cache/model.gguf" --offline --alias easy-finance --host 127.0.0.1 --port 18786 \
  --no-webui --reasoning off --jinja --no-warmup -c 4096 -t 4 --parallel 1 > "$RUNNER_TEMP/llama-ef.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for i in {1..70}; do
  kill -0 "$pid"
  if curl -fs --max-time 2 http://127.0.0.1:18786/health >/dev/null; then
    node tools/editoriale.mjs "$1"
    exit 0
  fi
  sleep 1
done
echo '::warning::Modello non disponibile. La versione con i dati resta online.'
exit 1
