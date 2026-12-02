/**
 * Reload the Today page after a save.
 *
 * Today lives at the app's home address ("/"), and there the framework's
 * soft refresh (router.refresh, revalidatePath, refresh) often did not redraw
 * the list: the save went through but the screen stayed one step behind
 * until the next action. A plain reload always shows the saved state.
 */
export function reloadToday(): void {
  window.location.reload();
}
