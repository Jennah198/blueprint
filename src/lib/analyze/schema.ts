/**
 * Reads the data model straight from schema files, so the database diagram is exact rather than
 * guessed. Supports Prisma, SQL `CREATE TABLE`, Django models, SQLAlchemy / SQLModel, Mongoose, Rails
 * (db/schema.rb and migrations), Laravel migrations, JPA entities (Spring) and Entity Framework (.NET).
 */

export type Field = { name: string; type: string; pk?: boolean; fk?: string; nullable?: boolean; unique?: boolean };
export type Entity = { name: string; fields: Field[]; source: string; table?: string };
export type Relation = { from: string; to: string; label: string; cardinality: "one-to-one" | "one-to-many" | "many-to-many" | "many-to-one" };
export type DataModel = { entities: Entity[]; relations: Relation[]; sources: string[] };

const MAX_ENTITIES = 400; // Mastodon has ~150 tables, cal.com ~100 models; the diagram draws the most connected ones

function prisma(file: string, text: string, model: DataModel) {
  const names = new Set([...text.matchAll(/^model\s+(\w+)\s*\{/gm)].map((m) => m[1]));
  for (const m of text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const fields: Field[] = [];
    for (const line of m[2].split("\n")) {
      const f = line.trim().match(/^(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/);
      if (!f || f[1].startsWith("@@")) continue;
      const [, name, type, list, opt, rest] = f;
      if (names.has(type)) {
        // relation field: the side with @relation(fields: ...) holds the foreign key
        if (/@relation\([^)]*fields:/.test(rest)) model.relations.push({ from: m[1], to: type, label: name, cardinality: "many-to-one" });
        else if (list) model.relations.push({ from: m[1], to: type, label: name, cardinality: "one-to-many" });
        continue;
      }
      fields.push({ name, type: type + (list ? "[]" : ""), pk: /@id\b/.test(rest), nullable: !!opt, unique: /@unique\b/.test(rest) });
    }
    model.entities.push({ name: m[1], fields, source: file });
  }
  // foreign key columns: fields named in @relation(fields: [x])
  for (const m of text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    for (const r of m[2].matchAll(/(\w+)\s+(\w+)\??\s+@relation\([^)]*fields:\s*\[([^\]]+)\]/g)) {
      const ent = model.entities.find((e) => e.name === m[1]);
      for (const col of r[3].split(",").map((c) => c.trim())) {
        const field = ent?.fields.find((f) => f.name === col);
        if (field) field.fk = r[2];
      }
    }
  }
}

/** The comma-separated parts of a bracketed list starting just after its "(", ignoring commas in nested brackets and quotes. */
function topLevelParts(text: string, start: number): string[] {
  const parts: string[] = [];
  let depth = 0, quote = "", from = start;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) quote = ""; continue; }
    if (c === "'" || c === '"' || c === "`") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") { if (depth-- === 0) { parts.push(text.slice(from, i)); return parts.map((p) => p.trim()); } }
    else if (c === "," && depth === 0) { parts.push(text.slice(from, i)); from = i + 1; }
  }
  return []; // never closed: not a table definition we can trust
}

function sql(file: string, text: string, model: DataModel) {
  const clean = text.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of clean.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?[`"[]?(?:\w+[`"\]]?\.)?[`"[]?(\w+)[`"\]]?\s*\(/gi)) {
    const table = m[1];
    if (model.entities.some((e) => e.name.toLowerCase() === table.toLowerCase())) continue;
    const fields: Field[] = [];
    const body = topLevelParts(clean, m.index + m[0].length);
    for (const col of body) {
      const pkLine = col.match(/^primary\s+key\s*\(([^)]+)\)/i);
      if (pkLine) {
        for (const c of pkLine[1].split(",")) { const f = fields.find((x) => x.name === c.trim().replace(/[`"]/g, "")); if (f) f.pk = true; }
        continue;
      }
      const fkLine = col.match(/^(?:constraint\s+\w+\s+)?foreign\s+key\s*\(([^)]+)\)\s*references\s+[`"]?(\w+)[`"]?/i);
      if (fkLine) {
        const f = fields.find((x) => x.name === fkLine[1].trim().replace(/[`"]/g, ""));
        if (f) f.fk = fkLine[2];
        model.relations.push({ from: table, to: fkLine[2], label: fkLine[1].trim().replace(/[`"]/g, ""), cardinality: "many-to-one" });
        continue;
      }
      if (/^(constraint|unique|index|key|check)\b/i.test(col)) continue;
      const c = col.match(/^[`"]?(\w+)[`"]?\s+([\w]+(?:\s*\((?:[^()]|\([^()]*\))*\))?)(.*)$/s);
      if (!c) continue;
      const ref = c[3].match(/references\s+[`"]?(\w+)[`"]?/i);
      fields.push({ name: c[1], type: c[2].toLowerCase(), pk: /primary\s+key/i.test(c[3]), nullable: !/not\s+null|primary\s+key/i.test(c[3]), unique: /\bunique\b/i.test(c[3]), fk: ref?.[1] });
      if (ref) model.relations.push({ from: table, to: ref[1], label: c[1], cardinality: "many-to-one" });
    }
    if (fields.length) model.entities.push({ name: table, fields, source: file });
  }
}

function django(file: string, text: string, model: DataModel) {
  for (const m of text.matchAll(/^class\s+(\w+)\(([^)]*\b\w*Model\b[^)]*|[^)]*Abstract(?:Base)?User[^)]*)\):\n((?:[ \t]+.*\n|\s*\n)*)/gm)) {
    const name = m[1];
    // custom user models extend Django's AbstractUser / AbstractBaseUser instead of models.Model
    if (!/models\.|Model|Abstract(Base)?User/.test(m[2]) || /Meta|Admin|Serializer|Form/.test(name)) continue;
    if (/^[ \t]+abstract\s*=\s*True/m.test(m[3])) continue; // a base class other models share, not a table
    const fields: Field[] = [{ name: "id", type: "AutoField", pk: true }];
    for (const f of m[3].matchAll(/^[ \t]+(\w+)\s*=\s*models\.(\w+)\(((?:[^()]|\([^()]*\))*)/gm)) {
      const [, fname, ftype, args] = f;
      const target = args.match(/^\s*["']?([\w.]+)["']?/)?.[1]?.split(".").pop()?.replace(/^AUTH_USER_MODEL$/, "User");
      if (/ForeignKey|OneToOneField/.test(ftype) && target) {
        fields.push({ name: fname, type: ftype, fk: target === "self" ? name : target, nullable: /null\s*=\s*True/.test(args) });
        model.relations.push({ from: name, to: target === "self" ? name : target, label: fname, cardinality: ftype === "OneToOneField" ? "one-to-one" : "many-to-one" });
      } else if (ftype === "ManyToManyField" && target) {
        model.relations.push({ from: name, to: target === "self" ? name : target, label: fname, cardinality: "many-to-many" });
      } else {
        fields.push({ name: fname, type: ftype, nullable: /null\s*=\s*True/.test(args), unique: /unique\s*=\s*True/.test(args), pk: /primary_key\s*=\s*True/.test(args) });
      }
    }
    if (fields.some((f) => f.pk && f.name !== "id")) fields.shift();
    model.entities.push({ name, fields, source: file });
  }
}

/** Tables written as a plain object, as in Ghost: { posts: { id: { type: "string", primary: true }, ... }, ... } */
function objectTables(file: string, text: string, model: DataModel) {
  const at = text.search(/^(?:(?:export\s+)?(?:const|let|var)\s+\w+[^=\n]*|module\.exports\s*|export\s+default\s*)=?\s*\{\s*$/m);
  const obj = at >= 0 ? matchBlock(text, text.indexOf("{", at), 1_000_000) : null;
  if (!obj) return;
  const entries = (o: string) => {
    const out: [string, string][] = [];
    const re = /(?:^|[{,])\s*(?:\/\/[^\n]*\n\s*)*["']?(@@\w+@@|\w+)["']?\s*:\s*(?=\{)/g;
    re.lastIndex = 0;
    for (let m = re.exec(o); m; m = re.exec(o)) {
      const v = matchBlock(o, re.lastIndex, 1_000_000);
      if (!v) break;
      out.push([m[1], v]);
      re.lastIndex += v.length; // skip what's inside this entry
    }
    return out;
  };
  const tables = entries(obj).map(([name, body]) => ({ name, cols: entries(body).filter(([n, c]) => !n.startsWith("@@") && /\btype:\s*["']\w+["']/.test(c)) })).filter((t) => t.cols.length);
  if (tables.length < 2) return;
  for (const { name, cols } of tables) {
    model.entities.push({ name, source: file, fields: cols.map(([n, c]) => {
      const ref = c.match(/references:\s*["'](\w+)\./)?.[1];
      if (ref) model.relations.push({ from: name, to: ref, label: n, cardinality: "many-to-one" });
      return { name: n, type: c.match(/\btype:\s*["'](\w+)["']/)![1], pk: /primary:\s*true/.test(c), nullable: /nullable:\s*true/.test(c), unique: /unique:\s*true/.test(c), fk: ref };
    }) });
  }
}

/** Ecto (Elixir): schema "users" do field :email, :string; belongs_to :team, App.Team end */
function ecto(file: string, text: string, model: DataModel) {
  for (const m of text.matchAll(/^([ \t]*)schema\s+"(\w+)"\s+do\n([\s\S]*?)^\1end\b/gm)) {
    const mod = [...text.slice(0, m.index).matchAll(/defmodule\s+([\w.]+)\s+do/g)].pop()?.[1];
    const name = mod?.split(".").pop() ?? m[2];
    const fields: Field[] = [];
    if (!/@primary_key\s+false/.test(text.slice(0, m.index))) fields.push({ name: "id", type: "id", pk: true });
    for (const f of m[3].matchAll(/^\s*(field|belongs_to|has_one|has_many|many_to_many)[ (]+:(\w+\??)(?:\s*,\s*([\w.:]+))?([^\n]*)/gm)) {
      const [, kind, fname, type = "string", rest] = f;
      if (kind === "field") { if (!/virtual:\s*true/.test(rest)) fields.push({ name: fname, type: type.replace(/^:/, ""), pk: /primary_key:\s*true/.test(rest) }); continue; }
      const target = type.split(".").pop()!;
      if (!/^[A-Z]/.test(target)) continue; // has_many :x, through: [...]
      if (kind === "belongs_to") fields.push({ name: `${fname}_id`, type: "id", fk: target });
      model.relations.push({ from: name, to: target, label: fname, cardinality: kind === "belongs_to" ? "many-to-one" : kind === "has_one" ? "one-to-one" : kind === "has_many" ? "one-to-many" : "many-to-many" });
    }
    model.entities.push({ name, fields, source: file, table: m[2] });
  }
}

/** Splits a class body into statements: a line plus any more-indented continuation lines. */
function statements(body: string): string[] {
  const lines = body.split("\n");
  const indent = lines.find((l) => l.trim())?.match(/^[ \t]*/)?.[0].length ?? 4;
  const out: string[] = [];
  for (const l of lines) {
    if (!l.trim() || l.trim().startsWith("#")) continue;
    const ind = l.match(/^[ \t]*/)![0].length;
    if (ind > indent || /^\s*[)\]]/.test(l)) { if (out.length) out[out.length - 1] += " " + l.trim(); }
    else out.push(l.trim());
  }
  return out;
}

function sqlalchemy(file: string, text: string, model: DataModel) {
  const sqlModelBases = new Map<string, Field[]>();
  for (const m of text.matchAll(/^class\s+(\w+)\(([^)]*)\):\n((?:[ \t]+.*\n|\s*\n)*)/gm)) {
    const [, name, bases, body] = m;
    const isTable = /table\s*=\s*True/.test(bases);
    const sqlModelish = /SQLModel/.test(bases) || bases.split(",").some((b) => sqlModelBases.has(b.trim()));
    const classic = /__tablename__|Column\(|mapped_column\(/.test(body);
    if (!classic && !sqlModelish) continue;
    const fields: Field[] = [];
    for (const st of statements(body)) {
      const f = st.match(/^(\w+)\s*(?::\s*([^=]+?))?\s*(?:=\s*(.*))?$/);
      if (!f) continue;
      const [, fname, annot, value = ""] = f;
      if (fname.startsWith("_") || /^(class|def|return|pass|model_config)$/.test(fname) || /Relationship\(|relationship\(/.test(value)) continue;
      const call = value.match(/^(?:db\.|sa\.)?(Column|mapped_column|Field)\((.*)\)?$/);
      if (classic && !call) continue; // plain SQLAlchemy: only Column/mapped_column lines are columns
      if (!classic && !annot) continue; // SQLModel: columns are annotated
      const args = call?.[2] ?? "";
      const typeMatch = args.match(/^\s*(?:db\.|sa\.)?([A-Z]\w*)/);
      const fk = args.match(/ForeignKey\(\s*["'](\w+)\.\w+["']/)?.[1] ?? args.match(/foreign_key\s*=\s*["'](\w+)\.\w+["']/)?.[1];
      const cleanAnnot = annot?.replace(/^Mapped\[(.*)\]$/, "$1").replace(/\s*\|\s*None$/, "").replace(/^Optional\[(.*)\]$/, "$1").trim();
      const type = cleanAnnot || (typeMatch && typeMatch[1] !== "ForeignKey" ? typeMatch[1] : "column");
      fields.push({ name: fname, type: type.slice(0, 40), pk: /primary_key\s*=\s*True/.test(args), fk,
        nullable: /nullable\s*=\s*True|Optional\[|\|\s*None/.test(args + (annot || "")), unique: /unique\s*=\s*True/.test(args) });
    }
    if (sqlModelish && !isTable && !classic) { sqlModelBases.set(name, fields); continue; }
    const inherited = bases.split(",").flatMap((b) => sqlModelBases.get(b.trim()) ?? []);
    const all = [...inherited.filter((f) => !fields.some((x) => x.name === f.name)), ...fields];
    all.sort((a, b) => Number(!!b.pk) - Number(!!a.pk));
    const table = body.match(/__tablename__\s*=\s*["'](\w+)["']/)?.[1] ?? (isTable ? name.toLowerCase() : undefined);
    for (const f of all) if (f.fk) model.relations.push({ from: name, to: f.fk, label: f.name, cardinality: "many-to-one" });
    model.entities.push({ name, fields: all, source: file, table });
  }
}

/** Returns the text of the bracketed block starting at text[start] (which must be { or [), skipping strings and comments. */
export function matchBlock(text: string, start: number, limit = 100_000): string | null {
  const open = text[start], close = open === "{" ? "}" : open === "[" ? "]" : open === "(" ? ")" : "";
  if (!close) return null;
  let depth = 0;
  for (let i = start; i < text.length && i < start + limit; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2); if (i < 0) return null; i++;
    } else if (c === "{" || c === "[" || c === "(") depth++;
    else if (c === "}" || c === "]" || c === ")") { depth--; if (depth === 0) return text.slice(start, i + 1); }
  }
  return null;
}

/** Top-level `key: value` pairs of an object literal's text. Values may hold calls, objects and strings with commas. */
export function topLevelEntries(obj: string): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = [];
  const body = obj.slice(1, -1);
  let i = 0;
  while (i < body.length && out.length < 80) {
    const m = /^(?:[\s,]|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*["']?([A-Za-z_$][\w$]*)["']?\s*:\s*/.exec(body.slice(i));
    if (!m) break;
    i += m[0].length;
    // the value runs to the next comma that isn't inside brackets or a string
    let j = i, depth = 0;
    for (; j < body.length; j++) {
      const c = body[j];
      if (c === '"' || c === "'" || c === "`") { for (j++; j < body.length && body[j] !== c; j++) if (body[j] === "\\") j++; continue; }
      if (c === "/" && body[j + 1] === "/") { while (j < body.length && body[j] !== "\n") j++; if (depth === 0) break; continue; }
      if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) { if (depth === 0) break; depth--; }
      else if (c === "," && depth === 0) break;
    }
    out.push({ key: m[1], value: body.slice(i, j).trim() });
    i = Math.max(j, i + 1);
  }
  return out;
}

function mongoose(file: string, text: string, model: DataModel) {
  for (const m of text.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*(?:new\s+)?(?:mongoose\.)?Schema\(\s*/g)) {
    const schemaVar = m[1];
    const obj = matchBlock(text, m.index! + m[0].length);
    if (!obj || !obj.startsWith("{")) continue;
    const modelName = text.match(new RegExp(`model\\s*(?:<[^>]*>)?\\(\\s*["'\`](\\w+)["'\`]\\s*,\\s*${schemaVar}\\b`))?.[1] ?? schemaVar.replace(/Schema$/i, "");
    const fields: Field[] = [{ name: "_id", type: "ObjectId", pk: true }];
    for (const { key, value } of topLevelEntries(obj)) {
      const isArray = value.startsWith("[");
      const ref = value.match(/ref\s*:\s*["'`](\w+)["'`]/)?.[1];
      const inner = value.startsWith("[") ? value.slice(1).trim() : value;
      const own = inner.startsWith("{") ? topLevelEntries(matchBlock(inner, 0) ?? "{}").find((e) => e.key === "type")?.value : undefined;
      let type = inner.startsWith("{")
        ? (own?.match(/^\[?\s*([\w.]+)/)?.[1] ?? "Object")
        : (inner.match(/^([A-Z][\w.]*)/)?.[1] ?? "Mixed");
      type = type.replace(/^(mongoose\.)?Schema\.Types\./, "").replace(/^Types\./, "");
      fields.push({ name: key, type: isArray ? `${type}[]` : type, fk: ref, unique: /unique\s*:\s*true/.test(value) });
      if (ref) model.relations.push({ from: modelName, to: ref, label: key, cardinality: isArray ? "many-to-many" : "many-to-one" });
    }
    model.entities.push({ name: modelName, fields, source: file });
  }
}

const plural = (w: string) => (/(s|x|ch|sh)$/.test(w) ? `${w}es` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`);

/** Rails: create_table "articles" do |t| ... end, in db/schema.rb or a migration. */
function rails(file: string, text: string, model: DataModel) {
  for (const m of text.matchAll(/create_table\s*\(?\s*[:"'](\w+)["']?([^\n]*)\bdo\s*\|(\w+)\|([\s\S]*?)^\s*end\b/gm)) {
    const [, table, opts, t, body] = m;
    const fields: Field[] = /id:\s*false/.test(opts) ? [] : [{ name: "id", type: "bigint", pk: true }];
    for (const f of body.matchAll(new RegExp(`^\\s*${t}\\.(\\w+)\\s+[:"'](\\w+)["']?([^\\n]*)`, "gm"))) {
      const [, type, name, rest] = f;
      if (type === "timestamps" || type === "index") continue;
      if (type === "references" || type === "belongs_to") {
        const to = rest.match(/to_table:\s*[:"'](\w+)/)?.[1] ?? plural(name);
        fields.push({ name: `${name}_id`, type: "bigint", fk: to, nullable: !/null:\s*false/.test(rest) });
        model.relations.push({ from: table, to, label: `${name}_id`, cardinality: "many-to-one" });
        continue;
      }
      fields.push({ name, type, nullable: !/null:\s*false/.test(rest), unique: /unique:\s*true/.test(rest) });
    }
    if (/\bt\.timestamps\b/.test(body) || new RegExp(`\\b${t}\\.timestamps\\b`).test(body)) fields.push({ name: "created_at", type: "datetime" }, { name: "updated_at", type: "datetime" });
    model.entities.push({ name: table, fields, source: file, table });
  }
  for (const fk of text.matchAll(/add_foreign_key\s+[:"'](\w+)["']?\s*,\s*[:"'](\w+)["']?(?:[^\n]*column:\s*[:"'](\w+))?/g)) {
    const [, from, to, column] = fk;
    const col = column ?? `${to.replace(/ies$/, "y").replace(/s$/, "")}_id`;
    const f = model.entities.find((e) => e.name === from)?.fields.find((x) => x.name === col);
    if (f) f.fk = to;
    model.relations.push({ from, to, label: col, cardinality: "many-to-one" });
  }
}

/** Laravel: Schema::create('articles', function (Blueprint $table) { $table->string('title'); ... }). */
function laravel(file: string, text: string, model: DataModel) {
  for (const m of text.matchAll(/Schema::create\(\s*['"](\w+)['"]\s*,\s*(?:static\s+)?function\s*\(\s*Blueprint\s+\$(\w+)\s*\)\s*(?::\s*\w+\s*)?/g)) {
    const [, table, t] = m;
    const body = matchBlock(text, text.indexOf("{", m.index! + m[0].length - 1)) ?? "";
    const fields: Field[] = [];
    for (const c of body.matchAll(new RegExp(`\\$${t}->(\\w+)\\(\\s*(?:['"](\\w+)['"])?[^;]*;`, "g"))) {
      const [stmt, type, name] = c;
      if (/^(increments|bigIncrements|id|uuid|ulid)$/.test(type) && (name || type === "id")) { fields.push({ name: name ?? "id", type, pk: true }); continue; }
      if (type === "timestamps" || type === "timestampsTz") { fields.push({ name: "created_at", type: "timestamp" }, { name: "updated_at", type: "timestamp" }); continue; }
      if (type === "softDeletes") { fields.push({ name: "deleted_at", type: "timestamp", nullable: true }); continue; }
      if (type === "rememberToken") { fields.push({ name: "remember_token", type: "string", nullable: true }); continue; }
      if (type === "foreign" && name) {
        const to = stmt.match(/->on\(\s*['"](\w+)['"]/)?.[1];
        const f = fields.find((x) => x.name === name);
        if (to) { if (f) f.fk = to; model.relations.push({ from: table, to, label: name, cardinality: "many-to-one" }); }
        continue;
      }
      if (!name || /^(primary|unique|index|dropColumn|engine|charset)$/.test(type)) continue;
      const constrained = stmt.match(/->constrained\(\s*(?:['"](\w+)['"])?/);
      const to = constrained ? constrained[1] ?? plural(name.replace(/_id$/, "")) : undefined;
      fields.push({ name, type: type === "foreignId" ? "bigint" : type, nullable: /->nullable\(/.test(stmt), unique: /->unique\(/.test(stmt), fk: to });
      if (to) model.relations.push({ from: table, to, label: name, cardinality: "many-to-one" });
    }
    model.entities.push({ name: table, fields, source: file, table });
  }
}

/** JPA (Spring, Jakarta/Javax persistence): @Entity classes and their fields. */
function jpa(file: string, text: string, model: DataModel) {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const m = code.match(/@Entity\b[\s\S]*?\bclass\s+(\w+)/);
  if (!m) return;
  const name = m[1];
  const table = code.match(/@Table\s*\(\s*(?:name\s*=\s*)?"(\w+)"/)?.[1];
  const bodyStart = code.indexOf("{", m.index! + m[0].length);
  const body = matchBlock(code, bodyStart) ?? "";
  const fields: Field[] = [];
  for (const f of body.matchAll(/((?:@\w+(?:\([^)]*\))?\s*)*)(?:private|protected|public)\s+(?!static\b)(?:final\s+)?([\w.]+(?:<[^>]+>)?)\s+(\w+)\s*[;=]/g)) {
    const [, notes, type, field] = f;
    const target = type.match(/<\s*(\w+)\s*>/)?.[1] ?? type;
    if (/@(ManyToOne|OneToOne)\b/.test(notes)) { model.relations.push({ from: name, to: target, label: field, cardinality: /@OneToOne/.test(notes) ? "one-to-one" : "many-to-one" }); fields.push({ name: field, type: target, fk: target }); continue; }
    if (/@OneToMany\b/.test(notes)) { model.relations.push({ from: name, to: target, label: field, cardinality: "one-to-many" }); continue; }
    if (/@ManyToMany\b/.test(notes)) { model.relations.push({ from: name, to: target, label: field, cardinality: "many-to-many" }); continue; }
    if (/@Transient\b/.test(notes)) continue;
    fields.push({ name: field, type, pk: /@Id\b/.test(notes), unique: /unique\s*=\s*true/.test(notes), nullable: !/nullable\s*=\s*false|@NotNull|@NotBlank/.test(notes) });
  }
  model.entities.push({ name, fields, source: file, table });
}

/** TypeORM (NestJS and others): @Entity() classes, @Column fields and relation decorators. */
function typeorm(file: string, text: string, model: DataModel) {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
  for (const m of code.matchAll(/@Entity\s*\(\s*(?:['"`](\w+)['"`]|\{[^}]*?name\s*:\s*['"`](\w+)['"`][^}]*\})?[^)]*\)\s*(?:@\w+(?:\([^)]*\))?\s*)*export\s+(?:default\s+)?class\s+(\w+)/g)) {
    const name = m[3];
    const body = matchBlock(code, code.indexOf("{", m.index! + m[0].length)) ?? "";
    const fields: Field[] = [];
    for (const f of body.matchAll(/((?:@\w+\s*\((?:[^()]|\([^()]*\))*\)\s*)+)(\w+)\s*[!?]?\s*:\s*([\w.<>[\]| ]+?)\s*[;=\n]/g)) {
      const [, notes, field, rawType] = f;
      const type = rawType.trim();
      const rel = notes.match(/@(ManyToOne|OneToOne|OneToMany|ManyToMany)\s*\(\s*(?:\(\s*\w*\s*\)|\w+)\s*=>\s*(\w+)/);
      if (rel) {
        const cardinality = rel[1] === "ManyToOne" ? "many-to-one" : rel[1] === "OneToOne" ? "one-to-one" : rel[1] === "OneToMany" ? "one-to-many" : "many-to-many";
        model.relations.push({ from: name, to: rel[2], label: field, cardinality });
        if (cardinality === "many-to-one" || (cardinality === "one-to-one" && /@JoinColumn/.test(notes))) fields.push({ name: field, type: rel[2], fk: rel[2], nullable: !/nullable\s*:\s*false/.test(notes) });
        continue;
      }
      if (!/@(Column|PrimaryGeneratedColumn|PrimaryColumn|CreateDateColumn|UpdateDateColumn|DeleteDateColumn|VersionColumn|ObjectIdColumn)\b/.test(notes)) continue;
      fields.push({ name: field, type, pk: /@Primary(Generated)?Column|@ObjectIdColumn/.test(notes), unique: /unique\s*:\s*true/.test(notes), nullable: /nullable\s*:\s*true/.test(notes) || /\|\s*null/.test(type) });
    }
    model.entities.push({ name, fields, source: file, table: m[1] ?? m[2] });
  }
}

/** Drizzle: export const users = pgTable("users", { id: serial("id").primaryKey(), ... }). */
function drizzle(file: string, text: string, model: DataModel) {
  const vars = new Map<string, string>(); // variable name -> table name, for .references(() => users.id)
  const found: { v: string; table: string; obj: string }[] = [];
  for (const m of text.matchAll(/(?:export\s+)?const\s+(\w+)\s*=\s*(?:pg|mysql|sqlite)Table\s*\(\s*['"`](\w+)['"`]\s*,\s*/g)) {
    const obj = matchBlock(text, m.index! + m[0].length);
    if (!obj?.startsWith("{")) continue;
    vars.set(m[1], m[2]);
    found.push({ v: m[1], table: m[2], obj });
  }
  for (const { table, obj } of found) {
    const fields: Field[] = [];
    for (const { key, value } of topLevelEntries(obj)) {
      const type = value.match(/^(\w+)\s*\(/)?.[1] ?? "column";
      const ref = value.match(/\.references\(\s*\(\s*\)\s*(?::\s*\w+\s*)?=>\s*(\w+)\./)?.[1];
      const to = ref ? vars.get(ref) ?? ref : undefined;
      fields.push({ name: key, type, pk: /\.primaryKey\(/.test(value), unique: /\.unique\(/.test(value), nullable: !/\.notNull\(|\.primaryKey\(/.test(value), fk: to });
      if (to) model.relations.push({ from: table, to, label: key, cardinality: "many-to-one" });
    }
    model.entities.push({ name: table, fields, source: file, table });
  }
}

/** Sequelize: sequelize.define('User', {...}), User.init({...}), queryInterface.createTable('Users', {...}), and associations. */
function sequelize(file: string, text: string, model: DataModel) {
  const add = (name: string, obj: string, table?: string) => {
    const fields: Field[] = [];
    for (const { key, value } of topLevelEntries(obj)) {
      const type = (value.match(/(?:DataTypes|Sequelize|S)\.(\w+)/)?.[1] ?? "unknown").toLowerCase();
      fields.push({ name: key, type, pk: /primaryKey\s*:\s*true/.test(value), unique: /unique\s*:\s*(true|['"`])/.test(value), nullable: !/allowNull\s*:\s*false|primaryKey\s*:\s*true/.test(value),
        fk: value.match(/references\s*:\s*\{[^}]*model\s*:\s*['"`]?(\w+)/)?.[1] });
    }
    if (!fields.some((f) => f.pk)) fields.unshift({ name: "id", type: "integer", pk: true });
    for (const f of fields) if (f.fk) model.relations.push({ from: name, to: f.fk, label: f.name, cardinality: "many-to-one" });
    model.entities.push({ name, fields, source: file, table });
  };
  for (const m of text.matchAll(/\.define\(\s*['"`](\w+)['"`]\s*,\s*/g)) {
    const obj = matchBlock(text, m.index! + m[0].length);
    if (obj?.startsWith("{")) add(m[1], obj, text.slice(m.index! + m[0].length + obj.length, m.index! + m[0].length + obj.length + 300).match(/tableName\s*:\s*['"`](\w+)/)?.[1]);
  }
  for (const m of text.matchAll(/\b(\w+)\.init\(\s*/g)) {
    if (!new RegExp(`class\\s+${m[1]}\\s+extends\\s+(?:Sequelize\\.)?Model\\b`).test(text)) continue;
    const obj = matchBlock(text, m.index! + m[0].length);
    if (obj?.startsWith("{")) add(m[1], obj, text.slice(m.index! + m[0].length + obj.length, m.index! + m[0].length + obj.length + 300).match(/tableName\s*:\s*['"`](\w+)/)?.[1]);
  }
  for (const m of text.matchAll(/createTable\(\s*['"`](\w+)['"`]\s*,\s*/g)) {
    const obj = matchBlock(text, m.index! + m[0].length);
    if (obj?.startsWith("{")) add(m[1], obj, m[1]);
  }
  // associations: User.hasMany(models.Post), Post.belongsTo(User)
  for (const a of text.matchAll(/\b(\w+)\.(hasMany|belongsTo|hasOne|belongsToMany)\(\s*(?:models\.|db\.)?(\w+)/g)) {
    const [, from, kind, to] = a;
    if (from === "models" || from === "db") continue;
    const cardinality = kind === "hasMany" ? "one-to-many" : kind === "belongsTo" ? "many-to-one" : kind === "hasOne" ? "one-to-one" : "many-to-many";
    model.relations.push({ from, to, label: kind, cardinality });
  }
}

/** GORM (Go): structs that embed gorm.Model or carry gorm:"..." tags. */
function gorm(file: string, text: string, model: DataModel, files: Record<string, string>) {
  const structs = new Map<string, string>();
  // every struct of the Go files that use gorm, so a field typed as another model is seen as a relation
  for (const [p, t] of Object.entries(files)) {
    if (!p.endsWith(".go") || !/gorm/.test(t)) continue;
    for (const m of t.matchAll(/type\s+(\w+)\s+struct\s*\{/g)) structs.set(m[1], matchBlock(t, m.index! + m[0].length - 1) ?? "");
  }
  // a struct embedded by name (a line that is just "Model") lends its fields to the one embedding it
  const embedded = (body: string) => [...body.matchAll(/^\s*(?:(\w+)\.)?([A-Z]\w*)\s*(?:`[^`]*`)?\s*$/gm)]
    .filter((e) => e[1] !== "gorm").map((e) => e[2]).filter((n) => structs.has(n));
  const isModel = (body: string, depth = 0): boolean => /^\s*gorm\.Model\b/m.test(body) || /`[^`]*gorm:"/.test(body)
    || (depth < 3 && embedded(body).some((n) => isModel(structs.get(n)!, depth + 1)));
  const bases = new Set([...structs.values()].flatMap((b) => embedded(b)));
  for (const m of text.matchAll(/type\s+(\w+)\s+struct\s*\{/g)) {
    const name = m[1];
    const body = structs.get(name) ?? matchBlock(text, m.index! + m[0].length - 1) ?? "";
    if (!isModel(body) || bases.has(name)) continue;
    const fields: Field[] = [];
    const own = [...embedded(body).map((n) => (structs.get(n) ?? "").slice(1, -1)), body.slice(1, -1)].join("\n");
    if (/^\s*gorm\.Model\b/m.test(body)) fields.push({ name: "ID", type: "uint", pk: true }, { name: "CreatedAt", type: "time.Time" }, { name: "UpdatedAt", type: "time.Time" }, { name: "DeletedAt", type: "gorm.DeletedAt", nullable: true });
    for (const line of own.split("\n")) {
      const f = line.trim().match(/^([A-Z]\w*)\s+(\*?\[?\]?\*?[\w.]+)\s*(`[^`]*`)?/);
      if (!f) continue;
      const [, fname, rawType, tag = ""] = f;
      if (/gorm:"-"/.test(tag)) continue;
      const bare = rawType.replace(/^[*[\]]+/, "").replace(/^\w+\./, "");
      const target = structs.has(bare) && isModel(structs.get(bare)!) ? bare : undefined;
      if (target) {
        const many = rawType.includes("[]");
        model.relations.push({ from: name, to: target, label: fname, cardinality: many ? (/many2many/.test(tag) ? "many-to-many" : "one-to-many") : "many-to-one" });
        continue;
      }
      fields.push({ name: fname, type: rawType, pk: /primaryKey|primary_key/.test(tag) || (fname === "ID" && !fields.some((x) => x.pk)), unique: /unique/.test(tag), nullable: rawType.startsWith("*") || /\bsql\.Null/.test(rawType) });
    }
    // AuthorID next to an Author field of a model type: a foreign key
    for (const r of model.relations.filter((x) => x.from === name && x.cardinality === "many-to-one")) {
      const fk = fields.find((x) => x.name === `${r.label}ID`);
      if (fk) fk.fk = r.to;
    }
    model.entities.push({ name, fields, source: file });
  }
}

/** Entity Framework: the DbSet<T> properties of a DbContext name the entities; their classes give the fields. */
function efcore(file: string, text: string, model: DataModel, files: Record<string, string>) {
  const sets = [...text.matchAll(/DbSet<\s*(\w+)\s*>\s+(\w+)/g)];
  const names = new Set(sets.map((s) => s[1]));
  // look beside the DbContext first: another project folder may have a class of the same name
  const dir = file.slice(0, file.lastIndexOf("/") + 1);
  const near = Object.entries(files).sort(([a], [b]) => Number(b.startsWith(dir)) - Number(a.startsWith(dir)));
  const own = (cls: string) => {
    for (const [p, t] of near) {
      if (!p.endsWith(".cs")) continue;
      const at = t.search(new RegExp(`\\bclass\\s+${cls}\\b`));
      if (at < 0) continue;
      const brace = t.indexOf("{", at);
      return { path: p, body: matchBlock(t, brace) ?? "", base: t.slice(at, brace).match(/:\s*(\w+)/)?.[1] };
    }
    return null;
  };
  // class Book : LibraryItem has LibraryItem's properties too
  const classText = (cls: string) => {
    const found = own(cls);
    if (!found) return null;
    let { body, base } = found;
    for (let i = 0; base && i < 5; i++) { const b = own(base); if (!b) break; body = b.body + body; base = b.base; }
    return { path: found.path, body };
  };
  for (const [, cls, setName] of sets) {
    const found = classText(cls);
    const fields: Field[] = [];
    for (const f of (found?.body ?? "").matchAll(/((?:\[[^\]]+\]\s*)*)public\s+(?:virtual\s+|required\s+)*([\w.]+(?:<[^>]+>)?\??)\s+(\w+)\s*\{\s*get;/g)) {
      const [, notes, type, prop] = f;
      const bare = type.replace(/\?$/, "");
      const target = bare.match(/<\s*(\w+)\s*>/)?.[1] ?? bare;
      if (names.has(target)) {
        const many = /^(List|ICollection|IList|IEnumerable|HashSet|Collection)</.test(bare);
        model.relations.push({ from: cls, to: target, label: prop, cardinality: many ? "one-to-many" : "many-to-one" });
        continue;
      }
      fields.push({ name: prop, type, pk: /\[Key\]/.test(notes) || prop === "Id" || prop === `${cls}Id`, nullable: type.endsWith("?"), fk: names.has(prop.replace(/Id$/, "")) ? prop.replace(/Id$/, "") : undefined });
    }
    model.entities.push({ name: cls, fields, source: found?.path ?? file, table: setName });
  }
}

export function extractDataModel(files: Record<string, string>): DataModel {
  const model: DataModel = { entities: [], relations: [], sources: [] };
  // Schema definitions first; SQL migrations only when nothing else describes the data (an ORM's
  // generated migrations would otherwise duplicate every table).
  // (Laravel keeps its only schema in database/migrations, which is read when nothing else was found)
  const isMigration = (p: string) => /(^|\/)(migrations?|migrate|alembic|versions)\//.test(p);
  const paths = Object.keys(files).sort((a, b) => Number(isMigration(a)) - Number(isMigration(b)) || a.localeCompare(b));
  // decided once, when the first migration comes up: did a schema file already describe the data?
  let schemaFound: boolean | null = null;
  for (const file of paths) {
    if (model.entities.length >= MAX_ENTITIES) break;
    if (isMigration(file)) {
      schemaFound ??= model.entities.length > 0;
      if (schemaFound) continue;
    }
    if (/(^|\/)(tests?|__tests__|spec|e2e|fixtures?|__mocks__)\/|\.(test|spec)\.|(^|\/)test_[^/]*\.py$/.test(file)) continue; // test data isn't the app's data
    const text = files[file];
    const before = model.entities.length;
    if (file.endsWith(".prisma")) prisma(file, text, model);
    else if (file.endsWith(".sql")) sql(file, text, model);
    else if (file.endsWith(".py") && /models\.Model|\(\s*Abstract(Base)?User\s*\)|from django\.db import [^\n]*\bmodels\b/.test(text)) django(file, text, model);
    else if (file.endsWith(".py") && /(Column\(|mapped_column\(|SQLModel)/.test(text)) sqlalchemy(file, text, model);
    else if (/\.(t|j)s$|\.mjs$|\.cjs$/.test(file) && /(new\s+|mongoose\.)Schema\(/.test(text)) mongoose(file, text, model);
    else if (/\.ts$/.test(file) && /@Entity\s*\(/.test(text) && /typeorm/.test(text)) typeorm(file, text, model);
    else if (/\.(t|j)s$|\.mjs$/.test(file) && /\b(pg|mysql|sqlite)Table\s*\(/.test(text)) drizzle(file, text, model);
    else if (/\.(t|j)s$|\.cjs$|\.mjs$/.test(file) && /\.define\(\s*['"`]\w+['"`]\s*,\s*\{|extends\s+(Sequelize\.)?Model\b|queryInterface\.createTable\(|\.(hasMany|belongsTo|belongsToMany|hasOne)\(/.test(text) && /sequelize/i.test(text)) sequelize(file, text, model);
    else if (/(^|\/)schema\.(t|j)s$/.test(file) && /^\s+\w+:\s*\{\s*type:\s*["']\w+["']/m.test(text)) objectTables(file, text, model);
    else if (file.endsWith(".ex") && /^\s*schema\s+"\w+"\s+do/m.test(text)) ecto(file, text, model);
    else if (file.endsWith(".rb") && /\bcreate_table\b/.test(text)) rails(file, text, model);
    else if (file.endsWith(".php") && /Schema::create\(/.test(text)) laravel(file, text, model);
    else if (/\.(java|kt)$/.test(file) && /@Entity\b/.test(text)) jpa(file, text, model);
    else if (file.endsWith(".cs") && /DbSet<\s*\w+\s*>/.test(text)) efcore(file, text, model, files);
    else if (file.endsWith(".go") && !/_test\.go$/.test(file) && /gorm\.Model|gorm:"|"[^"\n]*\/gorm"/.test(text)) gorm(file, text, model, files);
    if (model.entities.length > before) model.sources.push(file);
  }
  // A plain SQL file next to ORM models usually describes the same tables (a dump in docs/, say): keep the
  // models, which say more, and drop the SQL table that matches one by name (articles, blog_article, Article).
  const snake = (n: string) => n.replace(/(Model|Entity)$/, "").replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  const fromCode = model.entities.filter((e) => !e.source.endsWith(".sql"));
  if (fromCode.length) {
    const namesOf = (e: Entity) => { const b = snake(e.name); return [b, `${b}s`, `${b}es`, b.replace(/y$/, "ies"), (e.table ?? "").toLowerCase()].filter(Boolean); };
    const twin = (t: string) => { const l = t.toLowerCase(); return fromCode.find((e) => namesOf(e).some((n) => l === n || l.endsWith(`_${n}`))); };
    model.entities = model.entities.filter((e) => {
      if (!e.source.endsWith(".sql")) return true;
      const m = twin(e.name);
      if (m) m.table ??= e.name; // the model keeps the real table name
      return !m;
    });
  }
  // one entity per name (first definition wins)
  const byName = new Map<string, Entity>();
  for (const e of model.entities) if (!byName.has(e.name.toLowerCase())) byName.set(e.name.toLowerCase(), e);
  model.entities = [...byName.values()].slice(0, MAX_ENTITIES);
  // foreign keys often name the table ("users.id"); point them at the entity ("User")
  const resolve = new Map<string, string>();
  for (const e of model.entities) {
    resolve.set(e.name.toLowerCase(), e.name);
    if (e.table) resolve.set(e.table.toLowerCase(), e.name);
  }
  for (const e of model.entities) for (const f of e.fields) if (f.fk) f.fk = resolve.get(f.fk.toLowerCase()) ?? f.fk;
  const seen = new Set<string>();
  model.relations = model.relations.map((r) => ({ ...r, from: resolve.get(r.from.toLowerCase()) ?? r.from, to: resolve.get(r.to.toLowerCase()) ?? r.to })).filter((r) => {
    const k = `${r.from}|${r.to}|${r.label}`;
    if (seen.has(k) || !resolve.has(r.from.toLowerCase())) return false;
    seen.add(k);
    return true;
  }).slice(0, 120);
  return model;
}
