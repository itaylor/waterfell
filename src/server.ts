// HTTP server for Waterfell orchestrator
// Provides coordination tool endpoints and UI API

import express, { Request, Response } from "express";
import cors from "cors";
import { WebSocketServer } from "ws";
import { newWebSocketRpcSession } from "capnweb";
import { Orchestrator } from "./orchestrator.js";
import { AgentRunner } from "./agent-runner.js";
import { createCoordinationTools } from "./coordination-tools.js";
import { filterToolsByPolicy } from "./tool-filter.js";
import { BigBossAPIServer } from "./api-server.js";
import type { BigBossUINotifications } from "./api-types.js";

export interface ServerConfig {
  port: number;
  waterfellRoot: string;
}

export class WaterfellServer {
  private app: express.Application;
  private orchestrator: Orchestrator;
  private agentRunner: AgentRunner;
  private config: ServerConfig;
  private server: any;
  private wss: WebSocketServer | null = null;
  private apiServer: BigBossAPIServer | null = null;

  constructor(config: ServerConfig) {
    this.config = config;
    this.app = express();
    this.orchestrator = new Orchestrator(config.waterfellRoot);
    this.agentRunner = new AgentRunner();

    this.setupMiddleware();
    this.setupRoutes();
  }

  private setupMiddleware() {
    this.app.use(cors());
    this.app.use(express.json());

    // Request logging
    this.app.use((_req, _res, next) => {
      // console.log(`${req.method} ${req.path}`);
      next();
    });
  }

  private setupRoutes() {
    // Health check
    this.app.get("/health", (_req, res) => {
      res.json({ status: "ok" });
    });

    // Agent execution endpoints
    this.app.post(
      "/api/projects/:projectId/agents/:agentName/run",
      this.handleRunAgent.bind(this),
    );

    // Serve UI static files
    this.app.use(express.static("ui/dist"));

    // Fallback to index.html for client-side routing (must be last)
    this.app.use((_req, res) => {
      res.sendFile("index.html", { root: "ui/dist" });
    });
  }

  // Agent execution handler
  private async handleRunAgent(req: Request, res: Response): Promise<void> {
    try {
      const { projectId, agentName } = req.params;
      const { message } = req.body;

      await this.orchestrator.loadProject(projectId as string);

      // Get agent and state to determine role and phase
      const state = await this.orchestrator.getProjectState();
      const agent = state.agents.find((a) => a.name === agentName);
      if (!agent) {
        res.status(404).json({ error: `Agent ${agentName} not found` });
        return;
      }

      // Generate agent context
      const agentContext = await this.orchestrator.generateAgentContext(
        agentName as string,
      );

      // Create coordination tools for this agent
      const coordinationTools = createCoordinationTools({
        orchestrator: this.orchestrator,
        projectId: projectId as string,
        agentName: agentName as string,
      });

      // Get tool policy config
      const toolPolicy = this.orchestrator.getToolPolicy();
      if (!toolPolicy) {
        res.status(500).json({ error: "Tool policy not loaded" });
        return;
      }

      // Get allowed tools for this role/phase
      const { getAllowedTools } = await import("./tool-filter.js");
      const allowedToolNames = getAllowedTools({
        role: agent.role,
        phase: state.current_phase,
        toolPolicy,
      });

      // Filter coordination tools by policy
      const filteredCoordinationTools = filterToolsByPolicy(coordinationTools, {
        role: agent.role,
        phase: state.current_phase,
        toolPolicy,
      });

      // Get transcript update callback from API server
      const onTranscriptUpdate = this.apiServer
        ? (metadata: any) => {
            if (this.apiServer) {
              const callback = this.apiServer.getTranscriptUpdateCallback();
              callback(
                projectId as string,
                agentName as string,
                agent.day,
                metadata,
              );
            }
          }
        : undefined;

      // Run agent session with filtered tools
      const output = await this.agentRunner.runAgent({
        agentName: agentName as string,
        agentContext,
        initialMessage: message || "Begin working on your assigned task.",
        coordinationTools: filteredCoordinationTools,
        allowedTools: allowedToolNames,
        projectId: projectId as string,
        agentDay: agent.day,
        onTranscriptUpdate,
      });

      res.json({
        success: true,
        output,
      });
    } catch (error: any) {
      console.error("Error in handleRunAgent:", error);
      res.status(500).json({ error: error.message });
    }
  }

  async start(): Promise<void> {
    await this.orchestrator.initialize();
    await this.agentRunner.initialize();

    // Create API server instance
    this.apiServer = new BigBossAPIServer(
      this.config.waterfellRoot,
      this.orchestrator,
    );

    return new Promise((resolve) => {
      this.server = this.app.listen(this.config.port, () => {
        console.log(
          `\nWaterfell server running on http://localhost:${this.config.port}`,
        );
        console.log(
          `Health check: http://localhost:${this.config.port}/health`,
        );

        // Set up WebSocket server for capnweb
        this.setupWebSocket();

        resolve();
      });
    });
  }

  private setupWebSocket() {
    this.wss = new WebSocketServer({ server: this.server, path: "/api/ws" });

    this.wss.on("connection", (ws) => {
      console.log("WebSocket client connected");

      // Create bidirectional RPC session
      // The session returns a stub we can use to call methods on the UI
      const uiStub = newWebSocketRpcSession(ws as any, this.apiServer!);

      // Set the UI notifications stub so the server can push updates
      this.apiServer!.setUINotifications(
        uiStub as unknown as BigBossUINotifications,
      );

      ws.on("close", () => {
        console.log("WebSocket client disconnected");
        // Clear UI notifications on disconnect
        this.apiServer!.setUINotifications(null as any);
      });

      ws.on("error", (err) => {
        console.error("WebSocket error:", err);
      });
    });

    console.log(
      `WebSocket server ready at ws://localhost:${this.config.port}/api/ws`,
    );
  }

  async stop(): Promise<void> {
    await this.agentRunner.cleanup();

    // Close WebSocket server
    if (this.wss) {
      this.wss.close();
    }

    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => {
          console.log("Server stopped");
          resolve();
        });
      } else {
        resolve();
      }
    });
  }
}
