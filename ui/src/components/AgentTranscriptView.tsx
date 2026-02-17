// AgentTranscriptView component - displays structured agent transcripts with real-time updates

import React, { useMemo, useEffect, useRef, useCallback } from "react";
import { getCapnWebStub } from "../api-client";
import {
  useSelector,
  setTranscriptMetadata,
  setTranscriptContent,
} from "../State";
import type { TranscriptEntry } from "../../../src/api-types";
import { ToolCallCard } from "./ToolCallCard";

interface AgentTranscriptViewProps {
  projectId: string;
  agentName: string;
  day: number;
}

export function AgentTranscriptView({
  projectId,
  agentName,
  day,
}: AgentTranscriptViewProps) {
  // Get transcript metadata from global state (updated via WebSocket)
  const transcriptMetadata = useSelector(
    (state) => state.transcripts[projectId]?.[agentName]?.[day],
  );

  // Get content that's already loaded
  const loadedContent = useSelector(
    (state) => state.transcriptContent[projectId]?.[agentName]?.[day] || {},
  );

  // Fetch transcript metadata if not already in state
  useEffect(() => {
    if (!transcriptMetadata) {
      const api = getCapnWebStub();
      api
        .getTranscriptMetadata(projectId, agentName, day)
        .then((metadata) => {
          if (metadata) {
            setTranscriptMetadata(projectId, agentName, day, metadata);
          }
        })
        .catch((error) => {
          console.error("Failed to load transcript metadata:", error);
        });
    }
  }, [projectId, agentName, day, transcriptMetadata]);

  // Determine which content files we need to fetch
  const missingContentFiles = useMemo(() => {
    if (!transcriptMetadata) return [];
    return transcriptMetadata.entries
      .map((e) => e.content_file)
      .filter((file) => !loadedContent[file]);
  }, [transcriptMetadata, loadedContent]);

  // Fetch missing content files imperatively (no Suspense)
  const fetchingRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (missingContentFiles.length === 0) return;

    // Filter out files we're already fetching
    const toFetch = missingContentFiles.filter(
      (f) => !fetchingRef.current.has(f),
    );
    if (toFetch.length === 0) return;

    // Mark as in-flight
    for (const f of toFetch) fetchingRef.current.add(f);

    const api = getCapnWebStub();
    api
      .getTranscriptContent(projectId, agentName, day, toFetch)
      .then((content) => {
        if (content && Object.keys(content).length > 0) {
          setTranscriptContent(projectId, agentName, day, content);
        }
      })
      .catch((error) => {
        console.error("Failed to load transcript content:", error);
      })
      .finally(() => {
        for (const f of toFetch) fetchingRef.current.delete(f);
      });
  }, [missingContentFiles, projectId, agentName, day]);

  if (!transcriptMetadata) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">📝</div>
        <h3>No transcript available yet</h3>
        <p>
          {agentName} hasn't started day {day} yet
        </p>
      </div>
    );
  }

  return (
    <AgentTranscriptContent
      transcriptMetadata={transcriptMetadata}
      loadedContent={loadedContent}
      agentName={agentName}
      day={day}
    />
  );
}

// ─── Display item grouping ───────────────────────────────────────────────────

/** A display item is either a standalone entry or a paired tool_call + tool_result */
type DisplayItem =
  | { kind: "entry"; entry: TranscriptEntry }
  | {
      kind: "tool_pair";
      callEntry: TranscriptEntry;
      resultEntry: TranscriptEntry | null;
    };

/**
 * Group consecutive tool_call + tool_result pairs into single display items.
 * All other entry types remain standalone.
 */
function groupEntries(entries: TranscriptEntry[]): DisplayItem[] {
  const items: DisplayItem[] = [];
  let i = 0;
  while (i < entries.length) {
    const entry = entries[i];
    if (entry.type === "tool_call") {
      // Look ahead for a matching tool_result
      const next = entries[i + 1];
      if (next && next.type === "tool_result") {
        items.push({ kind: "tool_pair", callEntry: entry, resultEntry: next });
        i += 2;
      } else {
        // tool_call without a result yet (still running)
        items.push({ kind: "tool_pair", callEntry: entry, resultEntry: null });
        i += 1;
      }
    } else if (entry.type === "tool_result") {
      // Orphan tool_result (shouldn't normally happen) — show as standalone
      items.push({ kind: "entry", entry });
      i += 1;
    } else {
      items.push({ kind: "entry", entry });
      i += 1;
    }
  }
  return items;
}

// ─── Main transcript content ─────────────────────────────────────────────────

interface AgentTranscriptContentProps {
  transcriptMetadata: any;
  loadedContent: Record<string, string>;
  agentName: string;
  day: number;
}

function AgentTranscriptContent({
  transcriptMetadata,
  loadedContent,
  agentName,
  day,
}: AgentTranscriptContentProps) {
  const entriesEndRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const prevEntryCountRef = useRef(0);

  // Auto-scroll to bottom when new entries appear, but only if already near bottom
  const isNearBottom = useCallback(() => {
    const container = containerRef.current;
    if (!container) return true;
    const threshold = 150;
    return (
      container.scrollHeight - container.scrollTop - container.clientHeight <
      threshold
    );
  }, []);

  useEffect(() => {
    const entryCount = transcriptMetadata.entries.length;
    if (entryCount > prevEntryCountRef.current) {
      if (isNearBottom()) {
        entriesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }
    }
    prevEntryCountRef.current = entryCount;
  }, [transcriptMetadata.entries.length, isNearBottom]);

  const displayItems = useMemo(
    () => groupEntries(transcriptMetadata.entries),
    [transcriptMetadata.entries],
  );

  return (
    <div className="agent-transcript" ref={containerRef}>
      <div className="transcript-header">
        <h2>
          {agentName} - Day {day}
        </h2>
        <div className="transcript-meta">
          <span>
            Started: {new Date(transcriptMetadata.started_at).toLocaleString()}
          </span>
          {transcriptMetadata.completed_at && (
            <span>
              Completed:{" "}
              {new Date(transcriptMetadata.completed_at).toLocaleString()}
            </span>
          )}
          <span>{transcriptMetadata.entries.length} entries</span>
        </div>
      </div>

      <div className="transcript-entries">
        {displayItems.map((item, index) => {
          if (item.kind === "tool_pair") {
            return (
              <ToolCallCard
                key={index}
                callEntry={item.callEntry}
                resultEntry={item.resultEntry}
                callContent={loadedContent[item.callEntry.content_file]}
                resultContent={
                  item.resultEntry
                    ? loadedContent[item.resultEntry.content_file]
                    : undefined
                }
              />
            );
          }
          return (
            <TranscriptEntryRow
              key={index}
              entry={item.entry}
              content={loadedContent[item.entry.content_file]}
            />
          );
        })}
        <div ref={entriesEndRef} />
      </div>

      {!transcriptMetadata.completed_at && (
        <div className="transcript-in-progress">
          <span className="pulse-indicator">●</span> Agent is still working...
        </div>
      )}
    </div>
  );
}

// ─── Standalone entry row (non-tool entries) ─────────────────────────────────

interface TranscriptEntryRowProps {
  entry: TranscriptEntry;
  content: string | undefined;
}

function TranscriptEntryRow({ entry, content }: TranscriptEntryRowProps) {
  const timestamp = new Date(entry.timestamp).toLocaleTimeString();

  const getEntryClassName = () => {
    switch (entry.type) {
      case "user":
        return "entry entry-user";
      case "assistant_text":
        return "entry entry-assistant";
      case "assistant_thinking":
        return "entry entry-thinking";
      case "tool_result":
        return "entry entry-tool-result";
      case "error":
        return "entry entry-error";
      default:
        return "entry";
    }
  };

  const getEntryIcon = () => {
    switch (entry.type) {
      case "user":
        return "👤";
      case "assistant_text":
        return "🤖";
      case "assistant_thinking":
        return "💭";
      case "tool_result":
        return "📊";
      case "error":
        return "❌";
      default:
        return "📝";
    }
  };

  const getEntryLabel = () => {
    switch (entry.type) {
      case "user":
        return "User";
      case "assistant_text":
        return "Assistant";
      case "assistant_thinking":
        return "Thinking";
      case "tool_result":
        return entry.tool_name ? `Result: ${entry.tool_name}` : "Tool Result";
      case "error":
        return "Error";
      default:
        return "Unknown";
    }
  };

  return (
    <div className={getEntryClassName()}>
      <div className="entry-header">
        <span className="entry-icon">{getEntryIcon()}</span>
        <span className="entry-label">{getEntryLabel()}</span>
        <span className="entry-timestamp">{timestamp}</span>
        {entry.turn && <span className="entry-turn">Turn {entry.turn}</span>}
      </div>
      <div className="entry-content">
        {content ? (
          <MarkdownContent content={content} />
        ) : (
          <div className="loading-inline">Loading…</div>
        )}
      </div>
    </div>
  );
}

// ─── Markdown renderer ───────────────────────────────────────────────────────

interface MarkdownContentProps {
  content: string;
}

function MarkdownContent({ content }: MarkdownContentProps) {
  const lines = content.split("\n");
  const elements: React.ReactNode[] = [];
  let currentPre: string[] = [];
  let inCodeBlock = false;
  let codeBlockLang = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Code blocks
    if (line.startsWith("```")) {
      if (inCodeBlock) {
        elements.push(
          <pre key={i} className={`code-block lang-${codeBlockLang}`}>
            <code>{currentPre.join("\n")}</code>
          </pre>,
        );
        currentPre = [];
        inCodeBlock = false;
        codeBlockLang = "";
      } else {
        inCodeBlock = true;
        codeBlockLang = line.substring(3).trim();
      }
      continue;
    }

    if (inCodeBlock) {
      currentPre.push(line);
      continue;
    }

    // Headers
    if (line.startsWith("### ")) {
      elements.push(<h3 key={i}>{line.substring(4)}</h3>);
    } else if (line.startsWith("## ")) {
      elements.push(<h2 key={i}>{line.substring(3)}</h2>);
    } else if (line.startsWith("# ")) {
      elements.push(<h1 key={i}>{line.substring(2)}</h1>);
    }
    // Bold text
    else if (line.includes("**")) {
      const parts = line.split("**");
      const formatted = parts.map((part, idx) =>
        idx % 2 === 1 ? <strong key={idx}>{part}</strong> : part,
      );
      elements.push(<p key={i}>{formatted}</p>);
    }
    // Inline code
    else if (line.includes("`") && !line.startsWith("```")) {
      const parts = line.split("`");
      const formatted = parts.map((part, idx) =>
        idx % 2 === 1 ? <code key={idx}>{part}</code> : part,
      );
      elements.push(<p key={i}>{formatted}</p>);
    }
    // Lists
    else if (line.match(/^[\s]*[-*]\s+/)) {
      const indent = line.match(/^(\s*)/)?.[1].length || 0;
      const text = line.replace(/^[\s]*[-*]\s+/, "");
      elements.push(
        <div
          key={i}
          className="list-item"
          style={{ marginLeft: `${indent * 8}px` }}
        >
          • {text}
        </div>,
      );
    }
    // Numbered lists
    else if (line.match(/^[\s]*\d+\.\s+/)) {
      const indent = line.match(/^(\s*)/)?.[1].length || 0;
      const number = line.match(/^[\s]*(\d+)\./)?.[1];
      const text = line.replace(/^[\s]*\d+\.\s+/, "");
      elements.push(
        <div
          key={i}
          className="list-item"
          style={{ marginLeft: `${indent * 8}px` }}
        >
          {number}. {text}
        </div>,
      );
    }
    // Empty lines
    else if (line.trim() === "") {
      elements.push(<br key={i} />);
    }
    // Regular text
    else {
      elements.push(<p key={i}>{line}</p>);
    }
  }

  // Handle unclosed code block
  if (inCodeBlock && currentPre.length > 0) {
    elements.push(
      <pre key="final" className={`code-block lang-${codeBlockLang}`}>
        <code>{currentPre.join("\n")}</code>
      </pre>,
    );
  }

  return <>{elements}</>;
}
