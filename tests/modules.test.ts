import { describe, expect, test } from "vitest";
import { moduleMap } from "@/lib/analyze/modules";

const map = (files: Record<string, string>, extra: string[] = []) => moduleMap(files, [...Object.keys(files), ...extra]);
const edges = (m: ReturnType<typeof moduleMap>) => m.edges.map((e) => `${e.from}->${e.to}:${e.imports}`).sort();

describe("module map", () => {
  test("TypeScript: relative imports and the @/ alias from tsconfig; npm packages and tests left out", () => {
    const m = map({
      "tsconfig.json": '{ "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["./src/*"] } } }',
      "src/app/page.tsx": 'import { Button } from "@/components/button";\nimport { db } from "../db/client";\nimport React from "react";',
      "src/app/api/route.ts": 'import { db } from "@/db/client";\nimport { log } from "@/lib/log";',
      "src/components/button.tsx": 'import { cn } from "@/lib/utils";',
      "src/db/client.ts": 'import postgres from "postgres";\nexport const db = postgres();',
      "src/lib/utils.ts": "export const cn = () => 1;",
      "src/lib/log.ts": "export const log = () => 1;",
      "src/app/page.test.tsx": 'import { db } from "@/db/client";',
    });
    // app/api is its own module: in Next.js it's the backend half of app/
    expect(edges(m)).toEqual(["src/app->src/components:1", "src/app->src/db:1", "src/app/api->src/db:1", "src/app/api->src/lib:1", "src/components->src/lib:1"]);
    expect(m.nodes.find((n) => n.id === "src/db")).toMatchObject({ kind: "data", files: 1 });
    expect(m.nodes.find((n) => n.id === "src/components")).toMatchObject({ kind: "client" });
  });

  test("Python: absolute imports from the package root and relative imports", () => {
    const m = map({
      "backend/app/main.py": "from app.api.main import api_router\nfrom app.core.config import settings",
      "backend/app/api/main.py": "from app.api.routes import items\n",
      "backend/app/api/routes/items.py": "from app import crud\nfrom app.models import Item\nfrom ..deps import SessionDep",
      "backend/app/api/deps.py": "from app.core import security",
      "backend/app/core/config.py": "import os",
      "backend/app/core/security.py": "from .config import settings",
      "backend/app/crud.py": "from app.models import Item",
      "backend/app/models.py": "from sqlmodel import SQLModel",
    });
    expect(edges(m)).toEqual(["backend/app->backend/app/api:1", "backend/app->backend/app/core:1", "backend/app/api->backend/app/core:1", "backend/app/api->backend/app:2"]);
    expect(m.nodes.find((n) => n.id === "backend/app")!.role).toBe("Top-level code");
    expect(m.nodes.find((n) => n.id === "backend/app/api")!.kind).toBe("server");
  });

  test("Go: packages under the module path in go.mod; two-way imports show as two edges", () => {
    const m = map({
      "go.mod": "module github.com/x/realworld\n\ngo 1.22",
      "hello.go": 'package main\nimport (\n\t"github.com/x/realworld/articles"\n\t"github.com/x/realworld/users"\n\t"github.com/gin-gonic/gin"\n)',
      "articles/routers.go": 'package articles\nimport (\n\t"github.com/x/realworld/users"\n)',
      "users/models.go": 'package users\nimport "github.com/x/realworld/articles"',
      "users/unit_test.go": 'package users\nimport "github.com/x/realworld/common"',
    });
    expect(edges(m)).toEqual(["(root)->articles:1", "(root)->users:1", "articles->users:1", "users->articles:1"]);
  });

  test("routes/ in a React app are pages; too little code gives no map", () => {
    const m = map({
      "frontend/src/routes/index.tsx": 'import { Card } from "../components/Card";',
      "frontend/src/routes/login.tsx": 'import { Card } from "../components/Card";',
      "frontend/src/components/Card.tsx": "export const Card = () => null;",
    });
    expect(m.nodes.find((n) => n.id === "frontend/src/routes")).toMatchObject({ kind: "client", role: "Pages" });
    expect(map({ "a.ts": 'import "./b"', "b.ts": "" }).nodes).toEqual([]);
  });
});
