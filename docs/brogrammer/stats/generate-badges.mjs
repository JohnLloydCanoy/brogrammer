import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

// Matches VisitorBadge height (28px), sharp corners, bold uppercase, Ink Grid palette
function renderBadgeSvg(label, value) {
  const safeLabel = escapeXml(label.toUpperCase());
  const safeValue = escapeXml(value);
  const labelW = Math.max(60, Math.round(24 + safeLabel.length * 7.8));
  const valueW = Math.max(40, Math.round(22 + safeValue.length * 8.2));
  const totalW = labelW + valueW;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="28" viewBox="0 0 ${totalW} 28" role="img" aria-label="${safeLabel}: ${safeValue}">
  <title>${safeLabel}: ${safeValue}</title>
  <rect width="${labelW}" height="28" fill="#111111"/>
  <rect x="${labelW}" width="${valueW}" height="28" fill="#3D3D3D"/>
  <g fill="#FFFFFF" font-family="Verdana, Geneva, DejaVu Sans, sans-serif" font-size="10.5" font-weight="700" text-anchor="middle" letter-spacing="0.9">
    <text x="${(labelW / 2).toFixed(1)}" y="17.8">${safeLabel}</text>
    <text x="${(labelW + valueW / 2).toFixed(1)}" y="17.8">${safeValue}</text>
  </g>
</svg>
`;
}

function parseArgs(argv) {
  const opts = { stars: "0", commits: "0", outDir: __dirname };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--stars" && argv[i + 1]) opts.stars = argv[++i];
    else if (arg === "--commits" && argv[i + 1]) opts.commits = argv[++i];
    else if (arg === "--out-dir" && argv[i + 1]) opts.outDir = path.resolve(argv[++i]);
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(opts.outDir, { recursive: true });
  const starsPath = path.join(opts.outDir, "stars.svg");
  const commitsPath = path.join(opts.outDir, "commits.svg");
  fs.writeFileSync(starsPath, renderBadgeSvg("STARS", opts.stars), "utf8");
  fs.writeFileSync(commitsPath, renderBadgeSvg("COMMITS", opts.commits), "utf8");
  process.stdout.write(`Generated ${starsPath} (stars=${opts.stars}) and ${commitsPath} (commits=${opts.commits})\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
