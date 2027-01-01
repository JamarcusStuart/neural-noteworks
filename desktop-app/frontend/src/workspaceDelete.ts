// One deliberate action, with the scope of permanent deletion stated.
export function confirmWorkspaceDelete(name:string){
 return window.confirm(`Permanently delete "${name}"? All notes, folders, collections and graph connections in this workspace will be removed. Your personal calendar and independent notes sent to friends will stay. This cannot be undone from the app.`)
}
