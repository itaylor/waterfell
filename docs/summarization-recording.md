# Summarization Recording Feature

## Overview

As of the agentic-loop migration, Waterfell now automatically records when conversation summarization occurs in agent transcripts. This provides visibility into when and how conversations are condensed to manage token limits.

## What Gets Recorded

When the agentic-loop library triggers automatic summarization (due to approaching token limits), two entries are added to the agent's transcript:

### 1. Before Summarization
```markdown
# Conversation Summarization

The conversation has grown long and is being summarized to manage token limits.

- Original message count: 47
- This event marks the point where the conversation history was condensed.
- The LLM will generate a summary to replace the detailed history.
```

### 2. After Summarization
```markdown
# Summarization Complete

The conversation has been summarized and condensed.

- New message count: 2
- The summary replaces detailed history to stay within token limits.
- Conversation continues from this point.
```

## Why This Matters

### Transparency
Agents and Big Boss can see when summarization occurred in the transcript, providing context for any potential information loss.

### Debugging
When investigating agent behavior, you can identify if summarization affected the agent's context or decisions.

### Audit Trail
Complete record of all transformations applied to the conversation history.

### Resume Points
These markers help identify where to resume from if implementing session recovery.

## Implementation

The feature is implemented in `src/agent-session-wrapper.ts` using agentic-loop callbacks:

```typescript
callbacks: {
  onBeforeSummarize: async (_sessionId: string, messages) => {
    const summaryNote = `# Conversation Summarization

The conversation has grown long and is being summarized...
- Original message count: ${messages.length}`;

    await transcript.addEntry("assistant_thinking", summaryNote);
    return messages; // All messages go to summarizer
  },

  onAfterSummarize: async (_sessionId: string, summarizedMessages) => {
    const completionNote = `# Summarization Complete

The conversation has been summarized and condensed.
- New message count: ${summarizedMessages.length}`;

    await transcript.addEntry("assistant_thinking", completionNote);
    return summarizedMessages; // Return summary as-is
  },
}
```

## Configuration

### Current Status
Recording is **enabled by default** - no configuration needed.

### Enabling Automatic Summarization
To trigger automatic summarization when token limits are approached, add `tokenLimit` to the session config:

```typescript
// In agent-session-wrapper.ts
export interface WaterfellSessionConfig {
  // ... existing fields
  tokenLimit?: number;  // Add this field
}

// Then pass it through
const result = await runAgentSession(modelConfig, {
  systemPrompt: config.agentContext,
  tools: allTools,
  tokenLimit: config.tokenLimit || 100000,  // ~25k tokens
  callbacks: {
    // Recording callbacks already implemented
    onBeforeSummarize: async (...) => { ... },
    onAfterSummarize: async (...) => { ... },
  },
});
```

**Default**: Currently no token limit is set, so summarization only occurs if explicitly configured.

## Viewing in Transcripts

Summarization events appear in the transcript TOML:

```toml
[[entries]]
type = "assistant_thinking"
timestamp = "2024-01-15T10:23:45.123Z"
content_file = "0042-at.md"

[[entries]]
type = "assistant_thinking"
timestamp = "2024-01-15T10:23:47.456Z"
content_file = "0043-at.md"
```

The content files contain the summarization notes shown above.

## Future Enhancements

### 1. Configurable Summarization Strategy
Allow customization of what gets summarized:

```typescript
onBeforeSummarize: async (sessionId, messages) => {
  // Keep last 10 messages out of summary
  return messages.slice(0, -10);
},

onAfterSummarize: async (sessionId, summary) => {
  // Append recent messages after summary
  return [...summary, ...recentMessages];
},
```

### 2. Summary Quality Metrics
Track summarization effectiveness:
- Compression ratio (messages before/after)
- Token savings
- Time taken

### 3. Manual Summarization
Add coordination tool to let agents trigger summarization:

```typescript
tools: {
  summarize_conversation: {
    description: "Summarize the conversation so far",
    execute: async () => {
      // Trigger summarization manually
    },
  },
}
```

### 4. Summary Preview
Show a preview of what was summarized in the transcript:

```markdown
# Conversation Summarization

Original: 47 messages (~18,500 tokens)
Topics covered:
- Task assignment and scope definition
- Initial implementation approach
- Dependency analysis
...
```

## Testing

To test summarization recording:

1. Create a session with a low token limit:
   ```typescript
   const result = await runWaterfellAgentSession({
     ...config,
     tokenLimit: 1000,  // Very low to trigger quickly
   });
   ```

2. Check transcript for summarization entries:
   ```bash
   grep -r "Conversation Summarization" projects/*/logs/agents/*/day-*/
   ```

3. Verify both before and after entries exist

## Troubleshooting

### "Summarization not recorded"
- Check that callbacks are properly wired in `agent-session-wrapper.ts`
- Verify transcript is initialized before session starts
- Ensure no errors in transcript writing

### "Summarization never triggered"
- Token limit may not be reached
- Lower `tokenLimit` to test
- Check console for "Summarizing conversation..." messages

### "Transcript missing entries"
- Check file permissions on transcript directory
- Verify `TranscriptManager.addEntry()` is not throwing
- Look for errors in agent session logs

## References

- Implementation: `src/agent-session-wrapper.ts`
- Agentic Loop Library: `packages/agentic-loop/README.md`
- Transcript Manager: `src/transcript-manager.ts`
- Integration Guide: `docs/agentic-loop-integration.md`

---

**Status**: ✅ Implemented and tested  
**Version**: Since agentic-loop migration  
**Breaking Changes**: None (additive feature)