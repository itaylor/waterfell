// AgentTranscriptView component - displays structured agent transcripts with real-time updates

import React, { useMemo, useEffect } from "react";
import { useCapnWeb, getCapnWebStub } from "../api-client";
import {
  useSelector,
  setTranscriptMetadata,
  setTranscriptContent,
} from "../State";
import type { TranscriptEntry } from "../../../src/api-types";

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
          setTranscriptMetadata(projectId, agentName, day, metadata);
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
      projectId={projectId}
      agentName={agentName}
      day={day}
      transcriptMetadata={transcriptMetadata}
      loadedContent={loadedContent}
      missingContentFiles={missingContentFiles}
    />
  );
}

interface AgentTranscriptContentProps {
  projectId: string;
  agentName: string;
  day: number;
  transcriptMetadata: any;
  loadedContent: Record<string, string>;
  missingContentFiles: string[];
}

function AgentTranscriptContent({
  projectId,
  agentName,
  day,
  transcriptMetadata,
  loadedContent,
  missingContentFiles,
}: AgentTranscriptContentProps) {
  // Always call the hook - React requires consistent hook calls
  // Pass empty array when no files to fetch
  const fetchedContent = useCapnWeb(
    "getTranscriptContent",
    projectId,
    agentName,
    day,
    missingContentFiles.length > 0 ? missingContentFiles : [],
  );

  // Cache fetched content in global state
  useEffect(() => {
    if (fetchedContent && Object.keys(fetchedContent).length > 0) {
      setTranscriptContent(projectId, agentName, day, fetchedContent);
    }
  }, [fetchedContent, projectId, agentName, day]);

  // Merge loaded content with newly fetched content
  const allContent: Record<string, string> = {
    ...loadedContent,
    ...(fetchedContent || {}),
  };

  return (
    <div className="agent-transcript">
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
        {transcriptMetadata.entries.map(
          (entry: TranscriptEntry, index: number) => (
            <TranscriptEntry
              key={index}
              entry={entry}
              content={allContent[entry.content_file]}
            />
          ),
        )}
      </div>

      {!transcriptMetadata.completed_at && (
        <div className="transcript-in-progress">
          <span className="pulse-indicator">●</span> Agent is still working...
        </div>
      )}
    </div>
  );
}

interface TranscriptEntryProps {
  entry: TranscriptEntry;
  content: string | undefined;
}

function TranscriptEntry({ entry, content }: TranscriptEntryProps) {
  const timestamp = new Date(entry.timestamp).toLocaleTimeString();

  const getEntryClassName = () => {
    switch (entry.type) {
      case "user":
        return "entry entry-user";
      case "assistant_text":
        return "entry entry-assistant";
      case "assistant_thinking":
        return "entry entry-thinking";
      case "tool_call":
        return "entry entry-tool-call";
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
      case "tool_call":
        return "🔧";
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
      case "tool_call":
        return entry.tool_name ? `Tool: ${entry.tool_name}` : "Tool Call";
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
          <div className="loading">Loading content...</div>
        )}
      </div>
    </div>
  );
}

interface MarkdownContentProps {
  content: string;
}

function MarkdownContent({ content }: MarkdownContentProps) {
  // Very basic markdown parsing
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
      const content = line.replace(/^[\s]*[-*]\s+/, "");
      elements.push(
        <div
          key={i}
          className="list-item"
          style={{ marginLeft: `${indent * 8}px` }}
        >
          • {content}
        </div>,
      );
    }
    // Numbered lists
    else if (line.match(/^[\s]*\d+\.\s+/)) {
      const indent = line.match(/^(\s*)/)?.[1].length || 0;
      const number = line.match(/^[\s]*(\d+)\./)?.[1];
      const content = line.replace(/^[\s]*\d+\.\s+/, "");
      elements.push(
        <div
          key={i}
          className="list-item"
          style={{ marginLeft: `${indent * 8}px` }}
        >
          {number}. {content}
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
