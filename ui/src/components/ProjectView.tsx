// ProjectView component - displays project overview with routed tabs using react-aria-components

import React, { useEffect } from "react";
import { Button } from "react-aria-components";
import { getCapnWebStub } from "../api-client";
import { useParams, useNavigate, useRoute } from "../routes";
import type { ProjectState } from "../../../src/types";
import {
  useSelector,
  setProjectState,
  clearExecutionError,
  setProjectRunning,
} from "../State";
import { PendingMessages } from "./PendingMessages";
import { AgentTranscriptView } from "./AgentTranscriptView";
import { Tabs, TabList, Tab, TabPanel } from "react-aria-components";

export function ProjectView() {
  const params = useParams();
  const projectId = "projectId" in params ? params.projectId : "";

  if (!projectId) {
    return (
      <div className="error">
        <p>No project ID provided</p>
      </div>
    );
  }

  return <ProjectViewContent projectId={projectId} />;
}

interface ProjectViewContentProps {
  projectId: string;
}

function ProjectViewContent({ projectId }: ProjectViewContentProps) {
  // Read project state from global store (updated via server push)
  const state = useSelector((s) => s.projectStates[projectId]);

  const params = useParams();
  const navigate = useNavigate();
  // Determine selected tab from route
  const route = useRoute();

  // Fetch initial project state on mount (or when projectId changes)
  useEffect(() => {
    const api = getCapnWebStub();
    api
      .getProjectState(projectId)
      .then((s) => setProjectState(projectId, s))
      .catch((err: any) => console.error("Failed to load project state:", err));
  }, [projectId]);

  if (!state) {
    return <div className="loading">Loading project...</div>;
  }

  // Sort agents: Manager first, then by name
  const sortedAgents = [...state.agents].sort((a, b) => {
    if (a.role === "manager") return -1;
    if (b.role === "manager") return 1;
    return a.name.localeCompare(b.name);
  });

  const activeAgents = sortedAgents.filter((a) => a.status === "active");

  const selectedKey =
    "agentName" in params
      ? params.agentName
      : route.path === `/project/${projectId}/overview`
        ? "overview"
        : activeAgents.length > 0
          ? activeAgents[0].name
          : "overview";

  const handleSelectionChange = (key: React.Key) => {
    if (key === "overview") {
      navigate(`/project/:projectId/overview`, { projectId });
    } else {
      navigate(`/project/:projectId/agent/:agentName`, {
        projectId,
        agentName: key.toString(),
      });
    }
  };

  return (
    <div className="project-view">
      <div className="project-header">
        <h1 className="project-title">{state.project_name}</h1>
        <div className="project-status">
          <div className="status-item">
            <span>Phase:</span>
            <span className="phase-badge">{state.current_phase}</span>
          </div>
          <div className="status-item">
            <span>Agents:</span>
            <span>{activeAgents.length}</span>
          </div>
          <div className="status-item">
            <span>Tasks:</span>
            <span>{state.tasks?.length || 0}</span>
          </div>
        </div>
      </div>

      <Tabs
        className="tabs-container"
        selectedKey={selectedKey}
        onSelectionChange={handleSelectionChange}
      >
        <TabList className="tabs-list" aria-label="Project sections">
          <Tab id="overview" className="tab-button">
            Overview
          </Tab>
          {activeAgents.map((agent) => (
            <Tab key={agent.name} id={agent.name} className="tab-button">
              {agent.name} (Day {agent.day})
            </Tab>
          ))}
        </TabList>

        <TabPanel id="overview" className="tab-content">
          <OverviewTab projectId={projectId} state={state} />
        </TabPanel>

        {activeAgents.map((agent) => (
          <TabPanel key={agent.name} id={agent.name} className="tab-content">
            <AgentTranscriptView
              projectId={projectId}
              agentName={agent.name}
              day={agent.day}
            />
          </TabPanel>
        ))}
      </Tabs>
    </div>
  );
}

// ─── Phase execution controls ────────────────────────────────────────────────

interface PhaseControlsProps {
  projectId: string;
  state: ProjectState;
}

function PhaseControls({ projectId, state }: PhaseControlsProps) {
  const isRunning = useSelector((s) => !!s.runningProjects[projectId]);

  // A phase is "blocked" when the manager is waiting for a BigBoss reply
  const isBlocked =
    state.messages?.some((m) => m.to === "BigBoss" && m.status === "pending") ??
    false;

  // Any agent currently active (not waiting) means execution is in progress
  const hasActiveExecution = state.agents.some(
    (a) => a.status === "active" && !a.waiting_for_message_id,
  );

  // All phases complete
  const allPhasesComplete = state.phase_contracts.every(
    (pc) => pc.status === "complete" || pc.status === "skipped",
  );

  const currentPhaseContract = state.phase_contracts.find(
    (pc) => pc.phase === state.current_phase,
  );
  const currentPhaseActive = currentPhaseContract?.status === "active";

  const handleRunPhase = async () => {
    setProjectRunning(projectId);
    try {
      await getCapnWebStub().runPhase(projectId);
    } catch (err: any) {
      console.error("runPhase failed:", err);
      // Error will be surfaced via onExecutionError push; clear running state
      // optimistically so the button isn't stuck (the push will also clear it)
    }
  };

  const handleRunProject = async () => {
    setProjectRunning(projectId);
    try {
      await getCapnWebStub().runProject(projectId);
    } catch (err: any) {
      console.error("runProject failed:", err);
    }
  };

  if (allPhasesComplete) {
    return (
      <div className="phase-controls phase-controls--complete">
        <span className="phase-controls-icon">✓</span>
        <span>All phases complete</span>
      </div>
    );
  }

  const busy = isRunning || hasActiveExecution;

  return (
    <div className="phase-controls">
      <div className="phase-controls-status">
        {busy && (
          <span className="phase-running-indicator">
            <span className="pulse-indicator">●</span> Running…
          </span>
        )}
        {isBlocked && !busy && (
          <span className="phase-blocked-indicator">
            ⏸ Waiting for your reply
          </span>
        )}
        {!busy && !isBlocked && (
          <span className="phase-idle-indicator">
            Phase: <strong>{state.current_phase}</strong>
            {currentPhaseActive ? " (in progress)" : " (not started)"}
          </span>
        )}
      </div>
      <div className="phase-controls-buttons">
        <Button
          className="primary-button"
          onPress={handleRunPhase}
          isDisabled={busy || isBlocked}
        >
          Run Phase
        </Button>
        <Button
          className="secondary-button"
          onPress={handleRunProject}
          isDisabled={busy || isBlocked}
        >
          Run All Phases
        </Button>
      </div>
    </div>
  );
}

// ─── Overview tab ─────────────────────────────────────────────────────────────

interface OverviewTabProps {
  projectId: string;
  state: ProjectState;
}

function OverviewTab({ projectId, state }: OverviewTabProps) {
  const executionError = useSelector((s) => s.executionErrors[projectId]);

  return (
    <div>
      <PhaseControls projectId={projectId} state={state} />

      {executionError && (
        <div className="execution-error-banner">
          <span className="execution-error-icon">⚠</span>
          <span className="execution-error-message">
            Phase execution failed: {executionError}
          </span>
          <button
            className="execution-error-dismiss"
            onClick={() => clearExecutionError(projectId)}
          >
            ✕
          </button>
        </div>
      )}
      <PendingMessages projectId={projectId} />

      <div className="project-section">
        <h3>Project Information</h3>
        <div className="info-grid">
          <div className="info-item">
            <strong>Project ID:</strong> {state.project_id}
          </div>
          <div className="info-item">
            <strong>Created:</strong>{" "}
            {new Date(state.created_at).toLocaleString()}
          </div>
          <div className="info-item">
            <strong>Current Phase:</strong> {state.current_phase}
          </div>
          <div className="info-item">
            <strong>Branch:</strong> {state.project_branch}
          </div>
        </div>
      </div>

      <div className="project-section">
        <h3>
          Active Agents (
          {state.agents.filter((a: any) => a.status === "active").length})
        </h3>
        <div className="agents-list">
          {state.agents
            .filter((a: any) => a.status === "active")
            .map((agent: any) => (
              <div key={agent.name} className="agent-card">
                <div className="agent-name">
                  {agent.name}
                  {agent.waiting_for_message_id && (
                    <span className="waiting-badge">⏸ Waiting</span>
                  )}
                </div>
                <div className="agent-meta">
                  <div>Role: {agent.role}</div>
                  <div>Day: {agent.day}</div>
                  {agent.current_task_id && (
                    <div>Task: {agent.current_task_id}</div>
                  )}
                </div>
              </div>
            ))}
        </div>
      </div>

      <div className="project-section">
        <h3>Tasks ({state.tasks?.length || 0})</h3>
        <div className="tasks-list">
          {state.tasks?.map((task: any) => (
            <div key={task.id} className="task-card">
              <div className="task-header">
                <span className="task-id">{task.id}</span>
                <span className="task-status" data-status={task.status}>
                  {task.status}
                </span>
              </div>
              <div className="task-title">{task.title}</div>
              <div className="task-meta">
                <div>Assignee: {task.assignee || "Unassigned"}</div>
                <div>Phase: {task.phase}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
