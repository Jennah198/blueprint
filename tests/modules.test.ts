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

  test("groups Java by package and follows its imports", () => {
    const j = (pkg: string, cls: string, imports: string[] = []) => [`src/main/java/${pkg.replace(/\./g, "/")}/${cls}.java`, `package ${pkg};\n${imports.map((i) => `import ${i};`).join("\n")}\nclass ${cls} {}`];
    const m = map(Object.fromEntries([
      j("io.app.api", "UsersApi", ["io.app.core.user.User", "io.app.application.UserQuery", "java.util.List"]),
      j("io.app.core.user", "User"),
      j("io.app.application", "UserQuery", ["io.app.core.user.*"]),
    ]));
    expect(edges(m)).toEqual(["io.app.api->io.app.application:1", "io.app.api->io.app.core:1", "io.app.application->io.app.core:1"]);
    expect(m.nodes.find((n) => n.id === "io.app.api")?.kind).toBe("server");
  });

  test("links Rails files by the classes they name", () => {
    const m = map({
      "app/controllers/users_controller.rb": "class UsersController < ApplicationController\n  def show\n    @user = User.find(params[:id]) # Account is only a comment\n  end\nend",
      "app/models/user.rb": "class User < ApplicationRecord\n  has_many :posts\nend",
      "app/models/account.rb": "class Account < ApplicationRecord\nend",
      "app/controllers/application_controller.rb": "class ApplicationController < ActionController::Base\nend",
    });
    expect(edges(m)).toEqual(["app/controllers->app/models:1"]);
  });

  test("follows PHP use statements through composer's PSR-4 map", () => {
    const m = map({
      "composer.json": JSON.stringify({ autoload: { "psr-4": { "App\\": "app/" } } }),
      "app/Http/Controllers/PostController.php": "<?php\nnamespace App\\Http\\Controllers;\nuse App\\Models\\Post;\nuse Illuminate\\Http\\Request;\nclass PostController {}",
      "app/Models/Post.php": "<?php\nnamespace App\\Models;\nclass Post {}",
      "app/Models/User.php": "<?php\nnamespace App\\Models;\nclass User {}",
    });
    expect(edges(m)).toEqual(["app/Http->app/Models:1"]);
  });

  test("follows C# usings of the project's own namespaces", () => {
    const m = map({
      "src/Api/Controllers/UsersController.cs": "using System;\nusing Shop.Domain;\nnamespace Shop.Api.Controllers;\nclass UsersController {}",
      "src/Domain/User.cs": "namespace Shop.Domain\n{\n  class User {}\n}",
      "src/Domain/Order.cs": "namespace Shop.Domain;\nclass Order {}",
    });
    expect(edges(m)).toEqual(["src/Api->src/Domain:1"]);
  });

  test("maps monorepo packages, including ones whose package.json wasn't read", () => {
    const m = map({
      "packages/core/package.json": JSON.stringify({ name: "@acme/core" }),
      "packages/core/src/index.ts": "export const a = 1;",
      "packages/admin/src/app.tsx": 'import { a } from "@acme/core";\nimport { b } from "@acme/utils/strings";\nimport React from "react";',
      "packages/utils/src/strings.ts": "export const b = 2;",
    }, ["packages/admin/package.json", "packages/utils/package.json"]);
    expect(edges(m)).toEqual(["packages/admin->packages/core:1", "packages/admin->packages/utils:1"]);
  });

  test("resolves TypeScript's .js import of a .ts file", () => {
    const m = map({
      "src/cli/main.ts": 'import { run } from "../core/run.js";',
      "src/core/run.ts": "export function run() {}",
      "src/core/other.ts": "export {}",
    });
    expect(edges(m)).toEqual(["src/cli->src/core:1"]);
  });

  test("C++: headers beside the file, under include/ and copied in; system headers and ties left out", () => {
    const m = map({
      "src/crypto/aead.cpp": '#include "aegis/aead.hpp"\n#include <aegis/common.hpp>\n#include <string.h>\n#include <openssl/evp.h>\n#include "backend.hpp"',
      "src/crypto/backend.hpp": "#pragma once\n#  include \"../../third_party/mldsa/mldsa.h\"",
      "src/session/session.cpp": '#include "aegis/aead.hpp"\n#include "params.h"',
      "src/policy/suite.cpp": '#include "crypto/backend.hpp"',
      "include/aegis/aead.hpp": '#include "aegis/common.hpp"',
      "include/aegis/common.hpp": "",
    }, ["third_party/mldsa/mldsa.h", "src/compat/string.h", "src/compat/evp.h", "src/a/params.h", "src/b/params.h"]);
    expect(edges(m)).toEqual(["src/crypto->include:2", "src/crypto->third_party:1", "src/policy->src/crypto:1", "src/session->src/crypto:1"]);
    expect(m.nodes.find((n) => n.id === "include")!.role).toBe("Public headers");
  });

  test("C++: a header in include/ counts as the folder that holds its code; shared types stay in include/", () => {
    const m = map({
      "include/x/session.hpp": '#include "frame.hpp"\n#include "common.hpp"',
      "include/x/frame.hpp": "",
      "include/x/common.hpp": "",
      "include/x/odd.hpp": "",
      "include/x/twice.hpp": "",
      "src/session/session.cpp": '#include "x/session.hpp"\n#include "x/odd.hpp"\n#include "x/twice.hpp"',
      "src/net/frame.cpp": '#include "x/frame.hpp"',
      "src/other/odd.cpp": "// same name, but doesn't include the header",
    }, ["src/a/twice.cpp", "src/b/twice.cpp"]);
    expect(edges(m)).toEqual(["src/session->include:3", "src/session->src/net:1"]);
  });

  test("C: <oqs/rand.h> is the project's own rand.h when it has an oqs.h", () => {
    const m = map({
      "src/kem/kem.c": "#include <oqs/rand.h>\n#include <other/rand.h>",
      "src/sig/sig.c": "#include <oqs/oqs.h>",
      "src/oqs.h": "",
      "src/common/rand.h": "",
    }, ["src/kem/x/y/rand.h"]);
    expect(edges(m)).toEqual(["src/kem->src/common:1", "src/sig->src:1"]);
  });

  test("Rust: crate, super and nested use; parser.rs is the top of parser/; inline tests left out", () => {
    const m = map({
      "Cargo.toml": '[package]\nname = "demo"',
      "src/main.rs": "mod parser;\nuse crate::{parser::{self, lexer::Token as T}, store::Db};\nuse std::fmt;",
      "src/parser.rs": "use crate::store::Db;",
      "src/parser/lexer.rs": "use super::super::store::Db;\n// use crate::net::X;",
      "src/store/mod.rs": "use self::disk::Disk;\n#[cfg(test)]\nmod tests {\n  use crate::parser::lexer;\n}",
      "src/store/disk.rs": "",
      "src/net/mod.rs": "pub(crate) use crate::store::Db;",
    });
    expect(edges(m)).toEqual(["src->src/parser:2", "src->src/store:1", "src/net->src/store:1", "src/parser->src/store:2"]);
  });

  test("Rust workspace: one module per crate, also when a crate's Cargo.toml wasn't read", () => {
    const m = map({
      "Cargo.toml": "[workspace]",
      "crates/core/Cargo.toml": '[package]\ncategories = ["a", "b"]\nname = "app-core"',
      "crates/core/src/lib.rs": "pub mod kem;",
      "crates/core/src/kem.rs": "",
      "crates/cli/src/main.rs": "use app_core::kem::Kem;\nuse my_net::Client;\nuse serde::Serialize;",
      "crates/my-net/src/lib.rs": "use app_core::Error;",
    }, ["crates/cli/Cargo.toml", "crates/my-net/Cargo.toml"]);
    expect(edges(m)).toEqual(["crates/cli->crates/core:1", "crates/cli->crates/my-net:1", "crates/my-net->crates/core:1"]);
  });
});
