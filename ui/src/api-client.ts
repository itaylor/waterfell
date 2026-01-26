// Capnweb API client setup for Big Boss UI

import { initCapnWebSocket } from "@itaylor/react-capnweb/websocket";
import type { BigBossAPI } from "../../src/api-types";

// Determine WebSocket URL based on current location
const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
const wsHost = window.location.host;
const wsUrl = `${wsProtocol}//${wsHost}/api/ws`;

console.log("Connecting to WebSocket:", wsUrl);

// Initialize capnweb WebSocket connection
export const {
  CapnWebProvider,
  useCapnWeb,
  useCapnWebApi,
  close: closeConnection,
  useConnectionState,
} = initCapnWebSocket<BigBossAPI>(wsUrl, {
  timeout: 10000,
  retries: 10,
  backoffStrategy: (retryCount) => {
    // Exponential backoff: 1s, 2s, 4s, 8s, 16s, max 30s
    return Math.min(1000 * Math.pow(2, retryCount - 1), 30000);
  },
  onConnected: () => {
    console.log("Connected to Waterfell server");
  },
  onDisconnected: (reason) => {
    console.warn("Disconnected from server:", reason);
  },
  onReconnecting: (attempt) => {
    console.log(`Reconnecting to server (attempt ${attempt})...`);
  },
  onReconnectFailed: () => {
    console.error("Failed to reconnect to server after all retries");
  },
});
