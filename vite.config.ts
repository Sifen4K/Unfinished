/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const PRODUCTION_CSP = [
  "default-src 'none'",
  "style-src 'self'",
  "script-src 'self'",
  "img-src 'self' data: https:",
  "connect-src 'self' https://api.github.com https://www.cheapshark.com https://www.wikidata.org https://zh.wikipedia.org https://en.wikipedia.org",
  "base-uri 'none'",
  "form-action 'none'"
].join("; ") + ";";

function injectStrictCsp(): Plugin {
  return {
    name: "inject-strict-csp",
    apply: "build",
    transformIndexHtml(html) {
      const metaTag = `    <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />`;
      return html.replace(
        /(<meta\s+name="viewport"[^>]*>)/i,
        `$1\n${metaTag}`
      );
    }
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), injectStrictCsp()],
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"]
  }
});
