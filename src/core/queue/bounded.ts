import type { QueueStats } from "../types";
import type { AppendOnlyJsonl } from "../storage/append-log";

export interface EnqueueResult {
  accepted: boolean;
  backpressured: boolean;
  spooled: boolean;
  reason: string;
}

/**
 * Bounded in-process queue. On overflow it either spools to a durable JSONL
 * file and returns explicit backpressure, or rejects the item. It never
 * silently drops work.
 */
export class BoundedQueue<T> {
  private readonly capacity: number;
  private readonly spool?: AppendOnlyJsonl<T>;
  private items: T[] = [];
  private counters = {
    enqueued: 0,
    processed: 0,
    rejected: 0,
    dropped: 0,
    spooled: 0,
  };

  constructor(capacity: number, spool?: AppendOnlyJsonl<T>) {
    this.capacity = Math.max(1, capacity);
    this.spool = spool;
  }

  async enqueue(item: T): Promise<EnqueueResult> {
    if (this.items.length >= this.capacity) {
      this.counters.rejected += 1;
      if (this.spool) {
        await this.spool.append(item);
        this.counters.spooled += 1;
        return {
          accepted: false,
          backpressured: true,
          spooled: true,
          reason: "queue full; item durably spooled, caller should retry later",
        };
      }
      return {
        accepted: false,
        backpressured: true,
        spooled: false,
        reason: "queue full; item rejected explicitly",
      };
    }
    this.items.push(item);
    this.counters.enqueued += 1;
    return { accepted: true, backpressured: false, spooled: false, reason: "accepted" };
  }

  dequeue(): T | undefined {
    const item = this.items.shift();
    if (item !== undefined) this.counters.processed += 1;
    return item;
  }

  async drain(): Promise<T[]> {
    const drained = this.items.splice(0, this.items.length);
    this.counters.processed += drained.length;
    return drained;
  }

  get depth(): number {
    return this.items.length;
  }

  stats(): QueueStats {
    return {
      ...this.counters,
      depth: this.items.length,
      capacity: this.capacity,
    };
  }
}
