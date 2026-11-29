CREATE TABLE IF NOT EXISTS trace_search_audit (
    id BIGSERIAL PRIMARY KEY,
    actor_id TEXT NOT NULL,
    target_id TEXT,
    query_kind TEXT NOT NULL,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    run_id TEXT,
    correlation_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS trace_search_audit_actor_time ON trace_search_audit(actor_id, created_at DESC);
