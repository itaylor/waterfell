import { useState, useEffect, useRef } from "react";
import { codeToHtml } from "shiki";

const THEME = "github-dark";

const EXT_TO_LANG: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  py: "python",
  rs: "rust",
  go: "go",
  rb: "ruby",
  java: "java",
  kt: "kotlin",
  cs: "csharp",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  c: "c",
  h: "c",
  hpp: "cpp",
  swift: "swift",
  php: "php",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  xml: "xml",
  html: "html",
  htm: "html",
  css: "css",
  scss: "scss",
  less: "less",
  sql: "sql",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  fish: "fish",
  ps1: "powershell",
  md: "markdown",
  mdx: "mdx",
  graphql: "graphql",
  gql: "graphql",
  dockerfile: "dockerfile",
  docker: "dockerfile",
  makefile: "makefile",
  cmake: "cmake",
  lua: "lua",
  vim: "viml",
  el: "lisp",
  clj: "clojure",
  ex: "elixir",
  exs: "elixir",
  erl: "erlang",
  hs: "haskell",
  ml: "ocaml",
  r: "r",
  jl: "julia",
  dart: "dart",
  zig: "zig",
  nim: "nim",
  tf: "hcl",
  proto: "protobuf",
  ini: "ini",
  conf: "ini",
  cfg: "ini",
  env: "dotenv",
  diff: "diff",
  patch: "diff",
  log: "log",
  txt: "text",
  csv: "csv",
  svg: "xml",
};

const FILENAME_TO_LANG: Record<string, string> = {
  Dockerfile: "dockerfile",
  Makefile: "makefile",
  CMakeLists: "cmake",
  Vagrantfile: "ruby",
  Gemfile: "ruby",
  Rakefile: "ruby",
  Justfile: "makefile",
};

export function langFromFilePath(filePath: string | undefined | null): string | undefined {
  if (!filePath) return undefined;
  const base = filePath.split("/").pop() || "";

  // Check exact filename matches first
  const nameWithoutExt = base.replace(/\.[^.]+$/, "");
  if (FILENAME_TO_LANG[nameWithoutExt]) return FILENAME_TO_LANG[nameWithoutExt];
  if (FILENAME_TO_LANG[base]) return FILENAME_TO_LANG[base];

  // Then check extension
  const dotIdx = base.lastIndexOf(".");
  if (dotIdx >= 0) {
    const ext = base.slice(dotIdx + 1).toLowerCase();
    if (EXT_TO_LANG[ext]) return EXT_TO_LANG[ext];
  }
  return undefined;
}

interface CodeBlockProps {
  code: string;
  language?: string;
  className?: string;
}

export function CodeBlock({ code, language, className }: CodeBlockProps) {
  const [html, setHtml] = useState<string | null>(null);
  const currentRequest = useRef(0);

  useEffect(() => {
    const requestId = ++currentRequest.current;
    setHtml(null);

    const lang = language || "text";

    codeToHtml(code, { lang, theme: THEME }).then(
      (result) => {
        if (requestId === currentRequest.current) {
          setHtml(result);
        }
      },
      () => {
        // If language isn't supported, fall back to plain text
        if (lang !== "text") {
          codeToHtml(code, { lang: "text", theme: THEME }).then(
            (result) => {
              if (requestId === currentRequest.current) {
                setHtml(result);
              }
            },
            () => {
              // Give up on highlighting
            },
          );
        }
      },
    );
  }, [code, language]);

  if (html) {
    return (
      <div
        className={`code-block${className ? ` ${className}` : ""}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  // Fallback while shiki is loading
  return (
    <pre className={`tool-result-code${className ? ` ${className}` : ""}`}>
      <code>{code}</code>
    </pre>
  );
}
