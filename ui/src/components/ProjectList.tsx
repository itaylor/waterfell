// ProjectList component - displays list of projects in left rail with routing
// Derives data from global state (pushed via onProjectStateUpdate) instead of
// one-shot useCapnWeb, so the sidebar stays live without any manual refresh.

import { useSelector } from "../State";
import { Link, useParams, useRoute } from "../routes";
import type { ProjectState } from "../../../src/types";

function ProjectListContent() {
  const projectIds = useSelector((s) => s.projectIds);
  const projectStates = useSelector((s) => s.projectStates);

  const params = useParams();
  const currentProjectId = "projectId" in params ? params.projectId : null;

  if (projectIds.length === 0) {
    return (
      <div className="empty-state" style={{ padding: "40px 16px" }}>
        <div className="empty-state-icon">📋</div>
        <h3>No projects yet</h3>
        <p>Create your first project to get started</p>
      </div>
    );
  }

  return (
    <div className="project-list">
      {projectIds.map((projectId) => {
        const state = projectStates[projectId];
        if (!state) return null;
        return (
          <ProjectListItem
            key={projectId}
            state={state}
            isActive={projectId === currentProjectId}
          />
        );
      })}
    </div>
  );
}

interface ProjectListItemProps {
  state: ProjectState;
  isActive: boolean;
}

function ProjectListItem({ state, isActive }: ProjectListItemProps) {
  const pendingCount =
    state.messages?.filter((m) => m.to === "BigBoss" && m.status === "pending")
      .length ?? 0;
  const activeAgentCount = state.agents.filter(
    (a) => a.status === "active",
  ).length;

  return (
    <Link
      to="/project/:projectId"
      params={{ projectId: state.project_id }}
      className="project-list-item"
      data-active={isActive}
      style={{ textDecoration: "none" }}
    >
      <div className="project-name">
        <span>{state.project_name}</span>
        {pendingCount > 0 && (
          <span className="pending-badge">{pendingCount}</span>
        )}
      </div>
      <div className="project-meta">
        <div>Phase: {state.current_phase}</div>
        <div>
          {activeAgentCount} agent{activeAgentCount !== 1 ? "s" : ""}
        </div>
      </div>
    </Link>
  );
}

function RailFooter() {
  const route = useRoute();

  return (
    <div className="rail-footer">
      <Link
        to="/settings"
        className="nav-button"
        data-active={route.path === "/settings"}
      >
        ⚙ Settings
      </Link>

      <Link to="/create-project" className="nav-button create-project-button">
        + New Project
      </Link>
    </div>
  );
}

export function ProjectList() {
  return (
    <>
      <ProjectListContent />
      <RailFooter />
    </>
  );
}
