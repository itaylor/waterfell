// Application state management using immersed-react

import { init } from "immersed-react";
import type { TranscriptMetadata } from "../../src/api-types";
import type { ProjectState } from "../../src/types";

// Define the application state type
export type AppState = {
  // Currently selected project ID
  selectedProjectId: string | null;

  // WebSocket connection status
  connectionStatus:
    | "connecting"
    | "connected"
    | "disconnected"
    | "reconnecting";

  // Ordered list of project IDs for the sidebar (populated on connect, updated on create)
  projectIds: string[];

  // Project states indexed by projectId (pushed from server via onProjectStateUpdate)
  projectStates: Record<string, ProjectState>;

  // Execution errors indexed by projectId (pushed from server on background phase failure)
  executionErrors: Record<string, string>;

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
  connectionStatus: "connecting",
  projectIds: [],
  projectStates: {},
  executionErrors: {},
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

export const setConnectionStatus = (status: AppState["connectionStatus"]) => {
  update((state) => {
    state.connectionStatus = status;
  });
};

// Called on connect: set the full ordered list of known project IDs
export const setProjectIds = (ids: string[]) => {
  update((state) => {
    // Add any IDs not already tracked (preserves order of first appearance)
    for (const id of ids) {
      if (!state.projectIds.includes(id)) {
        state.projectIds.push(id);
      }
    }
  });
};

// Called when a new project is created: append to the list
export const addProjectId = (projectId: string) => {
  update((state) => {
    if (!state.projectIds.includes(projectId)) {
      state.projectIds.push(projectId);
    }
  });
};

// Project state updates (pushed from server)
export const setProjectState = (projectId: string, state: ProjectState) => {
  update((s) => {
    s.projectStates[projectId] = state;
  });
};

// Execution error updates (pushed from server on background phase failure)
export const setExecutionError = (projectId: string, error: string) => {
  update((s) => {
    s.executionErrors[projectId] = error;
  });
};

export const clearExecutionError = (projectId: string) => {
  update((s) => {
    delete s.executionErrors[projectId];
  });
};

// Kept for any callers that haven't been updated yet
export const triggerRefresh = () => {};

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
