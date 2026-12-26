import { ImageResponse } from "next/og";
import { HomeOg, OG_SIZE } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Blueprint: see how any GitHub project is built";

export default function Image() {
  return new ImageResponse(<HomeOg />, OG_SIZE);
}
