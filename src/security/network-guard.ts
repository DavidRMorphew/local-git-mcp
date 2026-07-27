import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import dgram from "node:dgram";

/**
 * Defense-in-depth: disable every outbound network primitive in this process.
 *
 * The server never intentionally performs network I/O, but "no leakage" should
 * hold by construction rather than by promise — even if a future dependency
 * tried to phone home, these overrides make the attempt throw loudly.
 *
 * Notes:
 * - stdio MCP transport is unaffected: stdin/stdout are inherited file
 *   descriptors, not new connections.
 * - git subprocesses are separate processes and unaffected, but this server
 *   only ever invokes local read-only git commands (see GitService).
 */
export function installNetworkGuard(): void {
  const deny = (api: string) => {
    return function blockedNetworkCall(): never {
      throw new Error(
        `[local-git-mcp] Blocked outbound network call (${api}). ` +
          "This server runs fully offline. Set LOCAL_GIT_MCP_ALLOW_NETWORK=1 to disable this guard.",
      );
    };
  };

  (globalThis as { fetch: unknown }).fetch = deny("fetch");

  (http as { request: unknown }).request = deny("http.request");
  (http as { get: unknown }).get = deny("http.get");
  (https as { request: unknown }).request = deny("https.request");
  (https as { get: unknown }).get = deny("https.get");

  (net as { connect: unknown }).connect = deny("net.connect");
  (net as { createConnection: unknown }).createConnection = deny(
    "net.createConnection",
  );
  (net.Socket.prototype as { connect: unknown }).connect = deny(
    "net.Socket.connect",
  );

  (tls as { connect: unknown }).connect = deny("tls.connect");
  (dgram as { createSocket: unknown }).createSocket = deny(
    "dgram.createSocket",
  );
}
