// Transcript manager - handles structured agent conversation logging

import * as fs from "fs/promises";
import * as path from "path";
import * as TOML from "@iarna/toml";

export interface TranscriptEntry {
  type:
    | "user"
    | "assistant_text"
    | "assistant_thinking"
    | "tool_call"
    | "tool_result"
    | "error";
  timestamp: string;
  content_file: string;
  tool_name?: string;
  turn?: number;
}

// Type code mapping for filenames
const TYPE_CODES: Record<TranscriptEntry["type"], string> = {
  user: "um",
  assistant_text: "ar",
  assistant_thinking: "at",
  tool_call: "tc",
  tool_result: "tr",
  error: "er",
};

export interface TranscriptMetadata {
  version: number;
  agent_name: string;
  agent_day: number;
  project_id: string;
  started_at: string;
  completed_at?: string;
  entries: TranscriptEntry[];
}

export class TranscriptManager {
  private transcriptDir: string;
  private transcriptPath: string;
  private metadata: TranscriptMetadata;
  private nextFileNumber: number = 1;
  private onUpdate?: (metadata: TranscriptMetadata) => void;

  constructor(
    projectId: string,
    agentName: string,
    agentDay: number,
    onUpdate?: (metadata: TranscriptMetadata) => void,
  ) {
    const dayStr = String(agentDay).padStart(3, "0");
    this.transcriptDir = `projects/${projectId}/logs/agents/${agentName}/day-${dayStr}`;
    this.transcriptPath = path.join(this.transcriptDir, "transcript.toml");
    this.onUpdate = onUpdate;

    this.metadata = {
      version: 1,
      agent_name: agentName,
      agent_day: agentDay,
      project_id: projectId,
      started_at: new Date().toISOString(),
      entries: [],
    };
  }

  async initialize(): Promise<void> {
    // Create transcript directory
    await fs.mkdir(this.transcriptDir, { recursive: true });

    // Check if transcript already exists (resume existing session)
    try {
      await fs.access(this.transcriptPath);
      // Transcript exists - load it and resume
      const existing = await TranscriptManager.load(this.transcriptDir);
      this.metadata = existing;
      // Set next file number to continue from existing entries
      this.nextFileNumber = existing.entries.length + 1;
      console.log(
        `  Transcript resumed: ${this.transcriptDir} (${existing.entries.length} existing entries)`,
      );
    } catch (error) {
      // Transcript doesn't exist - create new one
      await this.writeMetadata();
      console.log(`  Transcript initialized: ${this.transcriptDir}`);
    }
  }

  async addEntry(
    type: TranscriptEntry["type"],
    content: string,
    options?: { tool_name?: string; turn?: number },
  ): Promise<string> {
    const fileNumber = String(this.nextFileNumber).padStart(4, "0");
    const typeCode = TYPE_CODES[type];
    const contentFile = `${fileNumber}-${typeCode}.md`;
    const contentPath = path.join(this.transcriptDir, contentFile);

    // Write content file
    await fs.writeFile(contentPath, content, "utf-8");

    // Add entry to metadata
    const entry: TranscriptEntry = {
      type,
      timestamp: new Date().toISOString(),
      content_file: contentFile,
      ...(options?.tool_name && { tool_name: options.tool_name }),
      ...(options?.turn && { turn: options.turn }),
    };

    this.metadata.entries.push(entry);
    this.nextFileNumber++;

    // Write updated metadata
    await this.writeMetadata();

    // Notify listeners
    if (this.onUpdate) {
      this.onUpdate(this.metadata);
    }

    return contentFile;
  }

  async complete(): Promise<void> {
    this.metadata.completed_at = new Date().toISOString();
    await this.writeMetadata();

    // Final notification
    if (this.onUpdate) {
      this.onUpdate(this.metadata);
    }
  }

  async addError(error: Error): Promise<void> {
    const errorContent = `# Error\n\n${error.message}\n\n## Stack Trace\n\n\`\`\`\n${error.stack}\n\`\`\`\n`;
    await this.addEntry("error", errorContent);
  }

  getMetadata(): TranscriptMetadata {
    return this.metadata;
  }

  getTranscriptDir(): string {
    return this.transcriptDir;
  }

  private async writeMetadata(): Promise<void> {
    const tomlString = TOML.stringify(this.metadata as any);
    await fs.writeFile(this.transcriptPath, tomlString, "utf-8");
  }

  // Static method to read an existing transcript
  static async load(transcriptDir: string): Promise<TranscriptMetadata> {
    const transcriptPath = path.join(transcriptDir, "transcript.toml");
    const tomlContent = await fs.readFile(transcriptPath, "utf-8");
    return TOML.parse(tomlContent) as unknown as TranscriptMetadata;
  }

  // Static method to read specific content files
  static async readContentFiles(
    transcriptDir: string,
    contentFiles: string[],
  ): Promise<Record<string, string>> {
    const results: Record<string, string> = {};

    for (const file of contentFiles) {
      const filePath = path.join(transcriptDir, file);
      try {
        results[file] = await fs.readFile(filePath, "utf-8");
      } catch (error) {
        console.error(`Failed to read content file ${file}:`, error);
        results[file] = `Error reading file: ${error}`;
      }
    }

    return results;
  }
}
