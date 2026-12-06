-- One durable receipt per batch, committed alongside the clicks and counters.
CREATE TABLE IF NOT EXISTS analytics_batches (
    id UUID PRIMARY KEY
);
