# Variable modes

`setVariableMode {nodeId, collection, mode}` sets a node's explicit mode for one collection (a frame's Theme to Dark);
`clearVariableMode {nodeId, collection}` returns it to the mode it inherits. `collection` is a local collection's exact name, or a
collection's id or key; `mode` is a mode's exact name or modeId. A library collection the file does not use yet is
refused.

## Reply

A mode op names the `collection` and the mode `from` → `to` (`inherited` when none is set).
