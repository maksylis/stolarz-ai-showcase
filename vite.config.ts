// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { loadEnv } from "vite";

// The Lovable preset only exposes VITE_* from .env files. Server functions read
// process.env, so copy the server-only key there for local dev. Never put it in
// `define` or give it a VITE_ prefix: that would inline it into the browser bundle.
// An already set environment variable wins. Production uses Lovable Secrets.
const { OPENAI_API_KEY } = loadEnv(
  process.env["NODE_ENV"] ?? "development",
  process.cwd(),
  "OPENAI_API_KEY",
);
if (OPENAI_API_KEY) process.env["OPENAI_API_KEY"] ||= OPENAI_API_KEY;

// `npm run dev:phone` (test na telefonie przez tunel): bez WebSocketu HMR. Klient Vite po
// zerwaniu otwartego połączenia czeka na serwer i przeładowuje stronę — przez chwilową przerwę
// tunelu Safari gubiło nagrywanie. Bez serwera WS połączenie nigdy się nie otwiera, więc nie ma
// czego zerwać. Zmiany w kodzie widać po ręcznym odświeżeniu.
const modeArg = process.argv.indexOf("--mode");
const phoneMode = modeArg >= 0 && process.argv[modeArg + 1] === "phone";

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    // Dev only: lets a tunnel (Cloudflare quick tunnel, localhost.run) reach the dev server
    // (e.g. testing on a phone).
    server: {
      allowedHosts: [".trycloudflare.com", ".lhr.life", ".localhost.run"],
      ...(phoneMode ? { hmr: false, ws: false } : {}),
    },
    // Moduł CommonJS importowany przez three/zustand: bez wstępnego zbudowania kolejny start
    // serwera podawał go surowo ("does not provide an export named ...WithSelector").
    optimizeDeps: {
      include: [
        "use-sync-external-store/shim/with-selector",
        // Scalanie geometrii sceny 3D — bez tego pierwsze wejście w 3D przeładowuje stronę.
        "three/examples/jsm/utils/BufferGeometryUtils.js",
      ],
    },
  },
});
