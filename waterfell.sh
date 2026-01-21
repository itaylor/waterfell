#!/bin/bash

# Waterfell orchestrator CLI wrapper

# Get the directory where this script is located
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

# Run the CLI
node "$SCRIPT_DIR/dist/index.js" "$@"
