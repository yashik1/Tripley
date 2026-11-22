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

# Railway counts the kernel's cached copy of files as memory in use. On a CPU,
# Ollama reads the model into its own memory when it loads it (no mmap), so
# the cached copy of the model file is never needed: drop it every minute.
# (dd with iflag=nocache and count=0 asks the kernel to forget a file's cache.)
(
  while true; do
    for f in /root/.ollama/models/blobs/sha256-*; do
      [ -f "$f" ] && dd if="$f" iflag=nocache count=0 status=none 2>/dev/null
    done
    sleep 60
  done
) &

wait "$SERVER"
