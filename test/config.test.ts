import { describe, expect, it } from "vitest";
import { delimiter } from "node:path";
import { homedir } from "node:os";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("uses safe defaults", () => {
    const config = loadConfig({}, []);
    expect(config.allowedRoots).toEqual([]);
    expect(config.redactSecrets).toBe(true);
    expect(config.allowNetwork).toBe(false);
    expect(config.maxFileBytes).toBe(1024 * 1024);
    expect(config.maxIndexFiles).toBe(5000);
  });

  it("parses allowed roots from the environment and expands ~", () => {
    const config = loadConfig(
      { LOCAL_GIT_MCP_ALLOWED_ROOTS: ["/work/a", "~/b"].join(delimiter) },
      [],
    );
    expect(config.allowedRoots).toEqual(["/work/a", `${homedir()}/b`]);
  });

  it("collects repeated --root CLI flags", () => {
    const config = loadConfig({}, ["--root", "/x", "--root", "/y"]);
    expect(config.allowedRoots).toEqual(["/x", "/y"]);
  });

  it("parses boolean and numeric overrides", () => {
    const config = loadConfig(
      {
        LOCAL_GIT_MCP_REDACT: "off",
        LOCAL_GIT_MCP_ALLOW_NETWORK: "1",
        LOCAL_GIT_MCP_MAX_FILE_BYTES: "2048",
        LOCAL_GIT_MCP_MAX_INDEX_FILES: "10",
      },
      [],
    );
    expect(config.redactSecrets).toBe(false);
    expect(config.allowNetwork).toBe(true);
    expect(config.maxFileBytes).toBe(2048);
    expect(config.maxIndexFiles).toBe(10);
  });

  it("ignores invalid numeric overrides", () => {
    const config = loadConfig({ LOCAL_GIT_MCP_MAX_FILE_BYTES: "-5" }, []);
    expect(config.maxFileBytes).toBe(1024 * 1024);
  });

  it("defaults to the bm25 search engine", () => {
    expect(loadConfig({}, []).searchEngine).toBe("bm25");
  });

  it("selects the fuse engine case-insensitively and rejects unknown values", () => {
    expect(
      loadConfig({ LOCAL_GIT_MCP_SEARCH_ENGINE: "FUSE" }, []).searchEngine,
    ).toBe("fuse");
    expect(
      loadConfig({ LOCAL_GIT_MCP_SEARCH_ENGINE: "elastic" }, []).searchEngine,
    ).toBe("bm25");
  });
});
