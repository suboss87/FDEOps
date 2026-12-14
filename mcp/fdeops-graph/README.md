# fdeops-graph MCP

A read-only stdio MCP server over the engagement graph. Agents ask how the record connects; the server answers from the record or says `NOT IN THE RECORD`. It never writes, and it never reaches the network.

| Tool | Answers |
|------|---------|
| `graph_overview` | Counts by type, and the gaps |
| `graph_lookup` | One topic and its links, each with its source file |
| `graph_why` | One item: its file, status, every link in and out, and a short redacted excerpt |
| `graph_gaps` | What the record cannot answer yet |
| `graph_export` | The whole graph as JSON or a Mermaid flowchart (a summary when it is too large) |

Each tool runs the local `fde graph` or `fde recall` command, so `<private>` blocks stay out and masking applies.

## Configure

**Agent Plugins clients: nothing to configure.** The root [`mcp.json`](../../mcp.json) declares this server, so a client that supports Agent Plugins wires it on install.

Everywhere else, add it to your MCP config (`~/.cursor/mcp.json`, Claude Desktop config, and so on):

```json
{
  "mcpServers": {
    "fdeops-graph": {
      "command": "node",
      "args": ["/absolute/path/to/fdeops/mcp/fdeops-graph/server.js"],
      "env": {
        "FDEOPS_ENGAGEMENT": "/Users/you/fde-engagements/acme/.fde"
      }
    }
  }
}
```

### Environment

| Variable | Purpose |
|----------|---------|
| `FDEOPS_ENGAGEMENT` | The client's `.fde/` folder. A tool call can name another one with `engagement`. |
| `FDEOPS_ENGAGEMENTS_ROOT` | The folder that holds all engagements (default `~/fde-engagements`). The server refuses an engagement outside it. |
| `FDEOPS_FDE` | Optional path to the `fde` CLI, if it is not next to this server. |

Method: [`docs/USAGE.md`](../../docs/USAGE.md#engagement-graph).
