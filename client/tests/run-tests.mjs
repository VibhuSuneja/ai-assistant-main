import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { run } from "node:test";
import { spec } from "node:test/reporters";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientRoot = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);
const Module = require("node:module");
const ts = require("typescript");

function collectTsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      collectTsFiles(full, out);
    } else if (
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
      !entry.name.endsWith(".d.ts")
    ) {
      out.push(full);
    }
  }
  return out;
}

function compileTree(tmpDir) {
  const sourceDirs = ["app", "lib", "context", "hooks", "components", "tests"];
  const files = [];
  for (const dir of sourceDirs) {
    collectTsFiles(path.join(clientRoot, dir), files);
  }

  for (const srcPath of files) {
    const rel = path.relative(clientRoot, srcPath);
    const outRel = rel.replace(/\.tsx?$/, ".js");
    const outPath = path.join(tmpDir, outRel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });

    const source = fs.readFileSync(srcPath, "utf8");
    const result = ts.transpileModule(source, {
      fileName: srcPath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
        allowSyntheticDefaultImports: true,
        resolveJsonModule: true,
        strict: true,
      },
    });
    fs.writeFileSync(outPath, result.outputText, "utf8");
  }
}

function installHooks(tmpDir) {
  const realReact = require("react");
  const originalUseState = realReact.useState;
  realReact.useState = function wrappedUseState(initialState) {
    const tracker = globalThis.__RBAC_TEST_STATE_OVERRIDES__;
    if (tracker && typeof tracker.count === "number") {
      const idx = tracker.count;
      tracker.count += 1;
      if (
        tracker.overrides &&
        Object.prototype.hasOwnProperty.call(tracker.overrides, idx)
      ) {
        return originalUseState(tracker.overrides[idx]);
      }
    }
    return originalUseState(initialState);
  };

  const STUB_NEXT_NAVIGATION = "__stub_next_navigation__";
  const STUB_NEXT_LINK = "__stub_next_link__";
  const STUB_AXIOS_LIB = "__stub_axios_lib__";

  const stubModules = {
    [STUB_NEXT_NAVIGATION]: {
      useRouter: () => ({
        push: (url) => {
          if (Array.isArray(globalThis.__TEST_ROUTER_PUSHES__)) {
            globalThis.__TEST_ROUTER_PUSHES__.push(url);
          }
        },
        replace: () => {},
        prefetch: () => {},
        back: () => {},
      }),
      usePathname: () => globalThis.__TEST_PATHNAME__ || "/",
      useSearchParams: () => new URLSearchParams(),
      redirect: () => {},
    },
    [STUB_NEXT_LINK]: {
      __esModule: true,
      default: function MockNextLink({ href, children, ...rest }) {
        return realReact.createElement(
          "a",
          {
            href: typeof href === "string" ? href : String(href || ""),
            ...rest,
          },
          children
        );
      },
    },
    [STUB_AXIOS_LIB]: {
      __esModule: true,
      default: {
        get: async () => ({ data: {} }),
        post: async () => ({ data: {} }),
        put: async () => ({ data: {} }),
        patch: async () => ({ data: {} }),
        delete: async () => ({ data: {} }),
        interceptors: {
          request: { use: () => {} },
          response: { use: () => {} },
        },
      },
    },
  };

  const originalResolveFilename = Module._resolveFilename;
  const originalLoad = Module._load;
  const clientNodeModules = path.join(clientRoot, "node_modules");

  Module._resolveFilename = function patchedResolve(
    request,
    parent,
    isMain,
    options
  ) {
    if (request === "next/navigation") return STUB_NEXT_NAVIGATION;
    if (request === "next/link") return STUB_NEXT_LINK;
    if (request === "@/lib/axios") return STUB_AXIOS_LIB;

    if (request.startsWith("@/")) {
      const targetBase = path.join(tmpDir, request.slice(2));
      for (const candidate of [
        targetBase,
        `${targetBase}.js`,
        path.join(targetBase, "index.js"),
      ]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      }
    }

    const isBareSpecifier =
      !request.startsWith(".") &&
      !request.startsWith("/") &&
      !request.startsWith("node:") &&
      !path.isAbsolute(request);

    if (
      isBareSpecifier &&
      parent &&
      typeof parent.filename === "string" &&
      parent.filename.startsWith(tmpDir)
    ) {
      try {
        return originalResolveFilename.call(this, request, parent, isMain, {
          ...options,
          paths: [clientNodeModules, clientRoot],
        });
      } catch {
        // Fall through to default resolution (e.g. Node built-ins)
      }
    }

    try {
      return originalResolveFilename.call(this, request, parent, isMain, options);
    } catch {
      return originalResolveFilename.call(this, request, parent, isMain, {
        ...options,
        paths: [clientNodeModules, clientRoot],
      });
    }
  };

  Module._load = function patchedLoad(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubModules, request)) {
      return stubModules[request];
    }
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (Object.prototype.hasOwnProperty.call(stubModules, resolved)) {
      return stubModules[resolved];
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  return () => {
    realReact.useState = originalUseState;
    Module._resolveFilename = originalResolveFilename;
    Module._load = originalLoad;
  };
}

async function main() {
  const tmpDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "ai-assistant-client-tests-")
  );
  let restoreHooks = null;
  let failed = false;

  try {
    fs.writeFileSync(
      path.join(tmpDir, "package.json"),
      JSON.stringify({ type: "commonjs" }),
      "utf8"
    );
    compileTree(tmpDir);
    restoreHooks = installHooks(tmpDir);

    const testFiles = [
      path.join(tmpDir, "tests", "rbac.test.js"),
      path.join(tmpDir, "tests", "ui-rbac.test.js"),
      path.join(tmpDir, "tests", "rbac.challenger.test.js"),
    ];

    const stream = run({
      files: testFiles,
      isolation: "none",
    });

    stream.on("test:fail", () => {
      failed = true;
    });

    const reporter = spec();
    stream.compose(reporter).pipe(process.stdout);

    await new Promise((resolve, reject) => {
      stream.on("end", resolve);
      stream.on("error", reject);
    });
  } finally {
    if (restoreHooks) {
      restoreHooks();
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  if (failed) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
