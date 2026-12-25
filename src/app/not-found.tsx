import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center">
      <p className="font-mono text-xs uppercase tracking-widest text-cyan">404</p>
      <h1 className="mt-3 text-2xl font-semibold">Nothing on this blueprint</h1>
      <p className="mt-2 text-muted">That page doesn&apos;t exist, or the repository name isn&apos;t valid.</p>
      <Link href="/" className="mt-6 inline-block rounded-md bg-cyan px-4 py-2 text-sm font-medium text-ink">Analyse a repo</Link>
    </div>
  );
}
