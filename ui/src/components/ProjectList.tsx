// ProjectList component - displays list of projects in left rail

import React, { Suspense } from "react";
import { useCapnWeb } from "../api-client";
import type { ProjectListItem } from "../../../src/api-types";

interface ProjectListProps {
  activeProjectId?: string;
  onSelectProject: (projectId: string) => void;
}

function ProjectListContent({
  activeProjectId,
  onSelectProject,
}: ProjectListProps) {
  const projects = useCapnWeb<ProjectListItem[]>(
    (api) => api.listProjects(),
    [],
  );

  if (!projects || projects.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">📋</div>
        <h3>No projects yet</h3>
        <p>Create your first project to get started</p>
      </div>
    );
  }

  return (
    <div className="project-list">
      {projects.map((project) => (
        <ProjectListItem
          key={project.project_id}
          project={project}
          isActive={project.project_id === activeProjectId}
          onSelect={onSelectProject}
        />
      ))}
    </div>
  );
}

interface ProjectListItemProps {
  project: ProjectListItem;
  isActive: boolean;
  onSelect: (projectId: string) => void;
}

function ProjectListItem({
  project,
  isActive,
  onSelect,
}: ProjectListItemProps) {
  const handleClick = () => {
    onSelect(project.project_id);
  };

  return (
    <div
      className="project-list-item"
      data-active={isActive}
      onClick={handleClick}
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
    </div>
  );
}

export function ProjectList({
  activeProjectId,
  onSelectProject,
}: ProjectListProps) {
  return (
    <Suspense fallback={<div className="loading">Loading projects...</div>}>
      <ProjectListContent
        activeProjectId={activeProjectId}
        onSelectProject={onSelectProject}
      />
    </Suspense>
  );
}
