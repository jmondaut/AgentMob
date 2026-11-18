// Local status server (SPEC §4): Claude Code hooks POST the session's state here.
// 127.0.0.1 only, random port, random token in the path. The URL goes into
// `<userData>/status-endpoint` (0600), which the hook script reads at every call.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { AgentStatus } from "@shared/types";
import { parseStatusPost } from "./core/status";
import { writeFileAtomic } from "./fsutil";

const MAX_BODY = 4096;

export class StatusServer {
  private server: Server | null = null;
  private readonly token = randomBytes(24).toString("hex");
  private port = 0;

  constructor(
    private readonly userDataDir: string,
    private readonly onStatus: (sessionId: string, state: AgentStatus) => boolean,
  ) {}

  get url(): string | undefined {
    return this.port ? `http://127.0.0.1:${this.port}/v1/${this.token}/status` : undefined;
  }

  get endpointFile(): string {
    return join(this.userDataDir, "status-endpoint");
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = createServer((req, res) => this.handle(req, res));
      server.requestTimeout = 5_000;
      server.headersTimeout = 5_000;
      server.maxHeadersCount = 30;
      server.on("error", reject);
      server.listen(0, "127.0.0.1", () => {
        this.port = (server.address() as AddressInfo).port;
        this.server = server;
        writeFileAtomic(this.endpointFile, this.url ?? "", 0o600);
        resolve();
      });
    });
  }

  close(): void {
    this.server?.close();
    this.server = null;
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const reply = (code: number) => {
      res.writeHead(code, { "content-type": "text/plain" }).end();
    };
    // Browsers send Origin on cross-site requests; DNS rebinding changes Host.
    if (req.headers.origin !== undefined || req.headers.host !== `127.0.0.1:${this.port}`) return reply(403);
    if (req.method !== "POST") return reply(405);
    if (!this.tokenMatches(req.url ?? "")) return reply(403);

    if (Number(req.headers["content-length"] ?? 0) > MAX_BODY) {
      reply(413);
      req.destroy();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let tooBig = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        if (!tooBig) reply(413);
        tooBig = true;
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooBig) return;
      const msg = parseStatusPost(Buffer.concat(chunks).toString("utf8"));
      if (!msg) return reply(400);
      reply(this.onStatus(msg.session, msg.state) ? 204 : 404);
    });
    req.on("error", () => {
      if (!res.headersSent) reply(400);
    });
  }

  private tokenMatches(path: string): boolean {
    const expected = Buffer.from(`/v1/${this.token}/status`);
    const got = Buffer.from(path);
    return got.length === expected.length && timingSafeEqual(got, expected);
  }
}
