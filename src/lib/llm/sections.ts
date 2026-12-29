import { z } from "zod";

/**
 * What the AI is asked to produce for each part of the breakdown. Every field has a default so a
 * slightly incomplete answer still renders instead of failing.
 */

const s = () => z.string().default("");
const files = () => z.array(z.string()).default([]);

export const SECTIONS = {
  overview: z.object({
    summary: s(),
    problem: s(),
    audience: s(),
    howItWorks: z.array(z.string()).default([]),
    stackReasons: z.array(z.object({ tech: s(), role: s(), why: s() })).default([]),
    keyConcepts: z.array(z.object({ term: s(), explanation: s() })).default([]),
    startHere: z.array(z.object({ file: s(), why: s() })).default([]),
  }),
  architecture: z.object({
    style: s(),
    explanation: s(),
    components: z.array(z.object({ id: s(), name: s(), kind: s(), responsibility: s(), files: files() })).default([]),
    connections: z.array(z.object({ from: s(), to: s(), label: s() })).default([]),
    flow: z.object({ title: s(), participants: z.array(z.string()).default([]), steps: z.array(z.object({ from: s(), to: s(), message: s() })).default([]) }).default({ title: "", participants: [], steps: [] }),
    tradeoffs: z.array(z.string()).default([]),
  }),
  backend: z.object({
    explanation: s(),
    layers: z.array(z.object({ name: s(), responsibility: s(), files: files() })).default([]),
    endpoints: z.array(z.object({ method: s(), path: s(), purpose: s(), file: s(), evidence: s() })).default([]),
    logic: z.array(z.object({ title: s(), explanation: s(), files: files(), evidence: s() })).default([]),
    errors: s(),
    extend: s(),
  }),
  frontend: z.object({
    explanation: s(),
    screens: z.array(z.object({ route: s(), purpose: s(), file: s() })).default([]),
    components: z.array(z.object({ name: s(), purpose: s(), file: s() })).default([]),
    state: s(),
    dataFetching: s(),
    styling: s(),
  }),
  data: z.object({
    explanation: s(),
    storage: s(),
    entities: z.array(z.object({ name: s(), purpose: s(), fields: z.array(z.object({ name: s(), type: s(), pk: z.boolean().default(false), fk: s() })).default([]) })).default([]),
    relations: z.array(z.object({ from: s(), to: s(), cardinality: s(), label: s() })).default([]),
    lifecycle: s(),
    migrations: s(),
  }),
  security: z.object({
    summary: s(),
    auth: s(),
    secrets: s(),
    validation: s(),
    risks: z.array(z.object({ title: s(), severity: s(), where: s(), why: s(), fix: s(), evidence: s() })).default([]),
    strengths: z.array(z.string()).default([]),
    lessons: z.array(z.object({ concept: s(), explanation: s() })).default([]),
  }),
  decisions: z.object({
    decisions: z.array(z.object({ decision: s(), why: s(), alternatives: z.array(z.string()).default([]), tradeoff: s(), evidence: s(), file: s(), confidence: s() })).default([]),
  }),
  evolution: z.object({
    story: s(),
    phases: z.array(z.object({ stage: z.coerce.number().catch(0), title: s(), what: s(), why: s(), buildsOn: s(), evidence: s(), /** filled in by the checker */ sha: s() })).default([]),
    order: s(),
    lessons: z.array(z.string()).default([]),
  }),
  interview: z.object({
    pitch: s(),
    questions: z.array(z.object({ question: s(), topic: s(), level: s(), answer: s(), followUp: s() })).default([]),
  }),
} as const;

export type SectionId = keyof typeof SECTIONS;
export const SECTION_IDS = Object.keys(SECTIONS) as SectionId[];
export type SectionData<K extends SectionId> = z.infer<(typeof SECTIONS)[K]>;

/** The JSON shape described in words, for models that don't take a schema (Groq json mode). */
export const SHAPES: Record<SectionId, string> = {
  overview: `{"summary": "2-3 sentences: what it is and what it does", "problem": "the problem it solves, for whom", "audience": "who uses it", "howItWorks": ["one step per item, in order, naming the files or parts involved"], "stackReasons": [{"tech": "exact name from Detected stack", "role": "what it does in THIS project", "why": "why it fits here"}], "keyConcepts": [{"term": "...", "explanation": "what it is in general, then what it does in this project"}], "startHere": [{"file": "exact/path", "why": "what reading it teaches"}]}`,
  architecture: `{"style": "e.g. monolith / client-server / serverless", "explanation": "how the parts fit, 1-3 short paragraphs", "components": [{"id": "short-id", "name": "...", "kind": "client|server|database|external|worker|ai|storage|bot", "responsibility": "...", "files": ["exact/path"]}], "connections": [{"from": "component id", "to": "component id", "label": "what flows"}], "flow": {"title": "one important request, e.g. 'User signs in'", "participants": ["User", "..."], "steps": [{"from": "participant", "to": "participant", "message": "what happens"}]}, "tradeoffs": ["..."]}`,
  backend: `{"explanation": "how the backend is organised", "layers": [{"name": "e.g. routes / services / data access", "responsibility": "...", "files": ["exact/path"]}], "endpoints": [{"method": "GET", "path": "/x", "purpose": "what it does, in one sentence", "file": "exact/path", "evidence": "exact line defining it"}], "logic": [{"title": "important piece of business logic", "explanation": "...", "files": ["exact/path"], "evidence": "exact line from that code"}], "errors": "how errors and validation are handled", "extend": "how you'd add a new endpoint here, step by step"}`,
  frontend: `{"explanation": "how the UI is organised", "screens": [{"route": "/x", "purpose": "...", "file": "exact/path"}], "components": [{"name": "...", "purpose": "...", "file": "exact/path"}], "state": "how state is managed", "dataFetching": "how the UI gets data", "styling": "how it is styled"}`,
  data: `{"explanation": "what data the app keeps and why", "storage": "which database(s)/files and how they're accessed", "entities": [{"name": "exact entity name", "purpose": "...", "fields": [{"name": "...", "type": "...", "pk": false, "fk": "OtherEntity or empty"}]}], "relations": [{"from": "Entity", "to": "Entity", "cardinality": "one-to-one|one-to-many|many-to-one|many-to-many", "label": "..."}], "lifecycle": "how a record is created, read, updated, deleted", "migrations": "how schema changes are managed"}`,
  security: `{"summary": "overall security picture", "auth": "how users are identified and what they're allowed to do (or 'No authentication found')", "secrets": "how keys/passwords are handled", "validation": "how input is checked", "risks": [{"title": "...", "severity": "high|medium|low", "where": "exact/path", "why": "what could go wrong", "fix": "how to fix it", "evidence": "exact line showing the problem"}], "strengths": ["things done well"], "lessons": [{"concept": "security concept this repo illustrates", "explanation": "teach it in 2-3 sentences"}]}`,
  decisions: `{"decisions": [{"decision": "e.g. 'Use SQLite instead of Postgres'", "why": "...", "alternatives": ["..."], "tradeoff": "what was given up", "evidence": "exact line from a file that shows the choice", "file": "exact/path of that line", "confidence": "stated|inferred"}]}`,
  evolution: `{"story": "2 short paragraphs: how the project got from its first commit to today", "phases": [{"stage": 1, "title": "what this stage was about, in a few words", "what": "what was built, naming the technologies, parts and tables listed for that stage", "why": "why it likely came at this point", "buildsOn": "which earlier work it needed (empty for stage 1)", "evidence": "one commit message from that stage, copied exactly"}], "order": "the logic of the order: what had to exist before what, and what was left for later", "lessons": ["something a learner could copy when building their own project"]}`,
  interview: `{"pitch": "a 30-second explanation of the project, first person", "questions": [{"question": "...", "topic": "architecture|backend|frontend|data|security|tradeoffs|scaling|testing", "level": "basic|intermediate|deep", "answer": "a strong answer grounded in this code", "followUp": "a likely follow-up question"}]}`,
};

export const SECTION_TASKS: Record<SectionId, string> = {
  overview: "Explain what this project is, the problem it solves, and how it works end to end (4-8 steps). For stackReasons, use only technologies listed under 'Detected stack' in the facts, at most 8, most important first. Explain 3-6 key concepts a newcomer needs. Suggest 3-6 files to read first, in order.",
  architecture: "Describe the architecture: the main components (at most 10), how they connect, and walk through ONE important request from start to finish (at most 12 steps). Base components on the facts (stack, compose services, routes, automatic architecture guess) and the excerpts. Name 2-4 real trade-offs of this architecture.",
  backend: "Explain the backend: how it is layered, what its endpoints do, the important business logic, how errors and validation are handled, and how to add a new endpoint. For endpoints, describe routes listed under 'Routes found' in the facts (copy method and path exactly); add others only if you can quote the line that defines them. If there is no backend, say so in explanation and leave the lists empty.",
  frontend: "Explain the frontend: its screens/routes, important components, state management, data fetching and styling. Use page routes from the facts where listed. If there is no frontend, say so in explanation and leave the lists empty.",
  data: "Explain the data model: what is stored, where, what each entity is for, how they relate, the lifecycle of a typical record, and migrations. If the facts list a data model, describe only those entities (exact names) and leave each 'fields' list empty: the fields are already shown from the schema. If no data model is listed, describe only entities you can see in the excerpts.",
  security: "Review security as a teacher: authentication and authorisation, secrets handling, input validation, and concrete risks with fixes. Use the automatic findings as hints and confirm or dismiss each from the code. The automatic checks have already read the values in committed .env files (you are not shown them): trust their verdict and severity, e.g. if they say only defaults were found, don't claim real secrets are exposed. Every risk needs a file and an exact evidence line; leave out risks you can't point to. Also teach 2-4 security concepts this repo illustrates.",
  decisions: "List the 5-8 most important engineering decisions visible in this repo (framework, database, hosting, structure, libraries, patterns). For each: why it was likely made, 1-3 alternatives, and the trade-off. Give an exact evidence line and its file. Mark 'stated' only if a README, doc or commit message says why; otherwise 'inferred'.",
  evolution: "Tell how this project was built up, using the 'Project history' part of the material. Write one phase per stage, in order, with its stage number. Say only what the stage's lists and commit messages show; 'Brought in by' names the exact commit that added something, the best evidence for a phase; the lists come from comparing the code itself and outrank the messages. Reasons are rarely written down, so start them with 'Likely' unless a commit message gives the reason. Then explain the logic of the order and give 2-4 lessons about building in steps. If the first stage already holds most of the files, say the project was probably developed elsewhere before its first public commit.",
  interview: "Prepare the project's author (or a candidate who studied it) for a technical interview: a 30-second pitch and 10-12 questions an interviewer would ask about THIS project, mixing levels and topics (at least two on security and two on trade-offs/scaling). Each answer must be grounded in this code and name the files or parts involved.",
};
