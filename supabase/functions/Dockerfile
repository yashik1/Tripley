# Tripley's edge functions on Supabase's edge runtime (Railway "functions" service).
# Build context: the repository root. Railway sets PORT; the gateway reaches
# this service over the private network.
FROM supabase/edge-runtime:v1.79.3

COPY supabase/functions /home/deno/functions
# Only the functions themselves are served (see main/index.ts).
RUN rm -f /home/deno/functions/Dockerfile /home/deno/functions/railway.json

ENV EDGE_RUNTIME_PORT=9000
EXPOSE 9000
# Listens on IPv4 and IPv6 (Railway's private network). Workers answer within
# seconds; the 150 s idle limit only stops a function that hangs before answering.
ENTRYPOINT ["/bin/sh", "-c", "exec edge-runtime start --main-service /home/deno/functions/main --ip :: --port \"${PORT:-9000}\" --user-worker-request-idle-timeout 150000"]
