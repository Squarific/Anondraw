function RateLimiter (options) {
	options = options || {};
	this.windowMs = options.windowMs || 10000;
	this.max = options.max || 30;
	this.maxBuckets = options.maxBuckets || 50000;
	this.buckets = Object.create(null);
	this.bucketCount = 0;
	this.lastCleanup = 0;
}

RateLimiter.prototype.check = function check (key, now) {
	if (typeof now !== "number" || !isFinite(now)) now = Date.now();
	this.cleanup(now);

	var bucket = this.buckets[key] || null;
	if (bucket && now < bucket.resetAt) {
		if (bucket.count >= this.max) {
			return {
				allowed: false,
				retryAfterMs: Math.max(1, bucket.resetAt - now),
				remaining: 0
			};
		}
		bucket.count++;
		return {
			allowed: true,
			retryAfterMs: 0,
			remaining: this.max - bucket.count
		};
	}

	if (!bucket && this.bucketCount >= this.maxBuckets) {
		this.cleanup(now, true);
		bucket = this.buckets[key] || null;
		if (!bucket && this.bucketCount >= this.maxBuckets) {
			return {
				allowed: false,
				retryAfterMs: this.windowMs,
				remaining: 0
			};
		}
	}

	if (!bucket) this.bucketCount++;
	this.buckets[key] = {
		count: 1,
		resetAt: now + this.windowMs
	};
	return {
		allowed: true,
		retryAfterMs: 0,
		remaining: this.max - 1
	};
};

RateLimiter.prototype.cleanup = function cleanup (now, force) {
	if (typeof now !== "number" || !isFinite(now)) now = Date.now();
	if (!force && now - this.lastCleanup < this.windowMs && this.bucketCount < this.maxBuckets) return;

	var active = Object.create(null);
	var count = 0;
	for (var key in this.buckets) {
		if (this.buckets[key].resetAt > now) {
			active[key] = this.buckets[key];
			count++;
		}
	}
	this.buckets = active;
	this.bucketCount = count;
	this.lastCleanup = now;
};

module.exports = RateLimiter;
