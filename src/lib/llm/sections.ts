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
    endpoints: z.array(z.object({ method: s(), path: s(), purpose: s(), file: s() })).default([]),
    logic: z.array(z.object({ title: s(), explanation: s(), files: files() })).default([]),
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
    risks: z.array(z.object({ title: s(), severity: s(), where: s(), why: s(), fix: s() })).default([]),
    strengths: z.array(z.string()).default([]),
    lessons: z.array(z.object({ concept: s(), explanation: s() })).default([]),
  }),
  decisions: z.object({
    decisions: z.array(z.object({ decision: s(), why: s(), alternatives: z.array(z.string()).default([]), tradeoff: s(), evidence: s(), confidence: s() })).default([]),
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
  overview: `{"summary": "2-3 sentences: what it is", "problem": "the problem it solves", "audience": "who uses it", "howItWorks": ["step 1", "..."], "stackReasons": [{"tech": "...", "role": "what it does here", "why": "why it fits this project"}], "keyConcepts": [{"term": "...", "explanation": "..."}], "startHere": [{"file": "exact/path", "why": "read this to understand X"}]}`,
  architecture: `{"style": "e.g. monolith / client-server / serverless", "explanation": "how the parts fit, 1-3 paragraphs", "components": [{"id": "short-id", "name": "...", "kind": "client|server|database|external|worker|ai|storage|bot", "responsibility": "...", "files": ["exact/path"]}], "connections": [{"from": "component id", "to": "component id", "label": "what flows"}], "flow": {"title": "one important request, e.g. 'User signs in'", "participants": ["User", "..."], "steps": [{"from": "participant", "to": "participant", "message": "what happens"}]}, "tradeoffs": ["..."]}`,
  backend: `{"explanation": "how the backend is organised", "layers": [{"name": "e.g. routes / services / data access", "responsibility": "...", "files": ["exact/path"]}], "endpoints": [{"method": "GET", "path": "/x", "purpose": "...", "file": "exact/path"}], "logic": [{"title": "important piece of business logic", "explanation": "...", "files": ["exact/path"]}], "errors": "how errors and validation are handled", "extend": "how you'd add a new endpoint here"}`,
  frontend: `{"explanation": "how the UI is organised", "screens": [{"route": "/x", "purpose": "...", "file": "exact/path"}], "components": [{"name": "...", "purpose": "...", "file": "exact/path"}], "state": "how state is managed", "dataFetching": "how the UI gets data", "styling": "how it is styled"}`,
  data: `{"explanation": "what data the app keeps and why", "storage": "which database(s)/files and how they're accessed", "entities": [{"name": "...", "purpose": "...", "fields": [{"name": "...", "type": "...", "pk": false, "fk": "OtherEntity or empty"}]}], "relations": [{"from": "Entity", "to": "Entity", "cardinality": "one-to-one|one-to-many|many-to-one|many-to-many", "label": "..."}], "lifecycle": "how a record is created, read, updated, deleted", "migrations": "how schema changes are managed"}`,
  security: `{"summary": "overall security picture", "auth": "how users are identified and what they're allowed to do (or 'no auth')", "secrets": "how keys/passwords are handled", "validation": "how input is checked", "risks": [{"title": "...", "severity": "high|medium|low", "where": "exact/path or area", "why": "what could go wrong", "fix": "how to fix it"}], "strengths": ["things done well"], "lessons": [{"concept": "security concept this repo illustrates", "explanation": "teach it in 2-3 sentences"}]}`,
  decisions: `{"decisions": [{"decision": "e.g. 'Use SQLite instead of Postgres'", "why": "...", "alternatives": ["..."], "tradeoff": "what was given up", "evidence": "file, README line or commit that shows it", "confidence": "stated|inferred"}]}`,
  interview: `{"pitch": "a 30-second explanation of the project, first person", "questions": [{"question": "...", "topic": "architecture|backend|frontend|data|security|tradeoffs|scaling|testing", "level": "basic|intermediate|deep", "answer": "a strong answer grounded in this code", "followUp": "a likely follow-up question"}]}`,
};

export const SECTION_TASKS: Record<SectionId, string> = {
  overview: "Explain what this project is, the problem it solves, how it works end to end, and why each main technology was chosen. Suggest 3-6 files a newcomer should read first, in order.",
  architecture: "Describe the architecture: the main components (at most 10), how they connect, and walk through ONE important request from start to finish (at most 12 steps). Name trade-offs of this architecture.",
  backend: "Explain the backend: how it is layered, its endpoints, the important business logic, how errors and validation are handled, and how a developer would add a new endpoint. If there is no backend, say so in explanation and leave the lists empty.",
  frontend: "Explain the frontend: its screens/routes, important components, state management, data fetching and styling. If there is no frontend, say so in explanation and leave the lists empty.",
  data: "Explain the data model: what is stored, where, the entities and their relations, the lifecycle of a typical record, and migrations. If the automatic facts already list the data model, give each entity's purpose and leave its 'fields' list empty (the fields are already shown from the schema); only describe entities you can see in the material.",
  security: "Review security as a teacher: authentication and authorisation, secrets handling, input validation, and concrete risks with fixes (use the automatic findings as hints, confirm or dismiss them from the code). Also teach 2-4 security concepts this repo illustrates.",
  decisions: "List the 5-10 most important engineering decisions visible in this repo (framework, database, hosting, structure, libraries, patterns). For each, explain why it was likely made, the alternatives, and the trade-off. Mark 'stated' only if the README/docs/commits say so, otherwise 'inferred'.",
  interview: "Prepare the project's author (or a candidate who studied it) for a technical interview: a 30-second pitch and 10-12 questions an interviewer would ask about THIS project, mixing levels and topics (include at least two on security and two on trade-offs/scaling), each with a strong answer grounded in the code.",
};
