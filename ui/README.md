# Waterfell Big Boss UI

React-based user interface for managing Waterfell projects and interacting with AI agents.

## Features

- **Project Management** - Create and monitor multiple projects
- **Agent Monitoring** - View real-time agent activity and day logs
- **Message Inbox** - Answer questions from agents to unblock them
- **Project Overview** - See phase status, tasks, and team composition
- **Routed Tabs** - Each agent tab has its own URL for bookmarking/sharing

## Technology Stack

- **React 19** - UI framework
- **TypeScript** - Type safety
- **Parcel 2** - Build tool
- **Capnweb** - WebSocket RPC for server communication
- **React Capnweb** - React bindings for capnweb
- **type-router-react** - Type-safe routing with first-class React support
- **immersed-react** - Immer-based application state management
- **react-aria-components** - Accessible UI components

## Development

### Prerequisites

- Node.js 18+
- Parent server running (`npm run dev` or `npm start` in parent directory)

### Install Dependencies

```bash
npm install
```

### Development Mode

```bash
npm run dev
```

This starts a Parcel dev server at `http://localhost:3002` with hot reloading.

### Build for Production

```bash
npm run build
```

Outputs to `dist/` directory. The parent server serves these files at `http://localhost:3001`.

### Type Checking

```bash
npm run type-check
```

## Architecture

### Routing (type-router-react)

The UI uses `@itaylor/type-router-react` for type-safe routing. Routes are defined in `src/routes.tsx`:

```typescript
import { createRouterForReact, makeComponentRoute } from "@itaylor/type-router-react";

const routes = [
  makeComponentRoute({ path: "/", component: Home }),
  makeComponentRoute({ path: "/project/:projectId", component: ProjectView }),
  makeComponentRoute({ path: "/project/:projectId/agent/:agentName", component: ProjectView }),
  // ...
] as const;

export const { RouterProvider, Link, ActiveView, useNavigate, useParams } = 
  createRouterForReact(routes, { urlType: "hash" });
```

**Key features:**
- Full TypeScript inference for routes and parameters
- Hash-based routing (`#/path`) for static file serving
- Type-safe `Link` component
- `useNavigate` and `useParams` hooks

### State Management (immersed-react)

Global application state is managed with `immersed-react` in `src/State.ts`:

```typescript
import { init } from "immersed-react";

export type AppState = {
  selectedProjectId: string | null;
  refreshCounter: number;
  connectionStatus: "connecting" | "connected" | "disconnected" | "reconnecting";
};

export const { useSelector, update } = init<AppState>(initialState);
```

**Usage patterns:**

```typescript
// Read state
const status = useSelector(s => s.connectionStatus);

// Update state
update((state) => {
  state.connectionStatus = "connected";
});
```

### Communication

The UI communicates with the Waterfell server via WebSocket using capnweb RPC:

- **WebSocket endpoint**: `ws://localhost:3001/api/ws`
- **Protocol**: Capnweb RPC over WebSocket
- **API**: See `../src/api-types.ts` for interface definitions

Connection status is automatically synced to immersed state.

### Key Components

- **App.tsx** - Main application with routing and providers
- **routes.tsx** - Route definitions and router setup
- **State.ts** - Application state management
- **ProjectList.tsx** - Left rail project selector with routing
- **ProjectView.tsx** - Project details with routed tabs using react-aria-components
- **PendingMessages.tsx** - Big Boss inbox for agent questions
- **AgentDayLog.tsx** - Display agent conversation logs
- **CreateProjectView.tsx** - New project creation form
- **SettingsView.tsx** - Application settings

### React Aria Components

The UI uses `react-aria-components` for accessible, high-quality components:

```typescript
import { Tabs, TabList, Tab, TabPanel } from "react-aria-components";

<Tabs selectedKey={selectedTab} onSelectionChange={handleChange}>
  <TabList>
    <Tab id="overview">Overview</Tab>
    <Tab id="agent1">Agent 1</Tab>
  </TabList>
  <TabPanel id="overview">...</TabPanel>
  <TabPanel id="agent1">...</TabPanel>
</Tabs>
```

**Integrated with routing:**
- Tab selection changes URL
- URL changes update tab selection
- Each tab is bookmarkable

### Data Fetching

Uses React Suspense with `useCapnWeb` hook for data fetching:

```typescript
const projects = useCapnWeb(
  (api) => api.listProjects(),
  []
);
```

The hook automatically:
- Suspends during loading
- Caches results
- Re-fetches on dependency changes

## Directory Structure

```
ui/
├── src/
│   ├── index.tsx           # Entry point
│   ├── App.tsx             # Main app component
│   ├── routes.tsx          # Route definitions (type-router-react)
│   ├── State.ts            # Application state (immersed-react)
│   ├── api-client.ts       # Capnweb client setup
│   ├── styles.css          # Global styles
│   └── components/         # React components
│       ├── ProjectList.tsx
│       ├── ProjectView.tsx
│       ├── PendingMessages.tsx
│       ├── AgentDayLog.tsx
│       ├── CreateProjectView.tsx
│       └── SettingsView.tsx
├── dist/                   # Build output
└── package.json
```

## Styling

Custom CSS with CSS variables for theming. Dark theme by default.

Key design tokens:
- `--bg-primary`, `--bg-secondary`, `--bg-tertiary` - Background colors
- `--text-primary`, `--text-secondary`, `--text-muted` - Text colors
- `--accent` - Accent color (blue)
- `--success`, `--warning`, `--error` - Status colors

React Aria Components are styled using data attributes:
- `[data-selected="true"]` - Selected tabs
- `[data-focus-visible]` - Keyboard focus
- `[aria-current="page"]` - Active navigation links

## Routing Patterns

### Navigation with Links

```typescript
import { Link } from "./routes";

<Link to="/project/:projectId" params={{ projectId: "123" }}>
  View Project
</Link>
```

### Programmatic Navigation

```typescript
import { useNavigate } from "./routes";

const navigate = useNavigate();

await navigate("/project/:projectId", { projectId: "123" });
```

### Reading Route Parameters

```typescript
import { useParams } from "./routes";

const params = useParams();
if ("projectId" in params) {
  console.log(params.projectId); // Fully typed!
}
```

## State Management Patterns

### Listening to State Changes

```typescript
import { addListener } from "./State";

addListener(
  s => s.connectionStatus,
  (status) => {
    console.log("Connection status changed:", status);
  }
);
```

### Helper Functions

```typescript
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
```

## Deployment

The built UI is served by the main Waterfell server. After building:

1. Files are output to `ui/dist/`
2. Parent server serves them at root path
3. WebSocket connection established to `/api/ws`
4. Hash-based routing works without server configuration

No separate deployment needed - just build and restart the server.

## Development Tips

1. **Use hash routing** - Makes serving from static files easier
2. **Define routes in one place** - `routes.tsx` exports typed router utilities
3. **Use immersed for shared state** - Simpler than prop drilling or context
4. **Leverage TypeScript** - Routes and state are fully typed
5. **React Aria for components** - Accessible and well-tested
6. **Suspense for async data** - Cleaner than loading states everywhere