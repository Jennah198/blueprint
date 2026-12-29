import { parse as parseToml } from "smol-toml";
import { parse as parseYaml } from "yaml";
import { normaliseDep } from "./catalog";

export type Ecosystem = "npm" | "py" | "go" | "rust" | "ruby" | "php" | "dart" | "java" | "dotnet" | "elixir";

export type Manifest = {
  path: string;
  ecosystem: Ecosystem;
  name?: string;
  deps: string[];
  devDeps: string[];
  scripts: Record<string, string>;
};

const asObj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const keys = (v: unknown) => Object.keys(asObj(v)).map(normaliseDep);

function pyReq(line: string): string | null {
  const l = line.split("#")[0].trim();
  if (!l || l.startsWith("-") || l.startsWith("git+") || l.includes("://")) return null;
  const m = l.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)(\[[^\]]*\])?/);
  return m ? normaliseDep(m[1]) : null;
}

export function parseManifest(path: string, text: string): Manifest | null {
  const name = path.split("/").pop()!.toLowerCase();
  try {
    if (name === "package.json") {
      const j = asObj(JSON.parse(text));
      const scripts: Record<string, string> = {};
      for (const [k, v] of Object.entries(asObj(j.scripts))) if (typeof v === "string") scripts[k] = v.slice(0, 200);
      return {
        path, ecosystem: "npm", name: typeof j.name === "string" ? j.name : undefined,
        deps: [...keys(j.dependencies), ...keys(j.peerDependencies)], devDeps: keys(j.devDependencies), scripts,
      };
    }
    if (/^requirements[\w-]*\.txt$/.test(name)) {
      const deps = text.split(/\r?\n/).map(pyReq).filter((d): d is string => !!d);
      const dev = /dev|test/.test(name);
      return { path, ecosystem: "py", deps: dev ? [] : deps, devDeps: dev ? deps : [], scripts: {} };
    }
    if (name === "pyproject.toml") {
      const t = asObj(parseToml(text));
      const project = asObj(t.project);
      const poetry = asObj(asObj(t.tool).poetry);
      const deps = [
        ...(Array.isArray(project.dependencies) ? project.dependencies : []).map((d) => pyReq(String(d))),
        ...keys(poetry.dependencies),
      ].filter((d): d is string => !!d && d !== "python");
      const optional = Object.values(asObj(project["optional-dependencies"])).flat().map((d) => pyReq(String(d)));
      const groups = Object.values(asObj(poetry.group)).flatMap((g) => keys(asObj(g).dependencies));
      // [dependency-groups] (PEP 735): an application that isn't a package may keep even its runtime packages there
      const pep735 = Object.entries(asObj(t["dependency-groups"])).flatMap(([g, list]) => (Array.isArray(list) ? list : [])
        .filter((d): d is string => typeof d === "string").map((d) => ({ dev: /dev|test|lint|doc|typ|ci/i.test(g), dep: pyReq(d) })));
      deps.push(...pep735.filter((x) => !x.dev && x.dep).map((x) => x.dep!));
      groups.push(...pep735.filter((x) => x.dev && x.dep).map((x) => x.dep!));
      const scripts: Record<string, string> = {};
      for (const [k, v] of Object.entries(asObj(project.scripts))) scripts[k] = String(v).slice(0, 200);
      return {
        path, ecosystem: "py", name: typeof project.name === "string" ? project.name : undefined, deps,
        devDeps: [...optional, ...groups].filter((d): d is string => !!d), scripts,
      };
    }
    if (name === "pipfile") {
      const t = asObj(parseToml(text));
      return { path, ecosystem: "py", deps: keys(t.packages), devDeps: keys(t["dev-packages"]), scripts: {} };
    }
    if (name === "setup.py") {
      const block = text.match(/install_requires\s*=\s*\[([\s\S]*?)\]/);
      const deps = block ? [...block[1].matchAll(/["']([^"']+)["']/g)].map((m) => pyReq(m[1])).filter((d): d is string => !!d) : [];
      return { path, ecosystem: "py", deps, devDeps: [], scripts: {} };
    }
    if (name === "go.mod") {
      const deps = [...text.matchAll(/^\s*(?:require\s+)?([a-z0-9.-]+\.[a-z]{2,}\/[^\s]+)\s+v[\d.]+/gim)].map((m) => m[1].toLowerCase());
      const mod = text.match(/^module\s+(\S+)/m);
      return { path, ecosystem: "go", name: mod?.[1], deps, devDeps: [], scripts: {} };
    }
    if (name === "cargo.toml") {
      const t = asObj(parseToml(text));
      return { path, ecosystem: "rust", name: asObj(t.package).name as string | undefined, deps: keys(t.dependencies), devDeps: keys(t["dev-dependencies"]), scripts: {} };
    }
    if (name === "mix.exs") {
      // {:phoenix, "~> 1.7"} and {:credo, "~> 1.7", only: [:dev, :test]}
      const deps: string[] = [], devDeps: string[] = [];
      for (const m of text.replace(/^\s*#.*$/gm, "").matchAll(/\{\s*:(\w+)\s*,([^{}]*)\}/g)) {
        if (!/["']|\b(git|github|path|in_umbrella|only):/.test(m[2])) continue; // some other tuple, not a dependency
        const only = m[2].match(/only:\s*(\[[^\]]*\]|:\w+)/)?.[1];
        (only && !/:prod\b/.test(only) ? devDeps : deps).push(normaliseDep(m[1]));
      }
      return { path, ecosystem: "elixir", name: text.match(/\bapp:\s*:(\w+)/)?.[1], deps, devDeps, scripts: {} };
    }
    if (name === "gemfile") {
      const deps = [...text.matchAll(/^\s*gem\s+["']([^"']+)["']/gm)].map((m) => m[1].toLowerCase());
      return { path, ecosystem: "ruby", deps, devDeps: [], scripts: {} };
    }
    if (name === "composer.json") {
      const j = asObj(JSON.parse(text));
      return { path, ecosystem: "php", deps: Object.keys(asObj(j.require)).map((d) => d.toLowerCase()), devDeps: Object.keys(asObj(j["require-dev"])).map((d) => d.toLowerCase()), scripts: {} };
    }
    if (name === "pubspec.yaml") {
      const y = asObj(parseYaml(text));
      return { path, ecosystem: "dart", name: typeof y.name === "string" ? y.name : undefined, deps: keys(y.dependencies), devDeps: keys(y.dev_dependencies), scripts: {} };
    }
    if (name === "pom.xml" || /^build\.gradle(\.kts)?$/.test(name)) {
      const deps = [...text.matchAll(/(spring-boot[\w-]*|spring-security[\w-]*|hibernate[\w-]*|junit[\w-]*|postgresql|mysql-connector[\w-]*|sqlite-jdbc|mybatis[\w-]*|jjwt[\w-]*|java-jwt|flyway[\w-]*|liquibase[\w-]*|h2database|mongodb[\w-]*|graphql[\w-]*|lombok)/gi)].map((m) => {
        const d = m[1].toLowerCase();
        if (d.startsWith("spring-boot-starter-security") || d.startsWith("spring-security")) return "spring-security";
        if (d.startsWith("spring-boot-starter-data-jpa") || d.startsWith("hibernate")) return "jpa";
        if (d.startsWith("spring-boot")) return "spring-boot";
        if (d.startsWith("mybatis")) return "mybatis";
        if (d.startsWith("jjwt") || d === "java-jwt") return "jjwt";
        if (d.startsWith("flyway") || d.startsWith("liquibase")) return "flyway";
        if (d.startsWith("mysql-connector")) return "mysql-connector";
        if (d.startsWith("graphql")) return "graphql-java";
        if (d.startsWith("mongodb")) return "mongodb-driver";
        return d;
      });
      // spring-boot-starter-data-jpa also counts as Spring Boot
      if (deps.includes("jpa") && /spring-boot/i.test(text)) deps.push("spring-boot");
      return { path, ecosystem: "java", deps: [...new Set(deps)], devDeps: [], scripts: {} };
    }
    if (name.endsWith(".csproj")) {
      // <Project Sdk="Microsoft.NET.Sdk.Web"> is an ASP.NET Core app; packages are PackageReference items
      const deps = [...text.matchAll(/<PackageReference\s+Include="([^"]+)"/g)].map((m) => m[1].toLowerCase());
      if (/Sdk="Microsoft\.NET\.Sdk\.Web"/.test(text)) deps.push("aspnetcore");
      const test = deps.some((d) => /^(xunit|nunit|mstest|microsoft\.net\.test\.sdk)/.test(d));
      return { path, ecosystem: "dotnet", deps: test ? [] : [...new Set(deps)], devDeps: test ? deps : [], scripts: {} };
    }
  } catch {
    return null; // a malformed manifest is reported as "not understood", never crashes the analysis
  }
  return null;
}

export type ComposeService = { name: string; image?: string; build?: boolean; ports: string[]; dependsOn: string[] };

export function parseCompose(text: string): ComposeService[] {
  try {
    const y = asObj(parseYaml(text));
    return Object.entries(asObj(y.services)).slice(0, 30).map(([name, raw]) => {
      const s = asObj(raw);
      const dep = s.depends_on;
      return {
        name,
        image: typeof s.image === "string" ? s.image : undefined,
        build: s.build !== undefined,
        ports: (Array.isArray(s.ports) ? s.ports : []).map(String).slice(0, 5),
        dependsOn: Array.isArray(dep) ? dep.map(String) : Object.keys(asObj(dep)),
      };
    });
  } catch {
    return [];
  }
}
