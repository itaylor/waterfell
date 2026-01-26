# Waterfell Big Boss UI

React-based user interface for managing Waterfell projects and interacting with AI agents.

## Features

- **Project Management** - Create and monitor multiple projects
- **Agent Monitoring** - View real-time agent activity and day logs
- **Message Inbox** - Answer questions from agents to unblock them
- **Project Overview** - See phase status, tasks, and team composition

## Technology Stack

- **React 19** - UI framework
- **TypeScript** - Type safety
- **Parcel 2** - Build tool
- **Capnweb** - WebSocket RPC for server communication
- **React Capnweb** - React bindings for capnweb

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

### Communication

The UI communicates with the Waterfell server via WebSocket using capnweb RPC:

- **WebSocket endpoint**: `ws://localhost:3001/api/ws`
- **Protocol**: Capnweb RPC over WebSocket
- **API**: See `../src/api-types.ts` for interface definitions

### Key Components

- **App.tsx** - Main application with routing
- **ProjectList.tsx** - Left rail project selector
- **ProjectView.tsx** - Project details with agent tabs
- **PendingMessages.tsx** - Big Boss inbox for agent questions
- **AgentDayLog.tsx** - Display agent conversation logs
- **CreateProjectView.tsx** - New project creation form
- **SettingsView.tsx** - Application settings

### State Management

Uses React Suspense with `useCapnWeb` hook for data fetching:

```typescript
const projects = useCapnWeb(
  (api) => api.listProjects(),
  []
);
```

### Routing

Simple state-based routing without external dependencies. Routes:

- `/` - Project list welcome screen
- Project view - Selected project details
- Settings - Application settings
- Create project - New project form

## Directory Structure

```
ui/
├── src/
│   ├── index.tsx           # Entry point
│   ├── App.tsx             # Main app component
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

## Deployment

The built UI is served by the main Waterfell server. After building:

1. Files are output to `ui/dist/`
2. Parent server serves them at root path
3. WebSocket connection established to `/api/ws`

No separate deployment needed - just build and restart the server.