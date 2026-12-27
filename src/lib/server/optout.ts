import "server-only";
import { RepoError } from "../github";

/**
 * Repositories whose owners asked Blueprint not to explain them. Set in the BLOCKED_REPOS environment
 * variable as a comma- or space-separated list of `owner/repo`, or `owner` (or `owner/*`) for every
 * repository of that account. Names are matched without regard to case.
 */
export function optedOut(owner: string, repo: string, list = process.env.BLOCKED_REPOS ?? ""): boolean {
  const o = owner.toLowerCase();
  const full = `${o}/${repo.toLowerCase()}`;
  return list.split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean)
    .some((x) => x === full || x === o || x === `${o}/*`);
}

export const OPTED_OUT_MESSAGE = "The owner of this repository asked Blueprint not to explain it.";

export function refuseIfOptedOut(owner: string, repo: string): void {
  if (optedOut(owner, repo)) throw Object.assign(new RepoError(OPTED_OUT_MESSAGE, 403), { code: "opted_out" });
}
