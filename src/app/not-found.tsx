import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center">
      <p className="font-mono text-[13px] text-faint">404</p>
      <h1 className="mt-3 text-2xl font-medium">Nothing on this blueprint</h1>
      <p className="mt-2 text-muted">That page doesn&apos;t exist, or the repository name isn&apos;t valid.</p>
      <Link href="/" className="mt-6 inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-chalk px-4 text-sm font-medium text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.4)] transition-[background-color,transform] duration-150 hover:opacity-90 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40">Analyse a repo</Link>
    </div>
  );
}
