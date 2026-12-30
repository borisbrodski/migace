#!/usr/bin/env bash
# tests/field/t2/c3b-refer-to-other-rows.sh
# C3b: Try the test-data.md "Refer to other rows" approach (as + maria.id) with two
# customers. The testdata for customer_profile references named customer rows.
set -euo pipefail
export PATH=/home/agent/bin:$PATH
export PGUSER=postgres

PROJ=/workspace/scratch/c3b-test
echo "=== mig test with 'as' and 'maria.id' ==="
cd "$PROJ"
/workspace/migace/node_modules/.bin/mig test --project . 2>&1 | tee /workspace/logs/c3b-test8.log
echo "=== result ==="
tail -1 /workspace/logs/c3b-test8.log
