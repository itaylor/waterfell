// ToolCallCard - pairs a tool_call + tool_result into a single card with specialized renderers

import { useState } from "react";
import type { TranscriptEntry } from "../../../src/api-types";
import { CodeBlock, langFromFilePath } from "./CodeBlock";

interface ToolCallCardProps {
  callEntry: TranscriptEntry;
  resultEntry: TranscriptEntry | null;
  callContent: string | undefined;
  resultContent: string | undefined;
}

// ─── Content parsing helpers ─────────────────────────────────────────────────

/** Extract the JSON string from a tool call/result markdown block */
function extractJson(markdown: string | undefined): string | null {
  if (!markdown) return null;
  const match = markdown.match(/```json\n([\s\S]*?)```/);
  return match ? match[1].trim() : null;
}

function tryParse(json: string | null): any {
  if (!json) return null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/**
 * MCP tool results wrap the real result in { content: [{ type: "text", text: "<json>" }] }.
 * Unwrap to get the inner parsed object. Falls back to raw parsed result.
 */
function unwrapMcpResult(parsed: any): any {
  if (!parsed) return null;
  if (parsed.content && Array.isArray(parsed.content)) {
    const textItem = parsed.content.find((c: any) => c.type === "text");
    if (textItem?.text) {
      const inner = tryParse(textItem.text);
      return inner ?? textItem.text;
    }
  }
  // structuredContent is sometimes present (e.g. search_web)
  if (parsed.structuredContent) {
    return parsed.structuredContent;
  }
  return parsed;
}

// ─── Main component ──────────────────────────────────────────────────────────

export function ToolCallCard({
  callEntry,
  resultEntry,
  callContent,
  resultContent,
}: ToolCallCardProps) {
  const [paramsOpen, setParamsOpen] = useState(false);
  const toolName = callEntry.tool_name || "unknown";
  const timestamp = new Date(callEntry.timestamp).toLocaleTimeString();

  const callArgs = tryParse(extractJson(callContent));
  const rawResult = tryParse(extractJson(resultContent));
  const result = unwrapMcpResult(rawResult);
  const isError = rawResult?.isError === true;

  const isPending = !resultEntry;
  const isLoading = resultEntry && !resultContent;

  return (
    <div
      className={`entry entry-tool-call${isError ? " entry-tool-error" : ""}`}
    >
      <div className="entry-header">
        <span className="entry-icon">{getToolIcon(toolName)}</span>
        <span className="entry-label">{getToolLabel(toolName)}</span>
        {callArgs && (
          <span className="tool-call-summary">
            {getToolSummary(toolName, callArgs)}
          </span>
        )}
        <span className="entry-timestamp">{timestamp}</span>
        {callEntry.turn && (
          <span className="entry-turn">Turn {callEntry.turn}</span>
        )}
      </div>

      <div className="entry-content tool-card-body">
        {/* Specialized renderer */}
        {isPending ? (
          <div className="tool-pending">
            <span className="pulse-indicator">●</span> Running…
          </div>
        ) : isLoading ? (
          <div className="loading-inline">Loading…</div>
        ) : (
          <ToolResultRenderer
            toolName={toolName}
            args={callArgs}
            result={result}
            isError={isError}
          />
        )}

        {/* Collapsible raw params */}
        {callArgs && (
          <details
            className="tool-params-details"
            open={paramsOpen}
            onToggle={(e) =>
              setParamsOpen((e.target as HTMLDetailsElement).open)
            }
          >
            <summary className="tool-params-summary">
              {paramsOpen ? "Hide" : "Show"} raw parameters
            </summary>
            <CodeBlock
              code={JSON.stringify(callArgs, null, 2)}
              language="json"
              className="tool-params-json"
            />
          </details>
        )}

        {/* Raw result (only when no specialized renderer handled it well) */}
        {!isPending && !isLoading && isError && rawResult && (
          <details className="tool-params-details">
            <summary className="tool-params-summary">Raw error</summary>
            <CodeBlock
              code={JSON.stringify(rawResult, null, 2)}
              language="json"
              className="tool-params-json"
            />
          </details>
        )}
      </div>
    </div>
  );
}

// ─── Tool metadata ───────────────────────────────────────────────────────────

function getToolIcon(toolName: string): string {
  const icons: Record<string, string> = {
    read_file: "📄",
    create_file: "✏️",
    list_dir: "📂",
    search_text: "🔍",
    search_web: "🌐",
    explore_code: "🔬",
    apply_patch: "🩹",
    create_directory: "📁",
    delete_file: "🗑️",
    read_file_info: "ℹ️",
    docker_shell: "🐳",
    read_excerpt: "📑",
    task_complete: "✅",
    hire_team_member: "🧑‍💼",
    assign_task: "📋",
    ask: "❓",
    tell: "💬",
    check_team_status: "📊",
    get_task_brief: "📝",
    wait_for_task_completions: "⏳",
  };
  return icons[toolName] || "🔧";
}

function getToolLabel(toolName: string): string {
  const labels: Record<string, string> = {
    read_file: "Read File",
    create_file: "Create File",
    list_dir: "List Directory",
    search_text: "Search Text",
    search_web: "Web Search",
    explore_code: "Explore Code",
    apply_patch: "Apply Patch",
    create_directory: "Create Directory",
    delete_file: "Delete File",
    read_file_info: "File Info",
    docker_shell: "Shell",
    read_excerpt: "Read Excerpt",
    task_complete: "Task Complete",
    hire_team_member: "Hire Team Member",
    assign_task: "Assign Task",
    ask: "Ask",
    tell: "Tell",
    check_team_status: "Check Team Status",
    get_task_brief: "Get Task Brief",
    wait_for_task_completions: "Waiting for Tasks",
  };
  return labels[toolName] || toolName;
}

/** One-line summary shown in the header next to the tool name */
function getToolSummary(toolName: string, args: any): string {
  switch (toolName) {
    case "read_file":
      return args.filePath || args.path || "";
    case "create_file":
      return args.filePath || args.path || "";
    case "list_dir":
      return args.dirPath || args.path || "";
    case "search_text":
      return `"${args.pattern || args.query || ""}"${args.dirPath ? ` in ${args.dirPath}` : ""}`;
    case "search_web":
      return `"${args.query || ""}"`;
    case "explore_code":
      return args.query || args.symbol || "";
    case "apply_patch":
      return args.filePath || args.path || "";
    case "read_excerpt":
      return args.filePath || args.path || "";
    case "create_directory":
      return args.dirPath || args.path || "";
    case "delete_file":
      return args.filePath || args.path || "";
    case "docker_shell":
      return truncate(args.command || "", 60);
    case "task_complete":
      return truncate(args.summary || "", 80);
    case "hire_team_member":
      return args.role || "";
    case "assign_task":
      return `${args.assignee || ""}: ${truncate(args.title || "", 50)}`;
    case "ask":
      return `→ ${args.to || ""}: ${truncate(args.question || "", 50)}`;
    case "tell":
      return `→ ${args.to || ""}: ${truncate(args.message || "", 50)}`;
    default:
      return "";
  }
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max) + "…" : s;
}

// ─── Result renderer dispatch ────────────────────────────────────────────────

interface ToolResultRendererProps {
  toolName: string;
  args: any;
  result: any;
  isError: boolean;
}

function ToolResultRenderer({
  toolName,
  args,
  result,
  isError,
}: ToolResultRendererProps) {
  if (isError) {
    return (
      <div className="tool-error-result">
        <strong>Error:</strong>{" "}
        {typeof result === "string" ? result : JSON.stringify(result)}
      </div>
    );
  }

  switch (toolName) {
    case "read_file":
      return <ReadFileResult args={args} result={result} />;
    case "create_file":
      return <CreateFileResult args={args} result={result} />;
    case "list_dir":
      return <ListDirResult args={args} result={result} />;
    case "search_text":
      return <SearchTextResult args={args} result={result} />;
    case "search_web":
      return <SearchWebResult result={result} />;
    case "task_complete":
      return <TaskCompleteResult args={args} />;
    case "hire_team_member":
      return <SimpleStringResult result={result} />;
    case "assign_task":
      return <AssignTaskResult args={args} result={result} />;
    case "ask":
      return <AskResult args={args} />;
    case "tell":
      return <TellResult args={args} result={result} />;
    case "apply_patch":
      return <ApplyPatchResult args={args} result={result} />;
    case "docker_shell":
      return <DockerShellResult args={args} result={result} />;
    case "read_excerpt":
      return <ReadFileResult args={args} result={result} />;
    default:
      return <DefaultResult result={result} />;
  }
}

// ─── Specialized renderers ───────────────────────────────────────────────────

function ReadFileResult({ args, result }: { args: any; result: any }) {
  const filePath = args?.filePath || args?.path || "unknown";
  const fileContents = extractFileContents(result);

  return (
    <div className="tool-result-read-file">
      <div className="tool-result-file-path">{filePath}</div>
      {fileContents !== null ? (
        <CodeBlock
          code={fileContents}
          language={langFromFilePath(filePath)}
          className="tool-result-code"
        />
      ) : (
        <DefaultResult result={result} />
      )}
    </div>
  );
}

function CreateFileResult({ args, result }: { args: any; result: any }) {
  const filePath = args?.filePath || args?.path || "unknown";
  const contents = args?.contents;
  const resultInfo = extractFileContents(result);
  // result from create_file is like { bytesWritten: N, created: true, filePath: "..." }
  const meta =
    typeof result === "object" && result !== null
      ? result
      : tryParse(typeof result === "string" ? result : null);

  return (
    <div className="tool-result-create-file">
      <div className="tool-result-file-path">
        {filePath}
        {meta?.bytesWritten && (
          <span className="tool-result-meta"> ({meta.bytesWritten} bytes)</span>
        )}
        {meta?.created && (
          <span className="tool-result-badge tool-result-badge-created">
            created
          </span>
        )}
      </div>
      {contents ? (
        <CodeBlock
          code={contents}
          language={langFromFilePath(filePath)}
          className="tool-result-code"
        />
      ) : resultInfo ? (
        <CodeBlock
          code={resultInfo}
          language={langFromFilePath(filePath)}
          className="tool-result-code"
        />
      ) : null}
    </div>
  );
}

function ListDirResult({ args, result }: { args: any; result: any }) {
  const dirPath = args?.dirPath || args?.path || "";

  // Parse the entries from the result
  let entries: Array<{ entryType: string; path: string; size?: number }> = [];
  if (result && typeof result === "object") {
    if (result.entries) {
      entries = result.entries;
    }
  }

  if (entries.length === 0) {
    return <DefaultResult result={result} />;
  }

  // Build a simple tree structure
  return (
    <div className="tool-result-list-dir">
      <div className="tool-result-file-path">
        {dirPath}
        <span className="tool-result-meta"> ({entries.length} entries)</span>
      </div>
      <div className="dir-tree">
        {entries.map((entry, i) => (
          <div
            key={i}
            className={`dir-tree-entry dir-tree-entry-${entry.entryType}`}
            style={{ paddingLeft: `${getDepth(entry.path) * 16}px` }}
          >
            <span className="dir-tree-icon">
              {entry.entryType === "dir" ? "📁" : "📄"}
            </span>
            <span className="dir-tree-name">{getBaseName(entry.path)}</span>
            {entry.size != null && (
              <span className="dir-tree-size">{formatSize(entry.size)}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function SearchTextResult({ args, result }: { args: any; result: any }) {
  const pattern = args?.pattern || args?.query || "";
  const dirPath = args?.dirPath || "";

  // Try to parse structured matches from the result
  let matches: Array<{
    filePath: string;
    line: number;
    column: number;
    text: string;
  }> = [];
  if (result && typeof result === "object" && Array.isArray(result.matches)) {
    matches = result.matches;
  }

  return (
    <div className="tool-result-search-text">
      <div className="tool-result-search-header">
        Search: <code>{pattern}</code>
        {dirPath && (
          <>
            {" "}
            in <code>{dirPath}</code>
          </>
        )}
        {matches.length > 0 && (
          <span className="tool-result-meta">
            {" "}
            — {matches.length} match{matches.length !== 1 ? "es" : ""}
            {result?.truncated ? " (truncated)" : ""}
          </span>
        )}
      </div>
      {matches.length > 0 ? (
        <div className="search-text-matches">
          {matches.map((m, i) => (
            <div key={i} className="search-text-match">
              <span className="search-text-location">
                {m.filePath}{" "}
                <span className="search-text-linecol">
                  {m.line}:{m.column}
                </span>
              </span>
              <pre className="search-text-line">
                <code>{m.text}</code>
              </pre>
            </div>
          ))}
        </div>
      ) : (
        <CodeBlock
          code={
            typeof result === "string"
              ? result
              : JSON.stringify(result, null, 2)
          }
          language="text"
          className="tool-result-code"
        />
      )}
    </div>
  );
}

function SearchWebResult({ result }: { result: any }) {
  if (!result || typeof result !== "object") {
    return <DefaultResult result={result} />;
  }

  const searchResults: Array<{
    url: string;
    title: string;
    content: string;
    score?: number;
  }> = result.results || [];

  if (searchResults.length === 0) {
    return <DefaultResult result={result} />;
  }

  return (
    <div className="tool-result-search-web">
      {searchResults.map((r, i) => (
        <div key={i} className="search-web-item">
          <div className="search-web-title">{r.title}</div>
          <div className="search-web-url">{r.url}</div>
          <div className="search-web-snippet">
            {truncate(r.content || "", 300)}
          </div>
        </div>
      ))}
    </div>
  );
}

function TaskCompleteResult({ args }: { args: any }) {
  const summary = args?.summary || "";
  const result = args?.result;

  return (
    <div className="tool-result-task-complete">
      <div className="task-complete-summary">{summary}</div>
      {result && (
        <details className="tool-params-details">
          <summary className="tool-params-summary">Details</summary>
          <CodeBlock
            code={JSON.stringify(result, null, 2)}
            language="json"
            className="tool-params-json"
          />
        </details>
      )}
    </div>
  );
}

function AssignTaskResult({ args, result }: { args: any; result: any }) {
  return (
    <div className="tool-result-assign-task">
      <div className="assign-task-row">
        <strong>{args?.assignee}</strong>: {args?.title}
      </div>
      {args?.brief && (
        <details className="tool-params-details">
          <summary className="tool-params-summary">Task brief</summary>
          <div className="assign-task-brief">{args.brief}</div>
        </details>
      )}
      {result && typeof result === "object" && result.status && (
        <div className="tool-result-meta">
          Status: {result.status}
          {result.message &&
            ` — ${typeof result.message === "string" ? result.message : ""}`}
        </div>
      )}
    </div>
  );
}

function AskResult({ args }: { args: any }) {
  return (
    <div className="tool-result-message">
      <div className="message-direction">
        → <strong>{args?.to}</strong>
      </div>
      <div className="message-body">{args?.question}</div>
    </div>
  );
}

function TellResult({ args, result }: { args: any; result: any }) {
  return (
    <div className="tool-result-message">
      <div className="message-direction">
        → <strong>{args?.to}</strong>
        {args?.inReplyTo && (
          <span className="tool-result-meta"> (reply to {args.inReplyTo})</span>
        )}
      </div>
      <div className="message-body">{args?.message}</div>
      {result && typeof result === "object" && result.success === false && (
        <div className="tool-error-result">Send failed</div>
      )}
    </div>
  );
}

function ApplyPatchResult({ args, result }: { args: any; result: any }) {
  const filePath = args?.filePath || args?.path || "";
  const patch = args?.patch || args?.diff || "";
  const text =
    typeof result === "string"
      ? result
      : extractFileContents(result) ||
        (typeof result === "object"
          ? JSON.stringify(result, null, 2)
          : String(result ?? ""));

  return (
    <div className="tool-result-apply-patch">
      <div className="tool-result-file-path">{filePath}</div>
      {patch && (
        <CodeBlock
          code={patch}
          language="diff"
          className="tool-result-code tool-result-diff"
        />
      )}
      {text && <div className="tool-result-meta">{truncate(text, 200)}</div>}
    </div>
  );
}

function DockerShellResult({ args, result }: { args: any; result: any }) {
  const command = args?.command || "";
  const output =
    typeof result === "string"
      ? result
      : extractFileContents(result) ||
        (typeof result === "object"
          ? JSON.stringify(result, null, 2)
          : String(result ?? ""));

  return (
    <div className="tool-result-docker-shell">
      <CodeBlock
        code={`$ ${command}`}
        language="bash"
        className="tool-result-code tool-result-command"
      />
      {output && (
        <CodeBlock code={output} language="text" className="tool-result-code" />
      )}
    </div>
  );
}

function SimpleStringResult({ result }: { result: any }) {
  const text = typeof result === "string" ? result : JSON.stringify(result);
  return <div className="tool-result-simple">{text}</div>;
}

function DefaultResult({ result }: { result: any }) {
  if (result == null) return null;
  const text =
    typeof result === "string" ? result : JSON.stringify(result, null, 2);
  const lang = typeof result === "object" ? "json" : "text";
  return (
    <CodeBlock
      code={text}
      language={lang}
      className="tool-result-code tool-result-default"
    />
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Extract the actual file contents from an MCP read_file / create_file result.
 * The MCP result is usually: { contents: "<file text>", filePath: "...", size: N }
 * already unwrapped from the content array by unwrapMcpResult.
 */
function extractFileContents(result: any): string | null {
  if (typeof result === "string") return result;
  if (!result || typeof result !== "object") return null;
  // read_file result: { contents: "...", filePath: "...", size: N }
  if (typeof result.contents === "string") return result.contents;
  // Sometimes the text is the result directly
  if (typeof result.text === "string") return result.text;
  return null;
}

function getDepth(filePath: string): number {
  return filePath.split("/").length - 1;
}

function getBaseName(filePath: string): string {
  const parts = filePath.split("/");
  return parts[parts.length - 1];
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
