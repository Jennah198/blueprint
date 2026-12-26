/**
 * Reads the data model straight from schema files, so the database diagram is exact rather than
 * guessed. Supports Prisma, SQL `CREATE TABLE`, Django models, SQLAlchemy / SQLModel, and Mongoose.
 */

export type Field = { name: string; type: string; pk?: boolean; fk?: string; nullable?: boolean; unique?: boolean };
export type Entity = { name: string; fields: Field[]; source: string; table?: string };
export type Relation = { from: string; to: string; label: string; cardinality: "one-to-one" | "one-to-many" | "many-to-many" | "many-to-one" };
export type DataModel = { entities: Entity[]; relations: Relation[]; sources: string[] };

const MAX_ENTITIES = 60;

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

function sql(file: string, text: string, model: DataModel) {
  const clean = text.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of clean.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?[`"[]?(?:\w+[`"\]]?\.)?[`"[]?(\w+)[`"\]]?\s*\(([\s\S]*?)\)[^;()]*;/gi)) {
    const table = m[1];
    if (model.entities.some((e) => e.name.toLowerCase() === table.toLowerCase())) continue;
    const fields: Field[] = [];
    const body = m[2].split(/,(?![^()]*\))/).map((s) => s.trim());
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
      const c = col.match(/^[`"]?(\w+)[`"]?\s+([\w]+(?:\s*\([^)]*\))?)(.*)$/s);
      if (!c) continue;
      const ref = c[3].match(/references\s+[`"]?(\w+)[`"]?/i);
      fields.push({ name: c[1], type: c[2].toLowerCase(), pk: /primary\s+key/i.test(c[3]), nullable: !/not\s+null|primary\s+key/i.test(c[3]), unique: /\bunique\b/i.test(c[3]), fk: ref?.[1] });
      if (ref) model.relations.push({ from: table, to: ref[1], label: c[1], cardinality: "many-to-one" });
    }
    model.entities.push({ name: table, fields, source: file });
  }
}

function django(file: string, text: string, model: DataModel) {
  for (const m of text.matchAll(/^class\s+(\w+)\(([^)]*models\.Model[^)]*|[^)]*Model|[^)]*Abstract(?:Base)?User[^)]*)\):\n((?:[ \t]+.*\n|\s*\n)*)/gm)) {
    const name = m[1];
    // custom user models extend Django's AbstractUser / AbstractBaseUser instead of models.Model
    if (!/models\.|Model|Abstract(Base)?User/.test(m[2]) || /Meta|Admin|Serializer|Form/.test(name)) continue;
    const fields: Field[] = [{ name: "id", type: "AutoField", pk: true }];
    for (const f of m[3].matchAll(/^[ \t]+(\w+)\s*=\s*models\.(\w+)\(([^\n]*)/gm)) {
      const [, fname, ftype, args] = f;
      const target = args.match(/^\s*["']?([\w.]+)["']?/)?.[1]?.split(".").pop();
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
export function matchBlock(text: string, start: number): string | null {
  const open = text[start], close = open === "{" ? "}" : open === "[" ? "]" : open === "(" ? ")" : "";
  if (!close) return null;
  let depth = 0;
  for (let i = start; i < text.length && i < start + 100_000; i++) {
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

/** Top-level `key: value` pairs of an object literal's text. */
export function topLevelEntries(obj: string): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = [];
  const body = obj.slice(1, -1);
  let i = 0;
  while (i < body.length && out.length < 80) {
    const m = /^[\s,]*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*[\s,]*["']?([A-Za-z_$][\w$]*)["']?\s*:\s*/.exec(body.slice(i));
    if (!m) break;
    i += m[0].length;
    let value: string;
    if ("{[(".includes(body[i])) value = matchBlock(body, i) ?? "";
    else value = (/^[^,\n}]*/.exec(body.slice(i)) ?? [""])[0];
    out.push({ key: m[1], value: value.trim() });
    i += Math.max(value.length, 1);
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

export function extractDataModel(files: Record<string, string>): DataModel {
  const model: DataModel = { entities: [], relations: [], sources: [] };
  // Schema definitions first; SQL migrations only when nothing else describes the data (an ORM's
  // generated migrations would otherwise duplicate every table).
  const isMigration = (p: string) => /(^|\/)(migrations?|alembic|versions)\//.test(p);
  const paths = Object.keys(files).sort((a, b) => Number(isMigration(a)) - Number(isMigration(b)) || a.localeCompare(b));
  for (const file of paths) {
    if (model.entities.length >= MAX_ENTITIES) break;
    if (isMigration(file) && model.entities.length) continue;
    if (/(^|\/)(tests?|__tests__|spec|e2e|fixtures?|__mocks__)\/|\.(test|spec)\.|(^|\/)test_[^/]*\.py$/.test(file)) continue; // test data isn't the app's data
    const text = files[file];
    const before = model.entities.length;
    if (file.endsWith(".prisma")) prisma(file, text, model);
    else if (file.endsWith(".sql")) sql(file, text, model);
    else if (file.endsWith(".py") && /models\.Model|\(\s*Abstract(Base)?User\s*\)/.test(text)) django(file, text, model);
    else if (file.endsWith(".py") && /(Column\(|mapped_column\(|SQLModel)/.test(text)) sqlalchemy(file, text, model);
    else if (/\.(t|j)s$|\.mjs$|\.cjs$/.test(file) && /(new\s+|mongoose\.)Schema\(/.test(text)) mongoose(file, text, model);
    if (model.entities.length > before) model.sources.push(file);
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
