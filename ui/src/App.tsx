// Main App component with simple state-based routing

import React, { useState } from "react";
import { CapnWebProvider, useConnectionState } from "./api-client";
import { ProjectList } from "./components/ProjectList";
import { ProjectView } from "./components/ProjectView";
import { SettingsView } from "./components/SettingsView";
import { CreateProjectView } from "./components/CreateProjectView";
import "./styles.css";

type Route =
  | { view: "projects" }
  | { view: "project"; projectId: string }
  | { view: "settings" }
  | { view: "create-project" };

function ConnectionStatus() {
  const state = useConnectionState();

  if (state.status === "connected") {
    return null;
  }

  return (
    <div className="connection-status" data-status={state.status}>
      {state.status === "connecting" && <span>⟳ Connecting...</span>}
      {state.status === "reconnecting" && (
        <span>⟳ Reconnecting (attempt {state.attempt})...</span>
      )}
      {state.status === "disconnected" && (
        <span>⚠ Disconnected{state.reason ? `: ${state.reason}` : ""}</span>
      )}
      {state.status === "closed" && <span>⚠ Connection closed</span>}
    </div>
  );
}

function AppContent() {
  const [route, setRoute] = useState<Route>({ view: "projects" });

  return (
    <div className="app-container">
      <ConnectionStatus />

      <div className="app-layout">
        {/* Left rail */}
        <aside className="left-rail">
          <div className="rail-header">
            <h1 className="app-title">Waterfell</h1>
            <p className="app-subtitle">Big Boss UI</p>
          </div>

          <ProjectList
            activeProjectId={
              route.view === "project" ? route.projectId : undefined
            }
            onSelectProject={(projectId) =>
              setRoute({ view: "project", projectId })
            }
          />

          <div className="rail-footer">
            <button
              className="nav-button"
              onClick={() => setRoute({ view: "settings" })}
              data-active={route.view === "settings"}
            >
              ⚙ Settings
            </button>

            <button
              className="nav-button create-project-button"
              onClick={() => setRoute({ view: "create-project" })}
            >
              + New Project
            </button>
          </div>
        </aside>

        {/* Main content */}
        <main className="main-content">
          {route.view === "projects" && (
            <div className="welcome-view">
              <h2>Welcome to Waterfell</h2>
              <p>Select a project from the list or create a new one.</p>
            </div>
          )}

          {route.view === "project" && (
            <ProjectView projectId={route.projectId} />
          )}

          {route.view === "settings" && <SettingsView />}

          {route.view === "create-project" && (
            <CreateProjectView
              onCreated={(projectId) =>
                setRoute({ view: "project", projectId })
              }
              onCancel={() => setRoute({ view: "projects" })}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export function App() {
  return (
    <CapnWebProvider>
      <AppContent />
    </CapnWebProvider>
  );
}
