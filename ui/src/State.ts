// Application state management using immersed-react

import { init } from "immersed-react";

// Define the application state type
export type AppState = {
  // Currently selected project ID
  selectedProjectId: string | null;

  // Refresh counter for forcing data refetches
  refreshCounter: number;

  // WebSocket connection status
  connectionStatus: "connecting" | "connected" | "disconnected" | "reconnecting";
};

// Initial state
const initialState: AppState = {
  selectedProjectId: null,
  refreshCounter: 0,
  connectionStatus: "connecting",
};

// Initialize immersed with our state type
const { useSelector, update, addListener, removeListener, enableDevTool } =
  init<AppState>(initialState);

// Enable Redux DevTools integration
if (typeof window !== "undefined") {
  enableDevTool();
}

// Export everything needed by the app
export { useSelector, update, addListener, removeListener };

// Helper functions for common state updates
export const setSelectedProject = (projectId: string | null) => {
  update((state) => {
    state.selectedProjectId = projectId;
  });
};

export const triggerRefresh = () => {
  update((state) => {
    state.refreshCounter++;
  });
};

export const setConnectionStatus = (
  status: AppState["connectionStatus"]
) => {
  update((state) => {
    state.connectionStatus = status;
  });
};
