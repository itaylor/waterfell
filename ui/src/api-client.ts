// Capnweb API client setup for Big Boss UI

import { initCapnWebSocket } from "@itaylor/react-capnweb/websocket";
import type { BigBossAPI } from "../../src/api-types";
import { setConnectionStatus } from "./State";

// Determine WebSocket URL based on current location
// In dev mode, Parcel serves on 3002 but API is on 3001
const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
const isDev = process.env.NODE_ENV !== "production";
const wsHost = isDev ? "localhost:3001" : window.location.host;
const wsUrl = `${wsProtocol}//${wsHost}/api/ws`;

console.log("Connecting to WebSocket:", wsUrl);

// Initialize capnweb WebSocket connection
export const {
  useCapnWeb,
  useCapnWebQuery,
  getCapnWebStub,
  close: closeConnection,
  useConnectionState,
} = initCapnWebSocket<BigBossAPI>(wsUrl, {
  timeout: 10000,
  retries: 10,
  backoffStrategy: (retryCount: number) => {
    // Exponential backoff: 1s, 2s, 4s, 8s, 16s, max 30s
    return Math.min(1000 * Math.pow(2, retryCount - 1), 30000);
  },
  onConnected: () => {
    console.log("Connected to Waterfell server");
    setConnectionStatus("connected");
  },
  onDisconnected: (reason?: string) => {
    console.warn("Disconnected from server:", reason);
    setConnectionStatus("disconnected");
  },
  onReconnecting: (attempt: number) => {
    console.log(`Reconnecting to server (attempt ${attempt})...`);
    setConnectionStatus("reconnecting");
  },
  onReconnectFailed: () => {
    console.error("Failed to reconnect to server after all retries");
    setConnectionStatus("disconnected");
  },
});
