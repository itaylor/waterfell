// SettingsView component - application settings

import React from "react";
import { useNavigate } from "../routes";

export function SettingsView() {
  const navigate = useNavigate();

  return (
    <div className="settings-view">
      <h1>Settings</h1>

      <div className="settings-section">
        <h2>Workspace</h2>
        <div className="settings-item">
          <div>
            <div style={{ fontWeight: 500 }}>Git Repositories</div>
            <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>
              Manage repositories that agents can work on in projects
            </div>
          </div>
          <button
            className="primary-button"
            onClick={() => navigate("/workspace")}
          >
            Configure Workspace
          </button>
        </div>
        <div className="settings-item">
          <div>
            <div style={{ fontWeight: 500 }}>Workspace Root</div>
            <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>
              Location of Waterfell workspace
            </div>
          </div>
          <code>./</code>
        </div>
      </div>

      <div className="settings-section">
        <h2>Environment Configuration</h2>
        <div className="settings-item">
          <div>
            <div style={{ fontWeight: 500 }}>LLM Provider</div>
            <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>
              Currently configured via environment variables
            </div>
          </div>
          <code>OLLAMA_BASE_URL</code>
        </div>
        <div className="settings-item">
          <div>
            <div style={{ fontWeight: 500 }}>Model</div>
            <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>
              Default model for agent execution
            </div>
          </div>
          <code>OLLAMA_MODEL</code>
        </div>
      </div>

      <div className="settings-section">
        <h2>About</h2>
        <p style={{ color: "var(--text-secondary)" }}>
          Waterfell Big Boss UI v0.1.0
        </p>
        <p style={{ color: "var(--text-muted)", fontSize: "13px" }}>
          Agent-orchestrated waterfall development system
        </p>
      </div>
    </div>
  );
}
