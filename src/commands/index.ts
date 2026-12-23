// Command modules must be listed here explicitly so the bundler can include
// them statically.
import commandCancelAllTransfer from './commandCancelAllTransfer';
import commandCancelTransfer from './commandCancelTransfer';
import commandClearPassword from './commandClearPassword';
import commandConfig from './commandConfig';
import commandDisconnect from './commandDisconnect';
import commandForgetHostKey from './commandForgetHostKey';
import commandMigratePassword from './commandMigratePassword';
import commandRetryTransfer from './commandRetryTransfer';
import commandSavePassword from './commandSavePassword';
import commandShowHostKey from './commandShowHostKey';
import commandTestConnection from './commandTestConnection';
import commandToggleOutputPanel from './commandToggleOutputPanel';

export default {
  commandCancelAllTransfer,
  commandCancelTransfer,
  commandClearPassword,
  commandConfig,
  commandDisconnect,
  commandForgetHostKey,
  commandMigratePassword,
  commandRetryTransfer,
  commandSavePassword,
  commandShowHostKey,
  commandTestConnection,
  commandToggleOutputPanel,
};
