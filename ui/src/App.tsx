// Main App component using type-router-react and immersed

import { CapnWebProvider, useConnectionState } from "./api-client";
import { RouterProvider, ActiveView } from "./routes";
import { ProjectList } from "./components/ProjectList";
import "./styles.css";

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

          <ProjectList />
        </aside>

        {/* Main content */}
        <main className="main-content">
          <ActiveView />
        </main>
      </div>
    </div>
  );
}

export function App() {
  return (
    <CapnWebProvider>
      <RouterProvider>
        <AppContent />
      </RouterProvider>
    </CapnWebProvider>
  );
}
