/**
 * The Blueprint mark: a B drawn on a drawing sheet, crossed by two construction lines, with one red-orange
 * markup point in the notch where its two bowls meet, the joint where the parts connect.
 * The tile (solid sheet) is for small and standalone use: browser tab, home screen, link previews.
 * The site header draws the outline version in layout.tsx, in the theme's colours.
 */
export const BRAND = { ink: "#1d1b17", paper: "#f3efe6", mark: "#c2410c" };

/** The B, on a 64-unit grid: stem at x 21.5, bowls meet at y 30.5. */
export const B_PATH = "M21.5 14H33.25A8.25 8.25 0 0 1 33.25 30.5H21.5M21.5 30.5H35A9.75 9.75 0 0 1 35 50H21.5V14";

export function tileSvg(size = 64, round = 14) {
  const { ink, paper, mark } = BRAND;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none">`
    + `<rect width="64" height="64" rx="${round}" fill="${ink}"/>`
    + `<g stroke="${paper}" stroke-opacity=".14" stroke-width="1"><path d="M0 30.5H64"/><path d="M21.5 0V64"/></g>`
    + `<path d="${B_PATH}" stroke="${paper}" stroke-width="4.5" stroke-linejoin="round"/>`
    + `<circle cx="41.5" cy="30.5" r="3.4" fill="${mark}" stroke="${ink}" stroke-width="1.5"/></svg>`;
}

export const tileDataUri = (size = 64, round = 14) => `data:image/svg+xml;base64,${Buffer.from(tileSvg(size, round)).toString("base64")}`;
