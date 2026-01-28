// PendingMessages component - displays pending asks for Big Boss

import { Suspense, useState } from "react";
import { useCapnWeb, useCapnWebApi } from "../api-client";
import { triggerRefresh } from "../State";
import type { PendingMessage } from "../../../src/api-types";

interface PendingMessagesProps {
  projectId: string;
}

function PendingMessagesContent({ projectId }: PendingMessagesProps) {
  const api = useCapnWebApi();
  const messages = useCapnWeb<PendingMessage[]>(
    (api: any) => api.getPendingMessages(projectId),
    [projectId],
  );

  const [expandedMessage, setExpandedMessage] = useState<string | null>(null);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({});

  if (!messages || messages.length === 0) {
    return null;
  }

  const handleViewMessage = async (messageId: string) => {
    if (expandedMessage === messageId) {
      setExpandedMessage(null);
    } else {
      setExpandedMessage(messageId);
    }
  };

  const handleReply = async (messageId: string) => {
    const reply = replyText[messageId];
    if (!reply || !reply.trim()) {
      alert("Please enter a reply");
      return;
    }

    setLoading({ ...loading, [messageId]: true });

    try {
      await api.replyToMessage(projectId, messageId, reply);
      // Clear the reply text and collapse
      setReplyText({ ...replyText, [messageId]: "" });
      setExpandedMessage(null);
      // Trigger data refresh
      triggerRefresh();
    } catch (error: any) {
      alert(`Error sending reply: ${error.message}`);
    } finally {
      setLoading({ ...loading, [messageId]: false });
    }
  };

  return (
    <div className="pending-messages">
      <h3>⚠ Pending Questions ({messages.length})</h3>
      {messages.map((message: PendingMessage) => (
        <div key={message.id} className="message-card">
          <div className="message-header">
            <span className="message-from">From: {message.from}</span>
            <span className="message-time">
              {new Date(message.created_at).toLocaleString()}
            </span>
          </div>
          <div className="message-preview">{message.preview}</div>
          <div className="message-actions">
            <button onClick={() => handleViewMessage(message.id)}>
              {expandedMessage === message.id
                ? "▼ Hide"
                : "▶ View Full Message"}
            </button>
          </div>

          {expandedMessage === message.id && (
            <MessageDetail
              projectId={projectId}
              messageId={message.id}
              replyText={replyText[message.id] || ""}
              onReplyChange={(text) =>
                setReplyText({ ...replyText, [message.id]: text })
              }
              onSend={() => handleReply(message.id)}
              loading={loading[message.id]}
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
  loading?: boolean;
}

function MessageDetail({
  projectId,
  messageId,
  replyText,
  onReplyChange,
  onSend,
  loading,
}: MessageDetailProps) {
  const content = useCapnWeb<string>(
    (api: any) => api.getMessageContent(projectId, messageId),
    [projectId, messageId],
  );

  if (!content) {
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

export function PendingMessages({ projectId }: PendingMessagesProps) {
  return (
    <Suspense fallback={<div className="loading">Loading messages...</div>}>
      <PendingMessagesContent projectId={projectId} />
    </Suspense>
  );
}
