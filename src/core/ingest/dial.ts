export interface BreakerState {
  paused: boolean;
  epoch: number;
  reason: string | null;
  trippedAt: string | null;
  tripSeq: number;
}

export interface DialDecision {
  allowed: boolean;
  epoch: number;
  reason: string;
}

/**
 * The breaker is checked atomically at the dial boundary. Once a critical
 * finding trips the breaker, the next dial observes the new epoch and is
 * denied. This is the runtime enforcement point for invariant I5.
 */
export class DialGateway {
  private readonly breakers = new Map<string, BreakerState>();
  private readonly dials: { campaignId: string; at: string; epoch: number; seq: number }[] = [];
  private sequence = 0;

  private state(campaignId: string): BreakerState {
    let state = this.breakers.get(campaignId);
    if (!state) {
      state = { paused: false, epoch: 0, reason: null, trippedAt: null, tripSeq: 0 };
      this.breakers.set(campaignId, state);
    }
    return state;
  }

  trip(campaignId: string, reason: string, now: Date = new Date()): BreakerState {
    const state = this.state(campaignId);
    state.paused = true;
    state.epoch += 1;
    state.reason = reason;
    state.trippedAt = now.toISOString();
    this.sequence += 1;
    state.tripSeq = this.sequence;
    return { ...state };
  }

  resume(campaignId: string): BreakerState {
    const state = this.state(campaignId);
    state.paused = false;
    state.reason = null;
    state.trippedAt = null;
    return { ...state };
  }

  canDial(campaignId: string): DialDecision {
    const state = this.state(campaignId);
    return {
      allowed: !state.paused,
      epoch: state.epoch,
      reason: state.paused ? state.reason ?? "campaign is paused" : "allowed",
    };
  }

  dial(campaignId: string, now: Date = new Date()): DialDecision {
    this.sequence += 1;
    const decision = this.canDial(campaignId);
    if (decision.allowed) {
      this.dials.push({
        campaignId,
        at: now.toISOString(),
        epoch: decision.epoch,
        seq: this.sequence,
      });
    }
    return decision;
  }

  postPauseDials(): number {
    let violations = 0;
    for (const [campaignId, state] of this.breakers.entries()) {
      for (const dial of this.dials.filter((entry) => entry.campaignId === campaignId)) {
        // Sequence numbers are monotonic, unlike millisecond timestamps, so a
        // dial made immediately before a trip is not mis-counted as post-trip.
        if (state.paused && dial.seq > state.tripSeq && dial.epoch < state.epoch) {
          violations += 1;
        }
      }
    }
    return violations;
  }

  snapshot(): Record<string, { paused: boolean; epoch: number }> {
    return Object.fromEntries(
      Array.from(this.breakers.entries()).map(([id, state]) => [
        id,
        { paused: state.paused, epoch: state.epoch },
      ]),
    );
  }
}
