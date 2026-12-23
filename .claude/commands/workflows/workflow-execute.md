# workflow-execute

Execute saved workflows.

## Usage
```bash
npx @claude-flow/cli@3.88.1 workflow execute [options]
```

## Options
- `--name <name>` - Workflow name
- `--params <json>` - Workflow parameters
- `--dry-run` - Preview execution

## Examples
```bash
# Execute workflow
npx @claude-flow/cli@3.88.1 workflow execute --name "deploy-api"

# With parameters
npx @claude-flow/cli@3.88.1 workflow execute --name "test-suite" --params '{"env": "staging"}'

# Dry run
npx @claude-flow/cli@3.88.1 workflow execute --name "deploy-api" --dry-run
```
