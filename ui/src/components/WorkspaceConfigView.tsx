// WorkspaceConfigView component - manage workspace git repositories

import React, { useState, useEffect } from "react";
import { getCapnWebStub } from "../api-client";
import type {
  WorkspaceConfigData,
  RepoInfo,
  AddRepoRequest,
} from "../../../src/api-types";
import { Button } from "react-aria-components";

export function WorkspaceConfigView() {
  const api = getCapnWebStub();

  const [config, setConfig] = useState<WorkspaceConfigData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [cloning, setCloning] = useState<string | null>(null);

  // Form state
  const [url, setUrl] = useState("");
  const [defaultBranch, setDefaultBranch] = useState("main");

  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getWorkspaceConfig();
      setConfig(data);
    } catch (err: any) {
      setError(err.message || "Failed to load workspace configuration");
    } finally {
      setLoading(false);
    }
  };

  const handleAddRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!url.trim()) {
      setError("Repository URL is required");
      return;
    }

    // Validate URL format
    if (!url.match(/^(https?|git):\/\/.+/)) {
      setError(
        "Invalid repository URL. Must start with http://, https://, or git://",
      );
      return;
    }

    try {
      const request: AddRepoRequest = {
        url: url.trim(),
        default_branch: defaultBranch.trim() || "main",
      };
      await api.addRepo(request);
      await loadConfig();
      setShowAddForm(false);
      setUrl("");
      setDefaultBranch("main");
    } catch (err: any) {
      setError(err.message || "Failed to add repository");
    }
  };

  const handleRemoveRepo = async (repoUrl: string) => {
    if (
      !confirm(
        `Remove repository ${repoUrl}?\n\nThis will not delete local files.`,
      )
    ) {
      return;
    }

    setError(null);
    try {
      await api.removeRepo(repoUrl);
      await loadConfig();
    } catch (err: any) {
      setError(err.message || "Failed to remove repository");
    }
  };

  const handleCloneRepo = async (repoUrl: string) => {
    setCloning(repoUrl);
    setError(null);
    try {
      const result = await api.cloneRepo(repoUrl);
      if (result.success) {
        await loadConfig();
      } else {
        setError(result.error || "Failed to clone repository");
      }
    } catch (err: any) {
      setError(err.message || "Failed to clone repository");
    } finally {
      setCloning(null);
    }
  };

  const getRepoName = (url: string): string => {
    const parts = url.split("/");
    return parts[parts.length - 1].replace(/\.git$/, "");
  };

  if (loading) {
    return (
      <div className="workspace-config-view">
        <h1>Workspace Configuration</h1>
        <p className="loading">Loading...</p>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="workspace-config-view">
        <h1>Workspace Configuration</h1>
        {error && <div className="error">{error}</div>}
      </div>
    );
  }

  return (
    <div className="workspace-config-view">
      <div className="view-header">
        <div>
          <h1>Workspace Repositories</h1>
          <p className="subtitle">
            Manage git repositories that agents can work on in projects.
          </p>
        </div>
        <Button
          className="primary-button"
          onPress={() => setShowAddForm(!showAddForm)}
        >
          {showAddForm ? "Cancel" : "Add Repository"}
        </Button>
      </div>

      {error && <div className="error-banner">{error}</div>}

      {showAddForm && (
        <div className="add-repo-form">
          <h2>Add Repository</h2>
          <form onSubmit={handleAddRepo}>
            <div className="form-group">
              <label className="form-label" htmlFor="repo-url">
                Repository URL
              </label>
              <input
                id="repo-url"
                type="text"
                className="form-input"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://github.com/user/repo.git"
                autoFocus
              />
              <div className="form-help">
                Git clone URL (https:// or git:// protocol)
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="default-branch">
                Default Branch (optional)
              </label>
              <input
                id="default-branch"
                type="text"
                className="form-input"
                value={defaultBranch}
                onChange={(e) => setDefaultBranch(e.target.value)}
                placeholder="main"
              />
              <div className="form-help">
                Defaults to "main" if not specified
              </div>
            </div>

            <div className="form-actions">
              <Button
                type="button"
                className="secondary-button"
                onPress={() => {
                  setShowAddForm(false);
                  setUrl("");
                  setDefaultBranch("main");
                }}
              >
                Cancel
              </Button>
              <Button type="submit" className="primary-button">
                Add Repository
              </Button>
            </div>
          </form>
        </div>
      )}

      <div className="repos-list">
        {config.repos.length === 0 ? (
          <div className="empty-state">
            <p>No repositories configured yet.</p>
            <p>Add repositories to enable agents to work on your code.</p>
          </div>
        ) : (
          config.repos.map((repo) => (
            <div key={repo.url} className="repo-card">
              <div className="repo-header">
                <div className="repo-info">
                  <h3 className="repo-name">{getRepoName(repo.url)}</h3>
                  <div className="repo-url">{repo.url}</div>
                  {repo.default_branch && (
                    <div className="repo-meta">
                      Branch: <code>{repo.default_branch}</code>
                    </div>
                  )}
                </div>
                <div className="repo-status">
                  {repo.cloned ? (
                    <span className="status-badge cloned">Cloned</span>
                  ) : (
                    <span className="status-badge not-cloned">Not Cloned</span>
                  )}
                </div>
              </div>
              <div className="repo-actions">
                {!repo.cloned && (
                  <Button
                    className="primary-button small"
                    onPress={() => handleCloneRepo(repo.url)}
                    isDisabled={cloning === repo.url}
                  >
                    {cloning === repo.url ? "Cloning..." : "Clone"}
                  </Button>
                )}
                <Button
                  className="secondary-button small danger"
                  onPress={() => handleRemoveRepo(repo.url)}
                  isDisabled={cloning === repo.url}
                >
                  Remove
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
