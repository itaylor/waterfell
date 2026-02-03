// Route definitions for Waterfell Big Boss UI

import {
  createRouterForReact,
  makeComponentRoute,
} from "@itaylor/type-router-react";
import { ProjectView } from "./components/ProjectView";
import { SettingsView } from "./components/SettingsView";
import { CreateProjectView } from "./components/CreateProjectView";
import { WorkspaceConfigView } from "./components/WorkspaceConfigView";

// Define all routes with components
const routes = [
  makeComponentRoute({
    path: "/",
    component: () => (
      <div className="welcome-view">
        <h2>Welcome to Waterfell</h2>
        <p>Select a project from the list or create a new one.</p>
      </div>
    ),
  }),
  makeComponentRoute({
    path: "/projects",
    component: () => (
      <div className="welcome-view">
        <h2>Welcome to Waterfell</h2>
        <p>Select a project from the list or create a new one.</p>
      </div>
    ),
  }),
  makeComponentRoute({
    path: "/project/:projectId",
    component: ProjectView,
  }),
  makeComponentRoute({
    path: "/project/:projectId/overview",
    component: ProjectView,
  }),
  makeComponentRoute({
    path: "/project/:projectId/agent/:agentName",
    component: ProjectView,
  }),
  makeComponentRoute({
    path: "/settings",
    component: SettingsView,
  }),
  makeComponentRoute({
    path: "/create-project",
    component: CreateProjectView,
  }),
  makeComponentRoute({
    path: "/workspace",
    component: WorkspaceConfigView,
  }),
] as const;

// Create router with React bindings
const router = createRouterForReact(routes, {
  urlType: "hash",
  fallbackPath: "/",
});

// Export everything needed by the app
export const {
  RouterProvider,
  Link,
  ActiveView,
  useNavigate,
  useParams,
  useRoute,
} = router;
