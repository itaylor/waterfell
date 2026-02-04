// Coordination tools for agent-runner
// These are Vercel AI SDK tool definitions that call Orchestrator methods directly

import { z } from "zod";
import { Orchestrator } from "./orchestrator.js";
import type { Tool } from "ai";

export interface CoordinationToolsConfig {
  orchestrator: Orchestrator;
  projectId: string;
  agentName: string;
}

export function createCoordinationTools(config: CoordinationToolsConfig) {
  const { orchestrator, projectId, agentName } = config;

  const askParams = z.object({
    to: z.string().describe("Who to ask (agent name or 'BigBoss')"),
    question: z.string().describe("The question to ask"),
  });

  const tellParams = z.object({
    to: z.string().describe("Who to tell (agent name or 'BigBoss')"),
    message: z.string().describe("The message to send"),
    inReplyTo: z
      .string()
      .optional()
      .describe("Message ID if replying to an ask"),
  });

  const teammatesParams = z.object({});

  const assignTaskParams = z.object({
    title: z.string().describe("Task title"),
    brief: z
      .string()
      .describe(
        "Task brief in markdown format. Should include: Objective, Required Actions, Deliverables, Definition of Done, and any relevant context or constraints.",
      ),
    assignee: z.string().describe("Agent name to assign to"),
    phase: z.string().describe("Phase this task belongs to"),
    scopeRepos: z
      .array(z.string())
      .describe("Repository IDs this task affects"),
    dependsOn: z
      .array(z.string())
      .optional()
      .describe("Task IDs this task depends on"),
  });

  const markTaskCompleteParams = z.object({
    taskId: z.string().describe("Task ID to mark complete"),
    completionSummary: z
      .string()
      .describe(
        "Summary of what you accomplished, what was delivered, and any important notes about the completion",
      ),
  });

  const endTheDayParams = z.object({
    summary: z
      .string()
      .describe(
        "Summary of what you did, current state, decisions, next steps, and blockers",
      ),
  });

  const hireTeamMemberParams = z.object({
    role: z.string().describe("Role ID (e.g. 'engineer', 'architect')"),
    scopeRepos: z
      .array(z.string())
      .describe("Repository IDs this agent will work in"),
  });

  const completePhaseParams = z.object({
    phase: z.string().describe("Phase ID to mark as complete"),
    summary: z
      .string()
      .describe("Summary of what was accomplished in this phase"),
  });

  return {
    ask: {
      description:
        "Ask another agent or the Big Boss a question. Your session will pause until you receive an answer.",
      inputSchema: askParams,
      execute: async (args: z.infer<typeof askParams>) => {
        const { to, question } = args;
        await orchestrator.loadProject(projectId);
        const messageId = await orchestrator.ask(agentName, to, question);
        return `Ask sent (${messageId}). Your session will pause until you receive an answer.`;
      },
    } as Tool,

    tell: {
      description:
        "Send a message to another agent or the Big Boss. Use this to reply to asks or share important updates.",
      inputSchema: tellParams,
      execute: async (args: z.infer<typeof tellParams>) => {
        const { to, message, inReplyTo } = args;
        await orchestrator.loadProject(projectId);
        const messageId = await orchestrator.tell(
          agentName,
          to,
          message,
          inReplyTo,
        );
        return `Message sent (${messageId}).`;
      },
    } as Tool,

    teammates: {
      description:
        "List all active agents in the project with their current status and tasks.",
      inputSchema: teammatesParams,
      execute: async () => {
        await orchestrator.loadProject(projectId);
        const agents = await orchestrator.getActiveAgents();

        const formatted = agents.map((a) => {
          let status = `${a.name} (${a.role})`;
          if (a.current_task_id) {
            status += ` - working on ${a.current_task_id}`;
          }
          if (a.waiting_for_message_id) {
            status += ` - waiting for response to ${a.waiting_for_message_id}`;
          }
          return status;
        });

        return formatted.join("\n");
      },
    } as Tool,

    hire_team_member: {
      description:
        "Hire a new team member with a specific role. Manager only. The team member must be hired before tasks can be assigned to them.",
      inputSchema: hireTeamMemberParams,
      execute: async (args: z.infer<typeof hireTeamMemberParams>) => {
        const { role, scopeRepos } = args;
        await orchestrator.loadProject(projectId);

        // Validate repo IDs - check they exist in workspace config
        const state = await orchestrator.getProjectState();
        const validRepoIds = state.repo_ids;

        const invalidRepos = scopeRepos.filter(
          (r) => !validRepoIds.includes(r),
        );
        if (invalidRepos.length > 0) {
          return `ERROR: Invalid repository IDs: [${invalidRepos.join(", ")}]. Valid repos are: [${validRepoIds.join(", ")}]. Do not use project IDs as repo IDs.`;
        }

        // Check if we already have an agent with this role for these repos
        const scopeKey = scopeRepos.sort().join(",");

        const existing = state.agents.find((a) => {
          if (a.role !== role || a.status !== "active") return false;
          const agentScopeKey = a.scope_repos.sort().join(",");
          return agentScopeKey === scopeKey;
        });

        if (existing) {
          return `ERROR: Already have ${existing.name} with role ${role} for repos [${scopeRepos.join(", ")}]. Cannot hire duplicate. Use existing agent instead.`;
        }

        const newAgentName = await orchestrator.instantiateAgent(
          role,
          scopeRepos,
          agentName,
        );
        return `Team member ${newAgentName} hired with role ${role}.`;
      },
    } as Tool,

    assign_task: {
      description:
        "Create and assign a task to an agent. Manager only. The agent must already be instantiated. Provide a detailed task brief with objectives, required actions, and definition of done.",
      inputSchema: assignTaskParams,
      execute: async (args: z.infer<typeof assignTaskParams>) => {
        const { title, brief, assignee, phase, scopeRepos, dependsOn } = args;
        await orchestrator.loadProject(projectId);
        const taskId = await orchestrator.assignTask(
          title,
          brief,
          assignee,
          phase,
          scopeRepos,
          dependsOn || [],
          agentName,
        );
        return `Task ${taskId} («${title}») created and assigned to ${assignee}. ${assignee} will work on this task when they complete their current task.`;
      },
    } as Tool,

    mark_task_complete: {
      description:
        "Mark your current task as complete. Use this when you've finished all deliverables. Provide a summary of what was accomplished.",
      inputSchema: markTaskCompleteParams,
      execute: async (args: z.infer<typeof markTaskCompleteParams>) => {
        const { taskId, completionSummary } = args;
        await orchestrator.loadProject(projectId);
        await orchestrator.markTaskComplete(
          taskId,
          agentName,
          completionSummary,
        );
        return `Task ${taskId} marked as complete. Manager has been notified.`;
      },
    } as Tool,

    end_the_day: {
      description:
        "End your work day and produce a summary. Use this when you've made progress but need to pause work.",
      inputSchema: endTheDayParams,
      execute: async (args: z.infer<typeof endTheDayParams>) => {
        const { summary } = args;
        await orchestrator.loadProject(projectId);
        await orchestrator.incrementAgentDay(agentName);

        // TODO: Save summary to file
        // For now, just log it
        console.log(`Day summary for ${agentName}:\n${summary}`);

        return "Day ended. Summary recorded.";
      },
    } as Tool,

    complete_phase: {
      description:
        "Mark the current phase as complete and transition to the next phase. Manager and Big Boss only. Use this when all phase objectives are met.",
      inputSchema: completePhaseParams,
      execute: async (args: z.infer<typeof completePhaseParams>) => {
        const { phase, summary } = args;
        await orchestrator.loadProject(projectId);
        await orchestrator.completePhase(phase, agentName);

        // Log the summary (could be saved to phase summary file)
        console.log(
          `Phase ${phase} completion summary from ${agentName}:\n${summary}`,
        );

        return `Phase ${phase} marked as complete. Project has transitioned to the next phase.`;
      },
    } as Tool,
  };
}
