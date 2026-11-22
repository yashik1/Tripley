#!/bin/sh
# Starts Ollama, then makes sure the model is on the volume (a fresh volume
# downloads it once, about 3.3 GB; afterwards this only checks for updates).
# OLLAMA_MODEL here should match OLLAMA_MODEL on the functions service.
MODEL="${OLLAMA_MODEL:-qwen3-vl:4b-instruct}"

# Ollama logs to stderr; send it to stdout so Railway doesn't show every line as an error.
ollama serve 2>&1 &
SERVER=$!

i=0
until OLLAMA_HOST=127.0.0.1:11434 ollama list >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -gt 120 ]; then
    echo "ollama did not start" >&2
    exit 1
  fi
  sleep 1
done

if OLLAMA_HOST=127.0.0.1:11434 ollama pull "$MODEL"; then
  echo "model ready: $MODEL"
else
  echo "could not download $MODEL; the AI helpers answer 'busy' until it's there (restart to retry)" >&2
fi

wait "$SERVER"
