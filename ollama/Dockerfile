# Tripley's AI model server (Railway "ollama" service, private network only).
# Build context: the repository root. The model lives on a volume at /root/.ollama.
FROM ollama/ollama:0.40.17

# Listen on IPv4 and IPv6 (Railway's private network).
ENV OLLAMA_HOST=[::]:11434 \
    OLLAMA_KEEP_ALIVE=5m \
    OLLAMA_NUM_PARALLEL=1 \
    OLLAMA_MAX_LOADED_MODELS=1 \
    OLLAMA_MAX_QUEUE=20 \
    OLLAMA_CONTEXT_LENGTH=6144 \
    OLLAMA_FLASH_ATTENTION=1 \
    OLLAMA_KV_CACHE_TYPE=q8_0

COPY ollama/start.sh /start.sh
EXPOSE 11434
ENTRYPOINT ["/bin/sh", "/start.sh"]
