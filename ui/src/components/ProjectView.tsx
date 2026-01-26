// ProjectView component - displays project overview and agent tabs

import React, { Suspense, useState } from 'react';
import { useCapnWeb, useCapnWebApi } from '../api-client';
import type { ProjectState } from '../../../src/api-types';
import { PendingMessages } from './PendingMessages';
import { AgentDayLog } from './AgentDayLog';

interface ProjectViewProps {
  projectId: string;
}

function ProjectViewContent({ projectId }: ProjectViewProps) {
  const state = useCapnWeb<ProjectState>(
    (api) => api.getProjectState(projectId),
    [projectId]
  );

  const [activeTab, setActiveTab] = useState<string>('overview');

  if (!state) {
    return <div className="loading">Loading project...</div>;
  }

  // Sort agents: Manager first, then by name
  const sortedAgents = [...state.agents].sort((a, b) => {
    if (a.role === 'manager') return -1;
    if (b.role === 'manager') return 1;
    return a.name.localeCompare(b.name);
  });

  const activeAgents = sortedAgents.filter((a) => a.status === 'active');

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
            <span>{state.tasks.length}</span>
          </div>
        </div>
      </div>

      <div className="tabs-container">
        <div className="tabs-list">
          <button
            className="tab-button"
            data-active={activeTab === 'overview'}
            onClick={() => setActiveTab('overview')}
          >
            Overview
          </button>
          {activeAgents.map((agent) => (
            <button
              key={agent.name}
              className="tab-button"
              data-active={activeTab === agent.name}
              onClick={() => setActiveTab(agent.name)}
            >
              {agent.name} (Day {agent.day})
            </button>
          ))}
        </div>

        <div className="tab-content">
          {activeTab === 'overview' && (
            <OverviewTab projectId={projectId} state={state} />
          )}
          {activeAgents.map((agent) =>
            activeTab === agent.name ? (
              <AgentTab
                key={agent.name}
                projectId={projectId}
                agentName={agent.name}
                day={agent.day}
              />
            ) : null
          )}
        </div>
      </div>
    </div>
  );
}

interface OverviewTabProps {
  projectId: string;
  state: ProjectState;
}

function OverviewTab({ projectId, state }: OverviewTabProps) {
  return (
    <div>
      <PendingMessages projectId={projectId} />

      <div className="project-section">
        <h3>Project Information</h3>
        <div className="info-grid">
          <div className="info-item">
            <strong>Project ID:</strong> {state.project_id}
          </div>
          <div className="info-item">
            <strong>Created:</strong> {new Date(state.created_at).toLocaleString()}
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
        <h3>Active Agents ({state.agents.filter((a) => a.status === 'active').length})</h3>
        <div className="agents-list">
          {state.agents
            .filter((a) => a.status === 'active')
            .map((agent) => (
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
        <h3>Tasks ({state.tasks.length})</h3>
        <div className="tasks-list">
          {state.tasks.map((task) => (
            <div key={task.id} className="task-card">
              <div className="task-header">
                <span className="task-id">{task.id}</span>
                <span className="task-status" data-status={task.status}>
                  {task.status}
                </span>
              </div>
              <div className="task-title">{task.title}</div>
              <div className="task-meta">
                <div>Assignee: {task.assignee || 'Unassigned'}</div>
                <div>Phase: {task.phase}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface AgentTabProps {
  projectId: string;
  agentName: string;
  day: number;
}

function AgentTab({ projectId, agentName, day }: AgentTabProps) {
  return (
    <Suspense fallback={<div className="loading">Loading agent log...</div>}>
      <AgentDayLog projectId={projectId} agentName={agentName} day={day} />
    </Suspense>
  );
}

export function ProjectView({ projectId }: ProjectViewProps) {
  return (
    <Suspense fallback={<div className="loading">Loading project...</div>}>
      <ProjectViewContent projectId={projectId} />
    </Suspense>
  );
}
