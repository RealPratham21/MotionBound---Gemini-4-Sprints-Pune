export interface RateLimiterOptions {
  ipWindowMs: number;
  maxRequestsPerIpWindow: number;
  maxCallsPerMatch: number;
  matchTtlMs: number;
}

const DEFAULT_OPTIONS: RateLimiterOptions = {
  ipWindowMs: 60_000,
  maxRequestsPerIpWindow: 36,
  maxCallsPerMatch: 15,
  matchTtlMs: 15 * 60_000,
};

interface MatchBudgetEntry {
  count: number;
  lastSeenMs: number;
}

export class BanterBudgetGuard {
  private readonly options: RateLimiterOptions;
  private readonly ipHits = new Map<string, number[]>();
  private readonly matchBudgets = new Map<string, MatchBudgetEntry>();

  constructor(options: Partial<RateLimiterOptions> = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  getMaxCallsPerMatch(): number {
    return this.options.maxCallsPerMatch;
  }

  checkAndConsumeIp(ip: string, nowMs = Date.now()): {
    allowed: boolean;
    retryAfterSeconds?: number;
  } {
    const key = ip || 'unknown';
    const cutoff = nowMs - this.options.ipWindowMs;
    const recent = (this.ipHits.get(key) ?? []).filter((ts) => ts > cutoff);

    if (recent.length >= this.options.maxRequestsPerIpWindow) {
      this.ipHits.set(key, recent);
      const oldest = recent[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + this.options.ipWindowMs - nowMs) / 1000),
      );
      return { allowed: false, retryAfterSeconds };
    }

    recent.push(nowMs);
    this.ipHits.set(key, recent);

    if (this.ipHits.size > 500) {
      this.prune(nowMs);
    }
    return { allowed: true };
  }

  consumeMatchCall(matchId: string, nowMs = Date.now()): {
    allowed: boolean;
    callsUsed: number;
    maxCallsPerMatch: number;
  } {
    const existing = this.matchBudgets.get(matchId);
    const activeCount =
      existing && nowMs - existing.lastSeenMs <= this.options.matchTtlMs
        ? existing.count
        : 0;

    if (activeCount >= this.options.maxCallsPerMatch) {
      this.matchBudgets.set(matchId, { count: activeCount, lastSeenMs: nowMs });
      return {
        allowed: false,
        callsUsed: activeCount,
        maxCallsPerMatch: this.options.maxCallsPerMatch,
      };
    }

    const nextCount = activeCount + 1;
    this.matchBudgets.set(matchId, { count: nextCount, lastSeenMs: nowMs });

    if (this.matchBudgets.size > 500) {
      this.prune(nowMs);
    }
    return {
      allowed: true,
      callsUsed: nextCount,
      maxCallsPerMatch: this.options.maxCallsPerMatch,
    };
  }

  private prune(nowMs: number): void {
    const ipCutoff = nowMs - this.options.ipWindowMs;
    for (const [ip, hits] of this.ipHits.entries()) {
      const kept = hits.filter((ts) => ts > ipCutoff);
      if (kept.length === 0) {
        this.ipHits.delete(ip);
      } else {
        this.ipHits.set(ip, kept);
      }
    }

    for (const [matchId, entry] of this.matchBudgets.entries()) {
      if (nowMs - entry.lastSeenMs > this.options.matchTtlMs) {
        this.matchBudgets.delete(matchId);
      }
    }
  }
}
