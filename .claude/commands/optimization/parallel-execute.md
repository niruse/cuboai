# parallel-execute

Execute tasks in parallel for maximum efficiency.

## Usage
```bash
npx @claude-flow/cli@3.88.1 optimization parallel-execute [options]
```

## Options
- `--tasks <file>` - Task list file
- `--max-parallel <n>` - Maximum parallel tasks
- `--strategy <type>` - Execution strategy

## Examples
```bash
# Execute task list
npx @claude-flow/cli@3.88.1 optimization parallel-execute --tasks tasks.json

# Limit parallelism
npx @claude-flow/cli@3.88.1 optimization parallel-execute --tasks tasks.json --max-parallel 5

# Custom strategy
npx @claude-flow/cli@3.88.1 optimization parallel-execute --strategy adaptive
```
