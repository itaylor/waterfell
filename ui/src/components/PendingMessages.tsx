// PendingMessages component - displays pending asks for Big Boss
// Uses useEffect + local state so it re-fetches automatically whenever the
// project state push updates the pending message count.

import { useState, useEffect } from "react";
import { getCapnWebStub } from "../api-client";
import { useSelector } from "../State";
import type { PendingMessage } from "../../../src/api-types";

interface PendingMessagesProps {
  projectId: string;
}

export function PendingMessages({ projectId }: PendingMessagesProps) {
  const [messages, setMessages] = useState<PendingMessage[]>([]);
  const [expandedMessage, setExpandedMessage] = useState<string | null>(null);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({});

  // Use the pending message count from pushed project state as the refetch trigger.
  // When the server pushes a state update after a reply, this count changes and
  // the effect re-runs to fetch the fresh list.
  const pendingCount = useSelector(
    (s) =>
      s.projectStates[projectId]?.messages?.filter(
        (m) => m.to === "BigBoss" && m.status === "pending",
      ).length ?? 0,
  );

  useEffect(() => {
    const api = getCapnWebStub();
    api
      .getPendingMessages(projectId)
      .then(setMessages)
      .catch((err: any) =>
        console.error("Failed to load pending messages:", err),
      );
  }, [projectId, pendingCount]);

  // Collapse expanded message if it disappears from the list after a reply
  useEffect(() => {
    if (expandedMessage && !messages.find((m) => m.id === expandedMessage)) {
      setExpandedMessage(null);
    }
  }, [messages, expandedMessage]);

  if (messages.length === 0) {
    return null;
  }

  const handleToggleExpand = (messageId: string) => {
    setExpandedMessage((prev) => (prev === messageId ? null : messageId));
  };

  const handleReply = async (messageId: string) => {
    const reply = replyText[messageId];
    if (!reply?.trim()) {
      alert("Please enter a reply");
      return;
    }

    setLoading((prev) => ({ ...prev, [messageId]: true }));
    try {
      const api = getCapnWebStub();
      await api.replyToMessage(projectId, messageId, reply);
      setReplyText((prev) => ({ ...prev, [messageId]: "" }));
      setExpandedMessage(null);
      // The pending count will drop when the server pushes the updated
      // project state, which will trigger a re-fetch above.
    } catch (err: any) {
      alert(`Error sending reply: ${err.message}`);
    } finally {
      setLoading((prev) => ({ ...prev, [messageId]: false }));
    }
  };

  return (
    <div className="pending-messages">
      <h3>⚠ Pending Questions ({messages.length})</h3>
      {messages.map((message) => (
        <div key={message.id} className="message-card">
          <div className="message-header">
            <span className="message-from">From: {message.from}</span>
            <span className="message-time">
              {new Date(message.created_at).toLocaleString()}
            </span>
          </div>
          <div className="message-preview">{message.preview}</div>
          <div className="message-actions">
            <button onClick={() => handleToggleExpand(message.id)}>
              {expandedMessage === message.id
                ? "▼ Hide"
                : "▶ View Full Message"}
            </button>
          </div>

          {expandedMessage === message.id && (
            <MessageDetail
              projectId={projectId}
              messageId={message.id}
              replyText={replyText[message.id] ?? ""}
              onReplyChange={(text) =>
                setReplyText((prev) => ({ ...prev, [message.id]: text }))
              }
              onSend={() => handleReply(message.id)}
              loading={loading[message.id] ?? false}
            />
          )}
        </div>
      ))}
    </div>
  );
}

interface MessageDetailProps {
  projectId: string;
  messageId: string;
  replyText: string;
  onReplyChange: (text: string) => void;
  onSend: () => void;
  loading: boolean;
}

function MessageDetail({
  projectId,
  messageId,
  replyText,
  onReplyChange,
  onSend,
  loading,
}: MessageDetailProps) {
  const [content, setContent] = useState<string | null>(null);

  useEffect(() => {
    const api = getCapnWebStub();
    api
      .getMessageContent(projectId, messageId)
      .then(setContent)
      .catch((err: any) =>
        console.error("Failed to load message content:", err),
      );
  }, [projectId, messageId]);

  if (content === null) {
    return <div className="loading">Loading message...</div>;
  }

  return (
    <div className="reply-dialog">
      <div className="message-full-content">
        <pre style={{ whiteSpace: "pre-wrap", fontSize: "13px" }}>
          {content}
        </pre>
      </div>
      <div className="reply-form">
        <label className="form-label">Your Reply:</label>
        <textarea
          className="form-textarea"
          value={replyText}
          onChange={(e) => onReplyChange(e.target.value)}
          placeholder="Type your response here..."
          disabled={loading}
        />
        <div className="form-actions">
          <button
            className="primary-button"
            onClick={onSend}
            disabled={loading || !replyText.trim()}
          >
            {loading ? "Sending..." : "Send Reply"}
          </button>
        </div>
      </div>
    </div>
  );
}
