// Application state management using immersed-react

import { init } from "immersed-react";
import type { TranscriptMetadata } from "../../src/api-types";
import type { ProjectState } from "../../src/types";

// Define the application state type
export type AppState = {
  // Currently selected project ID
  selectedProjectId: string | null;

  // Refresh counter for forcing data refetches
  refreshCounter: number;

  // WebSocket connection status
  connectionStatus:
    | "connecting"
    | "connected"
    | "disconnected"
    | "reconnecting";

  // Project states indexed by projectId (pushed from server via onProjectStateUpdate)
  projectStates: Record<string, ProjectState>;

  // Transcript metadata indexed by: projectId -> agentName -> day -> metadata
  transcripts: Record<
    string,
    Record<string, Record<number, TranscriptMetadata>>
  >;

  // Transcript content files indexed by: projectId -> agentName -> day -> contentFile -> content
  transcriptContent: Record<
    string,
    Record<string, Record<number, Record<string, string>>>
  >;
};

// Initial state
const initialState: AppState = {
  selectedProjectId: null,
  refreshCounter: 0,
  connectionStatus: "connecting",
  projectStates: {},
  transcripts: {},
  transcriptContent: {},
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

export const setConnectionStatus = (status: AppState["connectionStatus"]) => {
  update((state) => {
    state.connectionStatus = status;
  });
};

// Project state updates (pushed from server)
export const setProjectState = (projectId: string, state: ProjectState) => {
  update((s) => {
    s.projectStates[projectId] = state;
  });
};

// Transcript state updates
export const setTranscriptMetadata = (
  projectId: string,
  agentName: string,
  day: number,
  metadata: TranscriptMetadata,
) => {
  update((state) => {
    if (!state.transcripts[projectId]) {
      state.transcripts[projectId] = {};
    }
    if (!state.transcripts[projectId][agentName]) {
      state.transcripts[projectId][agentName] = {};
    }
    state.transcripts[projectId][agentName][day] = metadata;
  });
};

export const setTranscriptContent = (
  projectId: string,
  agentName: string,
  day: number,
  contentFiles: Record<string, string>,
) => {
  update((state) => {
    if (!state.transcriptContent[projectId]) {
      state.transcriptContent[projectId] = {};
    }
    if (!state.transcriptContent[projectId][agentName]) {
      state.transcriptContent[projectId][agentName] = {};
    }
    if (!state.transcriptContent[projectId][agentName][day]) {
      state.transcriptContent[projectId][agentName][day] = {};
    }
    Object.assign(
      state.transcriptContent[projectId][agentName][day],
      contentFiles,
    );
  });
};
