import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Append-only JSONL evidence log. This is the scale seam: a local file in the
 * demo, a Kafka/SQS consumer or ClickHouse table in production. Writes are
 * serialised in-process so a burst cannot interleave partial lines.
 */
export class AppendOnlyJsonl<T> {
  private readonly filePath: string;
  private queue: Promise<void> = Promise.resolve();

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async append(item: T): Promise<void> {
    const line = `${JSON.stringify(item)}\n`;
    this.queue = this.queue.then(async () => {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      await appendFile(this.filePath, line, "utf8");
    });
    return this.queue;
  }

  async readAll(): Promise<T[]> {
    try {
      const raw = await readFile(this.filePath, "utf8");
      return raw
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line) as T);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  async count(): Promise<number> {
    return (await this.readAll()).length;
  }
}
