// AgentDayLog component - displays an agent's day log

import React from "react";
import { useCapnWeb } from "../api-client";

interface AgentDayLogProps {
  projectId: string;
  agentName: string;
  day: number;
}

export function AgentDayLog({ projectId, agentName, day }: AgentDayLogProps) {
  const logContent = useCapnWeb<string>(
    (api: any) => api.getAgentDayLog(projectId, agentName, day),
    [projectId, agentName, day],
  );

  if (!logContent) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">📝</div>
        <h3>No log available yet</h3>
        <p>
          {agentName} hasn't started day {day} yet
        </p>
      </div>
    );
  }

  // Simple markdown-like rendering
  return (
    <div className="agent-day-log">
      <MarkdownContent content={logContent} />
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

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Code blocks
    if (line.startsWith("```")) {
      if (inCodeBlock) {
        elements.push(
          <pre key={i}>
            <code>{currentPre.join("\n")}</code>
          </pre>,
        );
        currentPre = [];
        inCodeBlock = false;
      } else {
        inCodeBlock = true;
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
    // Lists
    else if (line.match(/^[\s]*[-*]\s+/)) {
      const indent = line.match(/^(\s*)/)?.[1].length || 0;
      const content = line.replace(/^[\s]*[-*]\s+/, "");
      elements.push(
        <div key={i} style={{ marginLeft: `${indent * 8}px` }}>
          • {content}
        </div>,
      );
    }
    // Numbered lists
    else if (line.match(/^[\s]*\d+\.\s+/)) {
      const indent = line.match(/^(\s*)/)?.[1].length || 0;
      const content = line.replace(/^[\s]*\d+\.\s+/, "");
      elements.push(
        <div key={i} style={{ marginLeft: `${indent * 8}px` }}>
          {content}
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
      <pre key="final">
        <code>{currentPre.join("\n")}</code>
      </pre>,
    );
  }

  return <>{elements}</>;
}
