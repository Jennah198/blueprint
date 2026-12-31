import type { Metadata } from "next";
import { Account } from "@/components/Account";

export const metadata: Metadata = { title: "Your account", description: "Sign out of Blueprint, or delete your account and everything it holds about you.", robots: { index: false } };

export default function AccountPage() {
  return <Account />;
}
