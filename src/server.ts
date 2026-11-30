// HTTP server for Waterfell orchestrator
// Provides phase execution endpoints and UI API

import express, { Request, Response } from "express";
import cors from "cors";
import { WebSocketServer } from "ws";
import { newWebSocketRpcSession } from "capnweb";
import { Orchestrator } from "./orchestrator.js";
import { BigBossAPIServer } from "./api-server.js";
import type { BigBossUINotifications } from "./api-types.js";
import type { PhaseResult } from "./phase-executor.js";

export interface ServerConfig {
  port: number;
  waterfellRoot: string;
}

export class WaterfellServer {
  private app: express.Application;
  private orchestrator: Orchestrator;
  private config: ServerConfig;
  private server: any;
  private wss: WebSocketServer | null = null;
  private apiServer: BigBossAPIServer | null = null;

  constructor(config: ServerConfig) {
    this.config = config;
    this.app = express();
    this.orchestrator = new Orchestrator(config.waterfellRoot);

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

    // Phase execution endpoints
    this.app.post(
      "/api/projects/:projectId/run-phase",
      this.handleRunPhase.bind(this),
    );

    this.app.post(
      "/api/projects/:projectId/run-project",
      this.handleRunProject.bind(this),
    );

    this.app.post(
      "/api/projects/:projectId/reply",
      this.handleReply.bind(this),
    );

    // Serve UI static files
    this.app.use(express.static("ui/dist"));

    // Fallback to index.html for client-side routing (must be last)
    this.app.use((_req, res) => {
      res.sendFile("index.html", { root: "ui/dist" });
    });
  }

  // Execute the current phase (hiring + team execution)
  private async handleRunPhase(req: Request, res: Response): Promise<void> {
    try {
      const { projectId } = req.params;
      await this.orchestrator.loadProject(projectId as string);

      const result = await this.orchestrator.executeCurrentPhase();
      res.json(this.formatPhaseResult(result));
    } catch (error: any) {
      console.error("Error in handleRunPhase:", error);
      res.status(500).json({ error: error.message });
    }
  }

  // Run all phases to completion
  private async handleRunProject(req: Request, res: Response): Promise<void> {
    try {
      const { projectId } = req.params;
      await this.orchestrator.loadProject(projectId as string);

      const result = await this.orchestrator.runFullProject();
      res.json(this.formatPhaseResult(result));
    } catch (error: any) {
      console.error("Error in handleRunProject:", error);
      res.status(500).json({ error: error.message });
    }
  }

  // Deliver a BigBoss reply and resume execution
  private async handleReply(req: Request, res: Response): Promise<void> {
    try {
      const { projectId } = req.params;
      const { messageId, reply } = req.body;

      if (!messageId || !reply) {
        res.status(400).json({ error: "messageId and reply are required" });
        return;
      }

      await this.orchestrator.loadProject(projectId as string);

      const result = await this.orchestrator.deliverReplyAndResume(
        messageId,
        reply,
      );
      res.json(this.formatPhaseResult(result));
    } catch (error: any) {
      console.error("Error in handleReply:", error);
      res.status(500).json({ error: error.message });
    }
  }

  private formatPhaseResult(result: PhaseResult) {
    return {
      success: true,
      complete: result.complete,
      phase: result.phase,
      iterations: result.iterations,
      transitioned: result.transitioned,
      nextPhase: result.nextPhase,
      blockedAgents: result.blockedAgents,
      parkedAgents: result.parkedAgents,
      stopped: result.stopped,
    };
  }

  async start(): Promise<void> {
    await this.orchestrator.initialize();

    // Create API server instance
    this.apiServer = new BigBossAPIServer(
      this.config.waterfellRoot,
      this.orchestrator,
    );

    // Wire up UI notification callbacks so transcript/state updates reach the UI
    this.orchestrator.setCallbacks({
      onTranscriptUpdate: this.apiServer.getTranscriptUpdateCallback(),
      onProjectStateUpdate: this.apiServer.getProjectStateUpdateCallback(),
    });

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
      const uiClient = uiStub as unknown as BigBossUINotifications;

      // Register this client so it receives push notifications
      this.apiServer!.addUIClient(uiClient);

      ws.on("close", () => {
        console.log("WebSocket client disconnected");
        this.apiServer!.removeUIClient(uiClient);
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
    // Close the MCP clients (and the agent-mcp process) first: that is what
    // leaks if shutdown is cut short.
    await this.orchestrator.shutdown();

    // Close WebSocket server. Connected clients are terminated, otherwise the
    // HTTP server below would wait for them forever.
    if (this.wss) {
      for (const client of this.wss.clients) {
        client.terminate();
      }
      this.wss.close();
    }

    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => {
          console.log("Server stopped");
          resolve();
        });
        this.server.closeAllConnections?.();
      } else {
        resolve();
      }
    });
  }
}
