// CreateProjectView component - form to create a new project

import React, { useState } from "react";
import { getCapnWebStub } from "../api-client";
import { useNavigate } from "../routes";
import { addProjectId, setProjectState } from "../State";
import type {
  CreateProjectRequest,
  CreateProjectResult,
} from "../../../src/api-types";

export function CreateProjectView() {
  const api = getCapnWebStub();
  const navigate = useNavigate();

  const [projectName, setProjectName] = useState("");
  const [description, setDescription] = useState("");
  const [imperatives, setImperatives] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!projectName.trim()) {
      setError("Project name is required");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const request: CreateProjectRequest = {
        project_name: projectName,
        seed_description: description || undefined,
        imperatives: imperatives || undefined,
      };

      const result: CreateProjectResult = await api.createProject(request);

      if (result.success) {
        // Register in global state so sidebar updates immediately
        addProjectId(result.project_id);
        // Fetch the full project state so the sidebar has something to render
        api
          .getProjectState(result.project_id)
          .then((s) => {
            setProjectState(result.project_id, s);
          })
          .catch(() => {});

        // Start phase execution (hiring session + team)
        api.runPhase(result.project_id).catch((err: any) => {
          console.error("Failed to start phase execution:", err);
        });

        // Navigate to the new project
        await navigate("/project/:projectId", { projectId: result.project_id });
      } else {
        setError(result.error || "Failed to create project");
      }
    } catch (err: any) {
      setError(err.message || "An error occurred");
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = async () => {
    await navigate("/");
  };

  return (
    <div className="create-project-view">
      <h1>Create New Project</h1>
      <p className="subtitle">
        Start a new Waterfell project with your requirements and imperatives.
      </p>

      {error && <div className="error">{error}</div>}

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label className="form-label" htmlFor="project-name">
            Project Name *
          </label>
          <input
            id="project-name"
            type="text"
            className="form-input"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder="My Awesome Project"
            disabled={loading}
            autoFocus
          />
          <div className="form-help">
            A short, descriptive name for your project
          </div>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="description">
            Project Description
          </label>
          <textarea
            id="description"
            className="form-textarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe what this project should accomplish..."
            disabled={loading}
            rows={6}
          />
          <div className="form-help">
            Initial requirements and goals for the project. This will be used to
            create the project charter.
          </div>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="imperatives">
            Big Boss Imperatives
          </label>
          <textarea
            id="imperatives"
            className="form-textarea"
            value={imperatives}
            onChange={(e) => setImperatives(e.target.value)}
            placeholder="Enter your global rules and imperatives..."
            disabled={loading}
            rows={8}
          />
          <div className="form-help">
            Global rules and constraints that apply to all agents. These will be
            saved to the workspace and included in all agent contexts.
          </div>
        </div>

        <div className="form-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={handleCancel}
            disabled={loading}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="primary-button"
            disabled={loading || !projectName.trim()}
          >
            {loading ? "Creating Project..." : "Create Project"}
          </button>
        </div>
      </form>
    </div>
  );
}
