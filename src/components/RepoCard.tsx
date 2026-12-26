import Link from "next/link";

/** One repository in a list (library, explore, home). Works on the server and in the browser. */
export function RepoCard({ fullName, description, language, stack, meta, action }: {
  fullName: string; description: string | null; language: string | null; stack: string[];
  meta?: React.ReactNode; action?: React.ReactNode;
}) {
  const [owner, name] = fullName.split("/");
  return (
    <li className="group relative flex flex-col rounded-xl border border-line bg-paper p-4 transition-colors duration-150 hover:border-line-strong">
      <div className="flex items-start justify-between gap-3">
        <Link href={`/r/${owner}/${name}`} className="min-w-0 after:absolute after:inset-0 after:rounded-xl">
          <span className="block truncate font-mono text-[13px] text-faint">{owner}/</span>
          <span className="block truncate text-[15px] font-medium text-chalk group-hover:text-cyan">{name}</span>
        </Link>
        {action && <div className="relative z-10 shrink-0">{action}</div>}
      </div>
      {description && <p className="mt-2 line-clamp-2 text-sm text-muted">{description}</p>}
      <div className="mt-auto pt-4">
        {stack.length > 0 && (
          <p className="truncate text-xs text-muted">{stack.join(" · ")}</p>
        )}
        <p className="mt-1 flex flex-wrap gap-x-3 font-mono text-[11px] tabular-nums text-faint">
          {language && <span>{language}</span>}
          {meta}
        </p>
      </div>
    </li>
  );
}
