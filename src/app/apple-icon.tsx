import { ImageResponse } from "next/og";
import { BRAND, tileDataUri } from "@/lib/brand";

// The home-screen icon on iPhone and iPad: the tile, full-bleed (iOS rounds the corners itself)
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (<div style={{ width: "100%", height: "100%", display: "flex", background: BRAND.ink }}><img src={tileDataUri(180, 0)} width={180} height={180} alt="" /></div>),
    size,
  );
}
