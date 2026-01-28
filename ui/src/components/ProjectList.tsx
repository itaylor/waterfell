// ProjectList component - displays list of projects in left rail with routing

import { Suspense } from "react";
import { useCapnWeb } from "../api-client";
import { Link, useParams, useRoute } from "../routes";
import type { ProjectListItem } from "../../../src/api-types";

function ProjectListContent() {
  const projects = useCapnWeb<ProjectListItem[]>(
    (api) => Promise.resolve(api.listProjects()),
    [],
  );

  const params = useParams();
  const currentProjectId = "projectId" in params ? params.projectId : null;

  if (!projects || projects.length === 0) {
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
      {projects.map((project: ProjectListItem) => (
        <ProjectListItem
          key={project.project_id}
          project={project}
          isActive={project.project_id === currentProjectId}
        />
      ))}
    </div>
  );
}

interface ProjectListItemProps {
  project: ProjectListItem;
  isActive: boolean;
}

function ProjectListItem({ project, isActive }: ProjectListItemProps) {
  return (
    <Link
      to="/project/:projectId"
      params={{ projectId: project.project_id }}
      className="project-list-item"
      data-active={isActive}
      style={{ textDecoration: "none" }}
    >
      <div className="project-name">
        <span>{project.project_name}</span>
        {project.pending_message_count > 0 && (
          <span className="pending-badge">{project.pending_message_count}</span>
        )}
      </div>
      <div className="project-meta">
        <div>Phase: {project.current_phase}</div>
        <div>
          {project.agent_count} agent{project.agent_count !== 1 ? "s" : ""}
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
      <Suspense fallback={<div className="loading">Loading projects...</div>}>
        <ProjectListContent />
      </Suspense>
      <RailFooter />
    </>
  );
}
