import type { Metadata } from "next";
import { Library } from "@/components/Library";

export const metadata: Metadata = { title: "Your library", description: "Every public repository you've opened in Blueprint, with your saved explanations and conversations." };

export default function LibraryPage() {
  return <Library />;
}
