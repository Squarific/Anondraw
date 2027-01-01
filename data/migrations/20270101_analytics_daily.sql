-- Privacy-friendly first-party analytics aggregates (no cookies, accounts or IPs).
CREATE TABLE IF NOT EXISTS analytics_daily (
    stat_date DATE NOT NULL,
    metric VARCHAR(32) NOT NULL,
    dimension VARCHAR(191) NOT NULL,
    count BIGINT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (stat_date, metric, dimension),
    INDEX analytics_daily_metric_date (metric, stat_date)
);
