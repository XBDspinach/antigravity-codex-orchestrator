import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const entryPath = path.join(__dirname, "ui", "app.ts");
const templatePath = path.join(__dirname, "ui", "template.html");
const distDir = path.join(__dirname, "dist");
const outHtmlPath = path.join(distDir, "app.html");

const result = await esbuild.build({
  entryPoints: [entryPath],
  bundle: true,
  minify: true,
  format: "esm",
  target: ["es2022"],
  write: false
});

if (!result.outputFiles || result.outputFiles.length === 0) {
  throw new Error("esbuild produced no output");
}

const bundledJs = result.outputFiles[0].text.replace(/<\/script>/gi, "<\\/script>");
const template = fs.readFileSync(templatePath, "utf8");
const placeholder = "/*__APP_BUNDLE__*/";

if (!template.includes(placeholder)) {
  throw new Error(`Template missing placeholder: ${placeholder}`);
}

const finalHtml = template.split(placeholder).join(bundledJs);
fs.mkdirSync(distDir, { recursive: true });
fs.writeFileSync(outHtmlPath, finalHtml, "utf8");

console.log(`Built ${outHtmlPath} (${Buffer.byteLength(finalHtml, "utf8")} bytes)`);
