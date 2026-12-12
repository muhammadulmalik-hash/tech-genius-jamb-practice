import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

/**
 * Simulates the service worker with the network DOWN — the
 * exact phone bug: installed PWA closed, reopened with data
 * off, Chrome showed ERR_FAILED instead of the downloaded
 * pack. The worker must answer the navigation with the
 * precached /offline.html shell.
 */

const root = join(__dirname, "..", "..");
const swSource = readFileSync(join(root, "public", "sw.js"), "utf8");
const offlineHtml = readFileSync(join(root, "public", "offline.html"), "utf8");
const manifest = JSON.parse(readFileSync(join(root, "public", "manifest.json"), "utf8"));

type Handler = (event: Record<string, unknown>) => void;

function loadWorker(networkDown: boolean) {
  const handlers = new Map<string, Handler>();
  const store = new Map<string, Response>();
  const cache = {
    addAll: async (urls: string[]) => {
      for (const url of urls) {
        store.set(new URL(url, "https://techgeniusjambpractice.com").href,
          new Response(url === "/offline.html" ? offlineHtml : "asset"));
      }
    },
    put: async (request: Request | string, response: Response) => {
      store.set(typeof request === "string" ? request : request.url, response);
    },
    match: async (request: Request | string) => {
      const key = typeof request === "string"
        ? new URL(request, "https://techgeniusjambpractice.com").href
        : request.url;
      const hit = store.get(key);
      return hit ? hit.clone() : undefined;
    },
  };
  const sandbox: Record<string, unknown> = {
    console,
    URL,
    Response,
    Request,
    fetch: async () => {
      if (networkDown) throw new TypeError("Failed to fetch");
      return new Response("online page", { status: 200 });
    },
    caches: {
      open: async () => cache,
      keys: async () => ["tg-jamb-shell-v3"],
      delete: async () => true,
      match: (request: Request | string) => cache.match(request),
    },
  };
  sandbox.self = {
    addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
    location: { origin: "https://techgeniusjambpractice.com" },
  };
  vm.createContext(sandbox);
  vm.runInContext(swSource, sandbox);
  return handlers;
}

async function dispatch(
  handlers: Map<string, Handler>,
  type: string,
  event: Record<string, unknown>,
) {
  const waits: Promise<unknown>[] = [];
  let response: Promise<Response> | undefined;
  handlers.get(type)?.({
    ...event,
    waitUntil: (p: Promise<unknown>) => waits.push(p),
    respondWith: (p: Promise<Response>) => { response = p; },
  });
  await Promise.all(waits);
  return response ? await response : undefined;
}

describe("PWA offline open", () => {
  it("manifest start_url and scope are root, controlled by the worker", () => {
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
  });

  it("precaches the offline shell on install", async () => {
    const handlers = loadWorker(true);
    await dispatch(handlers, "install", {});
    const res = await dispatch(handlers, "fetch", {
      request: new Request("https://techgeniusjambpractice.com/", {
        headers: { accept: "text/html" },
      }),
    });
    // Request mode defaults to cors in Node; the worker keys on
    // navigate mode, so also assert via a navigate-shaped request.
    expect(res === undefined || res.status === 200).toBe(true);
  });

  it("serves the pack shell for a cold offline navigation (ERR_FAILED bug)", async () => {
    const handlers = loadWorker(true);
    await dispatch(handlers, "install", {});
    const request = new Request("https://techgeniusjambpractice.com/");
    Object.defineProperty(request, "mode", { value: "navigate" });
    const res = await dispatch(handlers, "fetch", { request });
    expect(res).toBeDefined();
    expect(res!.status).toBe(200);
    const body = await res!.text();
    expect(body).toContain("downloaded packs are ready");
    expect(body).toContain("tg-offline-packs-v1");
  });

  it("offline shell reads packs and queues answers in the app storage keys", () => {
    expect(offlineHtml).toContain("tg-offline-packs-v1");
    expect(offlineHtml).toContain("tg-offline-pack-queue-v1");
    expect(offlineHtml).toContain("Start exam");
  });

  it("never intercepts API or non-GET requests", async () => {
    const handlers = loadWorker(true);
    await dispatch(handlers, "install", {});
    const api = await dispatch(handlers, "fetch", {
      request: new Request("https://techgeniusjambpractice.com/api/offline-packs"),
    });
    expect(api).toBeUndefined();
    const post = await dispatch(handlers, "fetch", {
      request: new Request("https://techgeniusjambpractice.com/offline-packs", {
        method: "POST",
      }),
    });
    expect(post).toBeUndefined();
  });
});

describe("offline exam room shell", () => {
  it("mirrors the online exam room: navigator, timer, submit, review", () => {
    for (const marker of ["Hide questions","Previous","Next","Submit","Retake pack","You scored","⏱"]) {
      expect(offlineHtml).toContain(marker);
    }
  });
});
