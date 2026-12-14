// Keep the two-argument source-checkout helpers aligned with the CLI and console.
const { initWorkspace } = require('../console/server');

const [, , demandName, outputRoot] = process.argv;
initWorkspace(demandName, outputRoot).then((workspacePath) => {
  console.log(`Workspace initialized: ${workspacePath}`);
  console.log('Open the workspace and describe your goal. See AGENTS.md for the directory layout.');
}).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
