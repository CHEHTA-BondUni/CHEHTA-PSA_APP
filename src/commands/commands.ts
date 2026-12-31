import { COMMANDS, runCommand } from './handlers';

Office.onReady(() => {
  for (const id of Object.keys(COMMANDS)) {
    Office.actions.associate(id, (event: Office.AddinCommands.Event) => {
      runCommand(id)
        .catch((e) => console.error(e))
        .finally(() => event.completed());
    });
  }
});
